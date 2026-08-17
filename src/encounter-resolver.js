import {
  COST_MULTIPLIER_MAX,
  COST_MULTIPLIER_MIN,
  HIRE_COST,
  PARAMETER_IDS,
  PARAMETER_BY_ID
} from "./constants.js";
import { clone } from "./domain.js";
import { evaluationForCard } from "./encounter-instance.js";
import {
  effectDisplaySection,
  effectTargetLabel,
  resolveEffectTargets
} from "./encounter-targeting.js";
import { effectiveParameter, maxHp } from "./effective-parameter-calculator.js";
import {
  encounterEndGold,
  encounterParameterAssist,
  mitigateNonCombatHpDamage,
  modifyEnemyGold,
  modifyEnemyRetreatHpDamage
} from "./job-ability-resolver.js";
import { createTraitContext, TraitResolver } from "./trait-resolver.js";

const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

function partyEvaluation(party, evaluation, masters) {
  const values = party.map((character) => ({
    characterId: character.id,
    characterName: character.name,
    value: effectiveParameter(character, evaluation.parameter, masters)
  }));
  const magic = encounterParameterAssist(party, masters);
  let baseValue;
  let value;
  switch (evaluation.aggregation) {
    case "max": baseValue = values.length ? Math.max(...values.map((item) => item.value)) : 0; break;
    case "sum": baseValue = values.reduce((sum, item) => sum + item.value, 0); break;
    case "min": baseValue = values.length ? Math.min(...values.map((item) => item.value)) : 0; break;
    case "count_at_least": {
      baseValue = values.filter((item) => item.value >= evaluation.threshold).length;
      value = values.filter((item) => item.value + magic.amount >= evaluation.threshold).length;
      break;
    }
    case "each": baseValue = values.length ? Math.min(...values.map((item) => item.value)) : 0; break;
    default: throw new Error(`Unsupported encounter aggregation: ${evaluation.aggregation}`);
  }
  value ??= baseValue + magic.amount;
  return {
    value,
    baseValue,
    magicAssist: magic.amount,
    magicContributions: magic.contributions,
    values,
    target: evaluation.target
  };
}

function costMultiplier(evaluation, result, scaling) {
  if (scaling === "none" || !scaling) return 1;
  if (scaling !== "inverse_ratio") throw new Error(`Unsupported cost scaling: ${scaling}`);
  const ratio = result.value / evaluation.target;
  return clamp(ratio > 0 ? 1 / ratio : COST_MULTIPLIER_MAX, COST_MULTIPLIER_MIN, COST_MULTIPLIER_MAX);
}

function bossShortfallPenalty(encounter, evaluation) {
  const rule = encounter.shortfallDamage;
  if (!rule) return { shortfall: 0, damage: 0 };
  if (rule.type !== "missing_target_flat" || rule.target !== "all_party" || rule.rounding !== "floor") {
    throw new Error(`Unsupported boss shortfall damage: ${encounter.id}`);
  }
  const shortfall = Math.max(0, evaluation.target - evaluation.value);
  return {
    shortfall,
    damage: Math.floor(shortfall * rule.perPoint)
  };
}

function mergeParameterChanges(target, source, scale = 1) {
  for (const [parameter, value] of Object.entries(source ?? {})) {
    target[parameter] = (target[parameter] ?? 0) + Math.round(value * scale);
  }
}

function createEffectPlan() {
  return {
    gold: 0,
    hpAll: 0,
    hpAllPercentMax: 0,
    hpWeakest: 0,
    hpStrongest: 0,
    hpById: new Map(),
    baseParameterAll: {},
    baseParameterById: new Map(),
    targetEffects: []
  };
}

function addTargetEffects(plan, effects, sourceId) {
  for (const [index, effect] of (effects ?? []).entries()) {
    plan.targetEffects.push({ effect, groupId: `${sourceId}:${index}` });
  }
}

function resolvedCharacterIds(card, sourceId, effect) {
  if (!effect?.perCharacterRoll) return null;
  const resolved = (card.resolvedCharacterEffects ?? []).find((entry) => entry.sourceId === sourceId);
  if (!resolved) throw new Error(`Resolved per-character effect is missing: ${card.definition.id}/${sourceId}`);
  return resolved.appliedCharacterIds;
}

