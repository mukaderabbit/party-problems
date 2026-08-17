import {
  selectEncounterRelationship,
  selectEncounterTarget,
  selectEncounterTrait
} from "./encounter-targeting.js";
import { maxHp } from "./effective-parameter-calculator.js";
import { targetRollCount } from "./job-ability-resolver.js";

export function calculateResolvedTarget(baseTarget, currentStage, targetRoll) {
  if (!Number.isInteger(baseTarget) || baseTarget < 0) throw new Error(`Invalid baseTarget: ${baseTarget}`);
  if (!Number.isInteger(currentStage) || currentStage < 1) throw new Error(`Invalid currentStage: ${currentStage}`);
  if (!Number.isInteger(targetRoll) || targetRoll < 1 || targetRoll > 3) throw new Error(`Invalid D3 roll: ${targetRoll}`);
  return Math.floor(baseTarget / 5) * (currentStage * targetRoll + 3) + (baseTarget % 5);
}

function variantConditionMet(condition, party, masters) {
  switch (condition?.type) {
    case "party_full_hp":
      return party.length > 0
        && party.every((character) => character.currentHp >= maxHp(character, masters));
    default:
      throw new Error(`Unsupported encounter variant condition: ${condition?.type}`);
  }
}

function applyStateVariant(definition, party, masters) {
  if (!masters) return { definition, resolvedVariantId: null };
  const variant = (definition.stateVariants ?? []).find(({ condition }) =>
    variantConditionMet(condition, party, masters));
  if (!variant) return { definition, resolvedVariantId: null };
  const overrides = variant.overrides ?? {};
  return {
    definition: {
      ...definition,
      ...overrides,
      accept: overrides.accept ? { ...definition.accept, ...overrides.accept } : definition.accept,
      reject: overrides.reject ? { ...definition.reject, ...overrides.reject } : definition.reject
    },
    resolvedVariantId: variant.id
  };
}

function perCharacterEffectSources(definition) {
  const sources = [
    ["accept.reward", definition.accept?.reward],
    ["accept.baseCost", definition.accept?.baseCost],
    ["reject.effects", definition.reject?.effects]
  ];
  for (const [index, bonus] of (definition.bonusRewards ?? []).entries()) {
    sources.push([`bonusRewards.${index}.reward`, bonus.reward]);
  }
  return sources.filter(([, effect]) => effect?.perCharacterRoll);
}

function resolveCharacterEffects(definition, party, random) {
  return perCharacterEffectSources(definition).map(([sourceId, effect]) => {
    const chance = effect.perCharacterRoll.chance;
    const appliedCharacterIds = [];
    const skippedCharacterIds = [];
    for (const character of party) {
      (random() < chance ? appliedCharacterIds : skippedCharacterIds).push(character.id);
    }
    return {
      sourceId,
      chance,
      appliedCharacterIds,
      skippedCharacterIds
    };
  });
}

export function createEncounterInstance(definition, currentStage, random, party = [], masters = null) {
  const resolvedVariant = applyStateVariant(definition, party, masters);
  const resolvedDefinition = resolvedVariant.definition;
  const baseTarget = resolvedDefinition.evaluation.target;
  const targetRolls = Array.from(
    { length: masters ? targetRollCount(party, masters) : 1 },
    () => random.int(1, 3)
  );
  const resolvedD3 = Math.min(...targetRolls);
  const selectedTarget = resolvedDefinition.targetSelector
    ? selectEncounterTarget(resolvedDefinition, party, masters, random)
    : null;
  if (resolvedDefinition.targetSelector && !selectedTarget) throw new Error(`No valid encounter target: ${resolvedDefinition.id}`);
  const relationship = resolvedDefinition.relationshipSelector
    ? selectEncounterRelationship(resolvedDefinition, party, masters, random)
    : null;
  if (resolvedDefinition.relationshipSelector && !relationship) throw new Error(`No valid encounter relationship: ${resolvedDefinition.id}`);
  const target = relationship?.protectedCharacter ?? selectedTarget;
  const targetTrait = resolvedDefinition.traitSelector
    ? selectEncounterTrait(resolvedDefinition, target, masters, random)
    : null;
  if (resolvedDefinition.traitSelector && !targetTrait) throw new Error(`No valid encounter trait: ${resolvedDefinition.id}`);
  const delayRoll = resolvedDefinition.chain?.delayRoll;
  const chainDelayRolls = delayRoll
    ? Array.from({ length: delayRoll.diceCount }, () => random.int(1, delayRoll.diceSides))
    : [];
  const chainDelay = chainDelayRolls.length
    ? chainDelayRolls.reduce((sum, roll) => sum + roll, delayRoll.flatBonus ?? 0)
    : null;
  return {
    definition: resolvedDefinition,
    baseTarget,
    targetRoll: resolvedD3,
    targetRolls,
    resolvedD3,
    resolvedTarget: calculateResolvedTarget(baseTarget, currentStage, resolvedD3),
    resolvedVariantId: resolvedVariant.resolvedVariantId,
    resolvedCharacterEffects: resolveCharacterEffects(resolvedDefinition, party, random),
    targetCharacterId: target?.id ?? null,
    targetCharacterName: target?.name ?? null,
    targetParameter: target ? masters.jobsById[target.jobId]?.primaryParameter ?? null : null,
    targetTraitId: targetTrait?.id ?? null,
    targetTraitName: targetTrait ? masters.traitsById[targetTrait.id]?.name ?? targetTrait.id : null,
    protectorCharacterId: relationship?.protectorCharacter.id ?? null,
    protectorCharacterName: relationship?.protectorCharacter.name ?? null,
    protectedCharacterId: relationship?.protectedCharacter.id ?? null,
    protectedCharacterName: relationship?.protectedCharacter.name ?? null,
    removeTraitId: relationship?.trait.id ?? null,
    removeTraitName: relationship?.definition.name ?? null,
    chainDelayRolls,
    chainDelay,
    chainFollowUpEncounterId: resolvedDefinition.chain?.followUpEncounterId ?? null,
    sourceChainId: resolvedDefinition.chain?.id ?? null
  };
}

export function evaluationForCard(card) {
  const evaluation = card.definition.evaluation;
  return {
    ...evaluation,
    target: card.resolvedTarget ?? evaluation.target
  };
}
