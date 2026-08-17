import { HIRE_COST, PARAMETERS, PARAMETER_BY_ID } from "./constants.js";

const signedAmount = (value) => `${value > 0 ? "+" : ""}${value}`;

function traitDisplayName(trait, masters) {
  const definition = masters.traitsById[trait.id];
  if (trait.id === "training") {
    return `修行中（${PARAMETER_BY_ID[trait.state.parameter].name} ${trait.state.threshold}）`;
  }
  if (trait.id === "temporary_companion") return `道連れ（あと${trait.state.remainingEncounters}遭遇）`;
  if (definition.tags?.includes("goldfish")) return `金魚の糞（${trait.state.followTargetCharacterName}）`;
  return definition.name;
}

export function chainFutureDetails(card, masters) {
  const followUp = masters.eventsById[card.chainFollowUpEncounterId];
  if (!followUp) return null;
  const lines = [];

  if (followUp.scheduledRecruit) {
    const character = card.chainPayload?.character;
    if (!character) {
      lines.push(`強化済み加入候補（雇用${HIRE_COST}G）`);
    } else {
      lines.push(`${character.name}／${masters.speciesById[character.speciesId].name}／${masters.jobsById[character.jobId].name}`);
      lines.push(`基礎値 ${PARAMETERS.map((parameter) => `${parameter.icon}${character.base[parameter.id]}`).join(" ")}`);
      lines.push(character.traits.length
        ? `特性 ${character.traits.map((trait) => traitDisplayName(trait, masters)).join("、")}`
        : "特性なし");
      lines.push(`雇用 ${HIRE_COST}G`);
    }
  } else if (followUp.kind === "enemy") {
    lines.push(`右：${followUp.accept.label}`);
    if (followUp.accept.reward?.gold) lines.push(`Gold ${signedAmount(followUp.accept.reward.gold)}`);
    if (followUp.accept.baseCost?.hp_all) lines.push(`基本 全員 HP -${followUp.accept.baseCost.hp_all}（適性で変動）`);
    lines.push(`左：${followUp.reject.label}`);
    if (followUp.reject.effects?.gold) lines.push(`基本 Gold ${signedAmount(followUp.reject.effects.gold)}`);
    if (followUp.retreatHpDamage) lines.push(`基本 全員 HP -${followUp.retreatHpDamage}`);
  } else {
    const action = followUp.accept;
    const reward = action.reward ?? {};
    if (reward.gold) lines.push(`Gold ${signedAmount(reward.gold)}`);
    if (reward.hp_all) lines.push(`全員 HP ${signedAmount(reward.hp_all)}`);
    if (reward.hp_all_percent_max) lines.push(`全員 HP 最大値の${Math.round(reward.hp_all_percent_max * 100)}%回復`);
    for (const [parameter, amount] of Object.entries(reward.base_parameter_all ?? {})) {
      lines.push(`全員 ${PARAMETER_BY_ID[parameter].name} ${signedAmount(amount)}`);
    }
    for (const effect of action.targetEffects ?? []) {
      const target = effect.target.type === "all_party" ? "全員" : "対象";
      if (effect.hp) lines.push(`${target} HP ${signedAmount(effect.hp)}`);
      for (const [parameter, amount] of Object.entries(effect.baseParameters ?? {})) {
        lines.push(`${target} ${PARAMETER_BY_ID[parameter].name} ${signedAmount(amount)}`);
      }
    }
  }

  return {
    encounterId: followUp.id,
    title: followUp.name,
    timingLabel: "後日発生（時期非公開）",
    lines
  };
}