function addParameterEffects(plan, effect, card, sourceId, scale = 1) {
  const characterIds = resolvedCharacterIds(card, sourceId, effect);
  if (!characterIds) {
    mergeParameterChanges(plan.baseParameterAll, effect?.base_parameter_all, scale);
    return;
  }
  for (const characterId of characterIds) {
    if (!plan.baseParameterById.has(characterId)) plan.baseParameterById.set(characterId, {});
    mergeParameterChanges(plan.baseParameterById.get(characterId), effect.base_parameter_all, scale);
  }
}

function addReward(plan, reward, card, sourceId) {
  if (!reward) return;
  plan.gold += reward.gold ?? 0;
  plan.hpAll += reward.hp_all ?? 0;
  plan.hpAllPercentMax += reward.hp_all_percent_max ?? 0;
  addParameterEffects(plan, reward, card, sourceId);
}

function addSignedEffects(plan, effects, card, sourceId) {
  if (!effects) return;
  plan.gold += effects.gold ?? 0;
  plan.hpAll += effects.hp_all ?? 0;
  plan.hpWeakest += effects.hp_weakest ?? 0;
  plan.hpStrongest += effects.hp_strongest ?? 0;
  addParameterEffects(plan, effects, card, sourceId);
}

function addBaseCost(plan, baseCost, multiplier, card, sourceId) {
  if (!baseCost) return;
  plan.gold -= Math.round((baseCost.gold ?? 0) * multiplier);
  plan.hpAll -= Math.round((baseCost.hp_all ?? 0) * multiplier);
  plan.hpWeakest -= Math.round((baseCost.hp_weakest ?? 0) * multiplier);
  plan.hpStrongest -= Math.round((baseCost.hp_strongest ?? 0) * multiplier);
  // GameData represents parameter costs as signed deltas, unlike positive gold/HP costs.
  addParameterEffects(plan, baseCost, card, sourceId, multiplier);
}

function bonusConditionMet(condition, state) {
  switch (condition.type) {
    case "job_present": return state.party.some((member) => member.jobId === condition.jobId);
    case "species_present": return state.party.some((member) => member.speciesId === condition.speciesId);
    case "trait_present": return state.party.some((member) => member.traits.some((trait) => trait.id === condition.traitId));
    default: throw new Error(`Unsupported bonus condition: ${condition.type}`);
  }
}

function selectTarget(state, encounter, strongest, masters) {
  if (state.party.length === 0) return null;
  // TODO(spec): hp_weakest/strongest has no target definition. We use the
  // encounter's evaluated effective parameter; ties keep stable party order.
  return state.party.reduce((selected, member) => {
    const current = effectiveParameter(member, encounter.evaluation.parameter, masters);
    const previous = effectiveParameter(selected, encounter.evaluation.parameter, masters);
    return strongest ? (current > previous ? member : selected) : (current < previous ? member : selected);
  });
}

function targetEffectMetadata(entry, members, masters) {
  return {
    effectGroupId: entry.groupId,
    effectGroupLabel: effectTargetLabel(entry.effect.target, masters),
    effectGroupMemberIds: members.map((member) => member.id),
    displaySection: effectDisplaySection(entry.effect.target)
  };
}

function adjustedHpAmount(character, requestedAmount, combatDamage, masters, changes) {
  const adjusted = mitigateNonCombatHpDamage(character, requestedAmount, combatDamage, masters);
  if (adjusted.mitigated) {
    changes.push({
      type: "ability",
      characterId: character.id,
      characterName: character.name,
      text: `戦士・不屈：${character.name} HP ${requestedAmount}→${adjusted.amount}`
    });
  }
  return adjusted.amount;
}

function resolvedTraitId(change, card) {
  if (change.traitId) return change.traitId;
  if (change.traitIdField) return card[change.traitIdField] ?? null;
  return null;
}

