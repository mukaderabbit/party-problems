import { effectiveParameter } from "./effective-parameter-calculator.js";

function membersWithAbility(party, masters, type) {
  return party.filter((member) => masters.jobsById[member.jobId]?.ability?.type === type);
}

export function encounterParameterAssist(party, masters) {
  const contributions = membersWithAbility(party, masters, "encounter_parameter_assist").map((member) => {
    const ability = masters.jobsById[member.jobId].ability;
    return {
      characterId: member.id,
      characterName: member.name,
      amount: Math.floor(effectiveParameter(member, ability.parameter, masters) / ability.divisor)
    };
  });
  return {
    amount: contributions.reduce((sum, contribution) => sum + contribution.amount, 0),
    contributions
  };
}

export function mitigateNonCombatHpDamage(character, amount, isCombatDamage, masters) {
  const ability = masters.jobsById[character.jobId]?.ability;
  if (amount >= 0 || isCombatDamage || ability?.type !== "non_combat_hp_damage_reduction") {
    return { amount, mitigated: false };
  }
  const reducedDamage = Math.floor(Math.abs(amount) / ability.divisor);
  return { amount: -reducedDamage, mitigated: reducedDamage !== Math.abs(amount) };
}

export function encounterEndGold(party, masters) {
  const contributions = membersWithAbility(party, masters, "encounter_end_gold").map((member) => {
    const ability = masters.jobsById[member.jobId].ability;
    return {
      characterId: member.id,
      characterName: member.name,
      amount: Math.floor(effectiveParameter(member, ability.parameter, masters) * ability.ratio)
    };
  });
  return {
    amount: contributions.reduce((sum, contribution) => sum + contribution.amount, 0),
    contributions
  };
}

export function modifyEnemyGold(originalGold, accepted, party, masters) {
  const rangers = membersWithAbility(party, masters, "enemy_gold_efficiency");
  if (rangers.length === 0 || originalGold === 0) {
    return { amount: originalGold, rangerCount: rangers.length, modified: false };
  }
  const ability = masters.jobsById[rangers[0].jobId].ability;
  if (accepted && originalGold > 0) {
    return {
      amount: Math.floor(originalGold * (1 + rangers.length * ability.victoryBonusPerMember)),
      rangerCount: rangers.length,
      modified: true
    };
  }
  if (!accepted && originalGold < 0) {
    return {
      amount: -Math.floor(Math.abs(originalGold) / (1 + rangers.length * ability.fleeDivisorPerMember)),
      rangerCount: rangers.length,
      modified: true
    };
  }
  return { amount: originalGold, rangerCount: rangers.length, modified: false };
}

export function modifyEnemyRetreatHpDamage(originalDamage, party, masters) {
  const rangers = membersWithAbility(party, masters, "enemy_gold_efficiency");
  if (rangers.length === 0 || originalDamage === 0) {
    return { amount: originalDamage, rangerCount: rangers.length, modified: false };
  }
  const ability = masters.jobsById[rangers[0].jobId].ability;
  return {
    amount: Math.floor(originalDamage / (1 + rangers.length * ability.fleeDivisorPerMember)),
    rangerCount: rangers.length,
    modified: true
  };
}

export function targetRollCount(party, masters) {
  const bards = membersWithAbility(party, masters, "target_roll_advantage");
  if (bards.length === 0) return 1;
  const ability = masters.jobsById[bards[0].jobId].ability;
  return 1 + bards.length * ability.extraRollsPerMember;
}