function applyTraitChanges(character, entry, card, masters, metadata, traitChangedIds, changes) {
  for (const change of entry.effect.traitChanges ?? []) {
    const traitId = resolvedTraitId(change, card);
    const definition = masters.traitsById[traitId];
    if (!definition) throw new Error(`Unknown resolved trait: ${entry.effect.traitChanges}/${traitId}`);
    if (change.type === "add") {
      if (character.traits.some((trait) => trait.id === traitId)) continue;
      character.traits.push({ id: traitId, state: {} });
      traitChangedIds.add(character.id);
      changes.push({
        type: "trait_added",
        characterId: character.id,
        characterName: character.name,
        traitId,
        traitName: definition.name,
        text: `${character.name} + ${definition.name}`,
        ...metadata
      });
    } else if (change.type === "remove") {
      const before = character.traits.length;
      character.traits = character.traits.filter((trait) => trait.id !== traitId);
      if (character.traits.length === before) continue;
      traitChangedIds.add(character.id);
      changes.push({
        type: "trait_removed",
        characterId: character.id,
        characterName: character.name,
        traitId,
        traitName: definition.name,
        text: `${character.name} - ${definition.name}`,
        ...metadata
      });
    } else {
      throw new Error(`Unsupported trait change: ${change.type}`);
    }
  }
}

function applyPlan(state, plan, encounter, card, accepted, masters, changes) {
  if (plan.gold !== 0) {
    state.gold += plan.gold;
    changes.push({ type: "gold", amount: plan.gold, text: `${plan.gold > 0 ? "+" : ""}${plan.gold}G` });
  }

  const parameterChangedIds = new Set();
  for (const character of state.party) {
    const parameterChanges = { ...plan.baseParameterAll };
    mergeParameterChanges(parameterChanges, plan.baseParameterById.get(character.id));
    for (const [parameter, amount] of Object.entries(parameterChanges)) {
      if (amount === 0) continue;
      character.base[parameter] += amount;
      parameterChangedIds.add(character.id);
      changes.push({
        type: "parameter",
        characterId: character.id,
        characterName: character.name,
        parameter,
        amount,
        text: `${character.name} ${PARAMETER_BY_ID[parameter].name} ${amount > 0 ? "+" : ""}${amount}`
      });
    }
    // TODO(spec): current HP behavior on max-HP change is undefined. Current HP
    // is retained on growth and clamped on reduction so the max-HP invariant holds.
    character.currentHp = Math.min(character.currentHp, maxHp(character, masters));
  }

  const traitChangedIds = new Set();
  const targetedLayers = plan.targetEffects.map((entry) => {
    const members = resolveEffectTargets(entry.effect.target, state, card);
    const metadata = targetEffectMetadata(entry, members, masters);
    for (const character of members) {
      applyTraitChanges(character, entry, card, masters, metadata, traitChangedIds, changes);
      const parameterChanges = { ...(entry.effect.baseParameters ?? {}) };
      if (entry.effect.primaryParameter) {
        if (!card.targetParameter) throw new Error(`Target primary parameter is unavailable: ${encounter.id}`);
        parameterChanges[card.targetParameter] = (parameterChanges[card.targetParameter] ?? 0) + entry.effect.primaryParameter;
      }
      for (const [parameter, amount] of Object.entries(parameterChanges)) {
        if (amount === 0) continue;
        character.base[parameter] += amount;
        parameterChangedIds.add(character.id);
        changes.push({
          type: "parameter",
          characterId: character.id,
          characterName: character.name,
          parameter,
          amount,
          text: `${character.name} ${PARAMETER_BY_ID[parameter].name} ${amount > 0 ? "+" : ""}${amount}`,
          ...metadata
        });
      }
      character.currentHp = Math.min(character.currentHp, maxHp(character, masters));
    }
    return { entry, members, metadata };
  });

  const hpDeltas = new Map(state.party.map((member) => [
    member.id,
    plan.hpAll + Math.round(maxHp(member, masters) * plan.hpAllPercentMax)
  ]));
  for (const [characterId, amount] of plan.hpById) {
    hpDeltas.set(characterId, (hpDeltas.get(characterId) ?? 0) + amount);
  }
  const weakest = selectTarget(state, encounter, false, masters);
  const strongest = selectTarget(state, encounter, true, masters);
  if (weakest) hpDeltas.set(weakest.id, (hpDeltas.get(weakest.id) ?? 0) + plan.hpWeakest);
  if (strongest) hpDeltas.set(strongest.id, (hpDeltas.get(strongest.id) ?? 0) + plan.hpStrongest);
  let actualHealing = 0;
  const healingPlanned = [...hpDeltas.values()].some((amount) => amount > 0);
  const combatDamage = encounter.kind === "enemy"
    && (accepted || (!accepted && encounter.retreatHpDamage !== undefined));
  for (const character of state.party) {
    const requestedAmount = adjustedHpAmount(
      character,
      hpDeltas.get(character.id) ?? 0,
      combatDamage,
      masters,
      changes
    );
    if (requestedAmount === 0) continue;
    const before = character.currentHp;
    character.currentHp = Math.min(maxHp(character, masters), character.currentHp + requestedAmount);
    const amount = character.currentHp - before;
    if (amount === 0) continue;
    if (amount > 0) actualHealing += amount;
    changes.push({
      type: "hp",
      characterId: character.id,
      characterName: character.name,
      amount,
      text: `${character.name} HP ${amount > 0 ? "+" : ""}${amount}`
    });
  }
  if (healingPlanned && actualHealing === 0) {
    changes.push({ type: "none", text: "HPはすでに満タン" });
  }

  let targetedHealingPlanned = false;
  let targetedActualHealing = 0;
  for (const { entry, members, metadata } of targetedLayers) {
    const plannedAmount = entry.effect.hp ?? 0;
    if (plannedAmount > 0 && members.length) targetedHealingPlanned = true;
    if (plannedAmount === 0) continue;
    for (const character of members) {
      const requestedAmount = adjustedHpAmount(character, plannedAmount, combatDamage, masters, changes);
      const before = character.currentHp;
      character.currentHp = Math.min(maxHp(character, masters), character.currentHp + requestedAmount);
      const amount = character.currentHp - before;
      if (amount === 0) continue;
      if (amount > 0) targetedActualHealing += amount;
      changes.push({
        type: "hp",
        characterId: character.id,
        characterName: character.name,
        amount,
        text: `${character.name} HP ${amount > 0 ? "+" : ""}${amount}`,
        ...metadata
      });
    }
  }
  if (targetedHealingPlanned && targetedActualHealing === 0 && !healingPlanned) {
    changes.push({ type: "none", text: "HPはすでに満タン" });
  }

  const dead = state.party.filter((member) => member.currentHp <= 0);
  const deadIds = new Set(dead.map((member) => member.id));
  if (dead.length) state.party = state.party.filter((member) => !deadIds.has(member.id));
  for (const character of dead) {
    changes.push({
      type: "death",
      characterId: character.id,
      characterName: character.name,
      text: `${character.name}死亡`
    });
  }
  return { deadIds, parameterChangedIds, traitChangedIds };
}

function decrementTemporaryTraits(state, excludedIds, changes) {
  const parameterChangedIds = new Set();
  for (const character of state.party) {
    if (excludedIds.has(character.id)) continue;
    for (const trait of character.traits) {
      if (typeof trait.state.remainingEncounters !== "number") continue;
      trait.state.remainingEncounters -= 1;
      changes.push({
        type: "timer",
        characterId: character.id,
        characterName: character.name,
        amount: trait.state.remainingEncounters,
        text: `${character.name} 道連れ残り ${trait.state.remainingEncounters}遭遇`
      });
    }
  }
  return parameterChangedIds;
}

function appendTraitResolution(state, masters, context, changes) {
  const result = TraitResolver.resolve(state, masters, context);
  changes.push(...result.changes);
  return result.context;
}

function bossRetreatDamage(character, retreat, masters) {
  if (retreat.damageType !== "max_hp_ratio_plus_flat" || retreat.rounding !== "floor") {
    throw new Error(`Unsupported boss retreat damage: ${retreat.damageType}/${retreat.rounding}`);
  }
  return Math.floor(maxHp(character, masters) * retreat.value) + (retreat.flat ?? 0);
}

function baseParameterTotal(character) {
  return PARAMETER_IDS.reduce((sum, parameter) => sum + character.base[parameter], 0);
}

function selectBossRetreatSacrifice(party) {
  return [...party].sort((left, right) =>
    baseParameterTotal(right) - baseParameterTotal(left)
    || String(left.id).localeCompare(String(right.id))
  )[0] ?? null;
}

function resolveBossRetreat(state, encounter, card, masters, changes) {
  if (!encounter.retreat) throw new Error(`Boss retreat definition is missing: ${encounter.id}`);
  const evaluation = partyEvaluation(state.party, evaluationForCard(card), masters);
  const deadIds = new Set();
  const sacrifice = selectBossRetreatSacrifice(state.party);

  if (sacrifice) {
    const total = baseParameterTotal(sacrifice);
    deadIds.add(sacrifice.id);
    state.party = state.party.filter((character) => character.id !== sacrifice.id);
    changes.push({
      type: "sacrifice",
      characterId: sacrifice.id,
      characterName: sacrifice.name,
      baseTotal: total,
      text: `犠牲：${sacrifice.name}（基礎値合計 ${total}）`
    });
    changes.push({
      type: "death",
      characterId: sacrifice.id,
      characterName: sacrifice.name,
      text: `${sacrifice.name}死亡`
    });
  }

  if (encounter.retreat.goldRounding !== "floor") {
    throw new Error(`Unsupported boss retreat gold rounding: ${encounter.retreat.goldRounding}`);
  }
  const goldBefore = state.gold;
  state.gold = Math.floor(goldBefore * encounter.retreat.goldRetainedRatio);
  changes.push({
    type: "gold",
    amount: state.gold - goldBefore,
    before: goldBefore,
    after: state.gold,
    text: `Gold ${goldBefore} → ${state.gold}`
  });

  for (const character of state.party) {
    const before = character.currentHp;
    const damage = bossRetreatDamage(character, encounter.retreat, masters);
    character.currentHp = Math.max(0, before - damage);
    changes.push({
      type: "retreat_damage",
      characterId: character.id,
      characterName: character.name,
      amount: character.currentHp - before,
      before,
      after: character.currentHp,
      text: `${character.name} HP ${before} → ${character.currentHp}`
    });
    if (character.currentHp <= 0) deadIds.add(character.id);
  }

  const additionalDead = state.party.filter((character) => deadIds.has(character.id));
  if (additionalDead.length) state.party = state.party.filter((character) => !deadIds.has(character.id));
  for (const character of additionalDead) {
    changes.push({
      type: "death",
      characterId: character.id,
      characterName: character.name,
      text: `${character.name}死亡`
    });
  }

  appendTraitResolution(state, masters, createTraitContext({
    partyChanged: deadIds.size > 0,
    deadIds,
    combatFled: true
  }), changes);

  state.scheduledEncounters = [];
  state.nextScheduledOrder = 0;
  state.initialCandidatesSeen = 0;
  state.encountersResolved = 0;
  if (state.party.length === 0) {
    state.phase = "failed";
    state.outcome = "party_empty";
    changes.push({ type: "run_failed", text: "パーティ全滅：Stage 1から再開" });
  } else {
    state.phase = "adventure";
    state.outcome = null;
    state.runNumber = (state.runNumber ?? 1) + 1;
    changes.push({
      type: "run_restart",
      stage: state.currentStage,
      text: `Stage ${state.currentStage}を最初から再開`
    });
  }
  return { evaluation, multiplier: 1, bonuses: [], joinedIds: new Set() };
}

function scheduleFollowUp(state, encounter, card, masters, changes) {
  if (!encounter.chain) return;
  if (!Number.isInteger(card.chainDelay) || card.chainDelay < 2 || card.chainDelay > 12) {
    throw new Error(`Invalid chain delay: ${encounter.id}`);
  }
  state.scheduledEncounters ??= [];
  state.nextScheduledOrder ??= 0;
  state.nextScheduledOrder += 1;
  const followUp = masters.eventsById[encounter.chain.followUpEncounterId];
  state.scheduledEncounters.push({
    encounterId: encounter.chain.followUpEncounterId,
    remainingDelay: card.chainDelay,
    sourceChainId: encounter.chain.id,
    optionalTargetCharacterId: card.targetCharacterId ?? null,
    order: state.nextScheduledOrder,
    payload: clone(card.chainPayload ?? null)
  });
  changes.push({
    type: "scheduled",
    encounterId: followUp.id,
    text: `後日イベント予約：${followUp.name}`
  });
}

function advanceScheduledEncounters(state, scheduledOrdersAtStart, card) {
  state.scheduledEncounters ??= [];
  if (card.source === "scheduled") {
    state.scheduledEncounters = state.scheduledEncounters.filter(({ order }) => order !== card.scheduledOrder);
  }
  if (card.kind === "boss" || card.source === "scheduled") return;
  for (const scheduled of state.scheduledEncounters) {
    if (scheduledOrdersAtStart.has(scheduled.order)) scheduled.remainingDelay -= 1;
  }
}

function resolveEncounterEndHealing(state, masters, changes) {
  const healers = [...state.party];
  for (const healer of healers) {
    if (!state.party.some((member) => member.id === healer.id)) continue;
    const rule = masters.jobsById[healer.jobId]?.ability;
    if (rule?.type !== "encounter_end_healing") continue;
    if (rule.target !== "highest_hp_missing_injured" || rule.rounding !== "floor") {
      throw new Error(`Unsupported encounter-end healing rule: ${healer.jobId}`);
    }
    const injured = state.party.filter((member) => member.currentHp < maxHp(member, masters));
    if (injured.length === 0) continue;
    const target = injured.reduce((selected, member) =>
      maxHp(member, masters) - member.currentHp > maxHp(selected, masters) - selected.currentHp
        ? member
        : selected
    );
    const requested = Math.floor(effectiveParameter(healer, rule.parameter, masters) * rule.ratio);
    const amount = Math.min(requested, maxHp(target, masters) - target.currentHp);
    if (amount <= 0) continue;
    target.currentHp += amount;
    changes.push({
      type: "healing",
      characterId: target.id,
      characterName: target.name,
      healerId: healer.id,
      healerName: healer.name,
      amount,
      text: `${healer.name}が${target.name}を回復 HP +${amount}`
    });
  }
}

function resolveEncounterEndGold(state, masters, changes) {
  const income = encounterEndGold(state.party, masters);
  if (income.amount <= 0) return;
  state.gold += income.amount;
  changes.push({
    type: "gold",
    amount: income.amount,
    source: "rogue_ability",
    text: `盗賊収入 +${income.amount}G`
  });
}

function resolveHire(state, card, decision, masters, stage, changes) {
  const isInitial = state.phase === "recruitment";
  const accepted = decision === "yes";
  const joinedIds = new Set();

  if (isInitial) state.initialCandidatesSeen += 1;
  if (accepted) {
    if (state.party.length >= stage.partyLimit) {
      changes.push({ type: "blocked", text: `加入不可：パーティ上限${stage.partyLimit}人` });
    } else if (state.gold < HIRE_COST) {
      changes.push({ type: "blocked", text: `加入不可：${HIRE_COST}G必要` });
    } else {
      state.gold -= HIRE_COST;
      changes.push({ type: "gold", amount: -HIRE_COST, text: `-${HIRE_COST}G` });
      const character = clone(card.character);
      state.party.push(character);
      joinedIds.add(character.id);
      changes.push({ type: "join", characterId: character.id, characterName: character.name, text: `${character.name}加入` });
      appendTraitResolution(state, masters, createTraitContext({ partyChanged: true }), changes);
    }
  } else {
    changes.push({ type: "none", text: `${card.character.name}を見送る` });
  }

  if (isInitial && state.initialCandidatesSeen >= stage.initialCandidateCount) {
    if (state.party.length === 0) {
      state.phase = "failed";
      state.outcome = "party_empty";
      changes.push({ type: "run_failed", text: "仲間が集まらず終了：Stage 1から再開" });
    } else {
      state.phase = "adventure";
      changes.push({ type: "phase", text: "冒険開始" });
    }
  }
  return joinedIds;
}

function finalizeEncounter(state, card, masters, joinedIds, changes) {
  resolveEncounterEndHealing(state, masters, changes);
  resolveEncounterEndGold(state, masters, changes);
  decrementTemporaryTraits(state, joinedIds, changes);
  appendTraitResolution(state, masters, createTraitContext({ encounterAdvanced: true }), changes);
  if (card.kind !== "boss") state.encountersResolved += 1;
  if (state.party.length === 0 && state.phase !== "recruitment") {
    state.phase = "failed";
    state.outcome = "party_empty";
    changes.push({ type: "run_failed", text: "パーティ全滅：Stage 1から再開" });
  }
}

function resolveEncounter(state, encounter, card, decision, masters, changes) {
  const accepted = decision === "yes";
  const action = accepted ? encounter.accept : encounter.reject;
  const instanceEvaluation = evaluationForCard(card);
  const evaluation = partyEvaluation(state.party, instanceEvaluation, masters);
  const multiplier = accepted ? costMultiplier(instanceEvaluation, evaluation, action.costScaling) : 1;
  const plan = createEffectPlan();
  const bonuses = [];

  if (evaluation.magicAssist > 0) {
    const assistText = instanceEvaluation.aggregation === "count_at_least"
      ? `魔術師補助：各メンバー ${PARAMETER_BY_ID[instanceEvaluation.parameter].name} +${evaluation.magicAssist}（達成人数 ${evaluation.baseValue}→${evaluation.value}）`
      : `魔術師補助 +${evaluation.magicAssist}（評価 ${evaluation.baseValue}→${evaluation.value}）`;
    changes.push({
      type: "ability",
      amount: evaluation.magicAssist,
      text: assistText
    });
  }

  if (accepted) {
    addReward(plan, action.reward, card, "accept.reward");
    if (encounter.kind === "enemy") {
      const originalGold = action.reward?.gold ?? 0;
      const modifiedGold = modifyEnemyGold(originalGold, true, state.party, masters);
      plan.gold += modifiedGold.amount - originalGold;
      if (modifiedGold.modified) {
        changes.push({
          type: "ability",
          amount: modifiedGold.amount - originalGold,
          text: `狩人×${modifiedGold.rangerCount}・戦利品：${originalGold}G→${modifiedGold.amount}G`
        });
      }
    }
    addBaseCost(plan, action.baseCost, multiplier, card, "accept.baseCost");
    if (card.kind === "boss") {
      const penalty = bossShortfallPenalty(encounter, evaluation);
      if (penalty.damage > 0) {
        plan.hpAll -= penalty.damage;
        changes.push({
          type: "boss_shortfall_damage",
          amount: -penalty.damage,
          shortfall: penalty.shortfall,
          text: `要求不足 ${penalty.shortfall}：Boss追加ダメージ 全員HP -${penalty.damage}`
        });
      }
    }
    addTargetEffects(plan, action.targetEffects, `${encounter.id}:accept`);
    if (instanceEvaluation.aggregation === "each" && action.baseCost?.hp_all) {
      plan.hpAll += Math.round(action.baseCost.hp_all * multiplier);
      for (const member of evaluation.values) {
        const individual = { value: member.value + evaluation.magicAssist };
        const memberMultiplier = costMultiplier(instanceEvaluation, individual, action.costScaling);
        plan.hpById.set(member.characterId, -Math.round(action.baseCost.hp_all * memberMultiplier));
      }
    }
    for (const [bonusIndex, bonus] of (encounter.bonusRewards ?? []).entries()) {
      if (!bonusConditionMet(bonus.condition, state)) continue;
      addReward(plan, bonus.reward, card, `bonusRewards.${bonusIndex}.reward`);
      addTargetEffects(plan, bonus.targetEffects, `${encounter.id}:bonus:${bonuses.length}`);
      bonuses.push(bonus);
      changes.push({ type: "bonus", label: bonus.label, text: `BONUS：${bonus.label}` });
    }
  } else {
    addSignedEffects(plan, action.effects, card, "reject.effects");
    if (encounter.kind === "enemy") {
      const originalGold = action.effects?.gold ?? 0;
      const modifiedGold = modifyEnemyGold(originalGold, false, state.party, masters);
      plan.gold += modifiedGold.amount - originalGold;
      if (modifiedGold.modified) {
        changes.push({
          type: "ability",
          amount: modifiedGold.amount - originalGold,
          text: `狩人×${modifiedGold.rangerCount}・退路確保：${originalGold}G→${modifiedGold.amount}G`
        });
      }
      const retreatHp = modifyEnemyRetreatHpDamage(encounter.retreatHpDamage ?? 0, state.party, masters);
      plan.hpAll -= retreatHp.amount;
      if (retreatHp.modified) {
        changes.push({
          type: "ability",
          amount: encounter.retreatHpDamage - retreatHp.amount,
          text: `狩人×${retreatHp.rangerCount}・撤退援護：全員HP -${encounter.retreatHpDamage}→-${retreatHp.amount}`
        });
      }
    }
    addTargetEffects(plan, action.targetEffects, `${encounter.id}:reject`);
  }

  const direct = applyPlan(state, plan, encounter, card, accepted, masters, changes);
  const traitContext = createTraitContext({
    partyChanged: direct.deadIds.size > 0 || direct.traitChangedIds.size > 0,
    deadIds: direct.deadIds,
    parameterChangedIds: direct.parameterChangedIds,
    combatCommitted: encounter.kind === "enemy" && accepted,
    combatFled: encounter.kind === "enemy" && !accepted
  });
  appendTraitResolution(state, masters, traitContext, changes);

  if (accepted && encounter.chain) scheduleFollowUp(state, encounter, card, masters, changes);

  if (action.reward?.stage_clear) {
    state.outcome = "stage_clear";
    changes.push({ type: "stage_clear", text: "ステージクリア" });
  }
  if (action.reward?.game_clear) {
    state.outcome = "game_clear";
    changes.push({ type: "game_clear", text: "ゲームクリア" });
  }
  return { evaluation, multiplier, bonuses, joinedIds: new Set() };
}

export class EncounterResolver {
  static resolve(runState, card, decision, masters) {
    if (!new Set(["yes", "no"]).has(decision)) throw new Error(`Unknown decision: ${decision}`);
    const state = clone(runState);
    const stage = masters.stagesById[state.stageId];
    const changes = [];
    const scheduledOrdersAtStart = new Set((runState.scheduledEncounters ?? []).map(({ order }) => order));
    const bossRetreat = card.kind === "boss" && decision === "no";
    let details = { evaluation: null, multiplier: 1, bonuses: [] };
    let joinedIds = new Set();

    if (card.kind === "recruit") {
      joinedIds = resolveHire(state, card, decision, masters, stage, changes);
    } else if (bossRetreat) {
      details = resolveBossRetreat(state, card.definition, card, masters, changes);
    } else {
      details = resolveEncounter(state, card.definition, card, decision, masters, changes);
    }

    if (bossRetreat) {
      // Retreat intentionally skips priest healing, rogue income, temporary-trait
      // countdown and scheduled-encounter advancement.
    } else if (runState.phase !== "recruitment") {
      finalizeEncounter(state, card, masters, joinedIds, changes);
    } else {
      resolveEncounterEndGold(state, masters, changes);
    }
    if (!bossRetreat) advanceScheduledEncounters(state, scheduledOrdersAtStart, card);

    if (card.kind === "boss" && !bossRetreat) {
      if (state.party.length === 0) {
        state.phase = "failed";
        state.outcome = "party_empty";
      } else if (state.outcome === "stage_clear" || state.outcome === "game_clear") {
        state.phase = "won";
      }
    }

    state.history = [...state.history, ...changes.map((change) => change.text).filter(Boolean)].slice(-20);
    return { state, changes, ...details };
  }
}

export { partyEvaluation, costMultiplier };
