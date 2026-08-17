import { effectiveParameter, maxHp } from "./effective-parameter-calculator.js";

const selectorType = (selector) => typeof selector === "string" ? selector : selector?.type;

function selectorParameter(selector, definition) {
  return typeof selector === "object" && selector.parameter
    ? selector.parameter
    : definition.evaluation.parameter;
}

function stableExtreme(candidates, valueOf, highest) {
  return candidates.reduce((selected, member) => {
    const current = valueOf(member);
    const previous = valueOf(selected);
    return highest ? (current > previous ? member : selected) : (current < previous ? member : selected);
  });
}

function counselingTraits(character, masters) {
  return character.traits.filter((trait) => masters.traitsById[trait.id]?.counselingRemovable === true);
}

export function counselingCandidates(party, masters) {
  return party.filter((character) => counselingTraits(character, masters).length > 0);
}

function hatredTargetMatches(definition, member, masters) {
  switch (definition.condition.type) {
    case "other_member_gender_exists": return member.gender === definition.condition.gender;
    case "other_member_species_exists": return member.speciesId === definition.condition.speciesId;
    case "other_member_species_tag_exists":
      return masters.speciesById[member.speciesId]?.tags?.includes(definition.condition.speciesTag) ?? false;
    default: return false;
  }
}

export function protectionPairs(party, masters) {
  const pairs = [];
  for (const protectedCharacter of party) {
    for (const trait of protectedCharacter.traits) {
      const definition = masters.traitsById[trait.id];
      if (!definition || !trait.id.startsWith("hates_")) continue;
      for (const protectorCharacter of party) {
        if (protectorCharacter.id === protectedCharacter.id) continue;
        if (!hatredTargetMatches(definition, protectorCharacter, masters)) continue;
        pairs.push({ protectedCharacter, protectorCharacter, trait, definition });
      }
    }
  }
  return pairs;
}

export function selectEncounterRelationship(definition, party, masters, random) {
  if (definition.relationshipSelector?.type !== "hatred_protection_pair") return null;
  const pairs = protectionPairs(party, masters);
  return pairs.length ? random.pick(pairs) : null;
}

export function selectEncounterTrait(definition, target, masters, random) {
  if (definition.traitSelector?.type !== "counseling_removable") return null;
  const traits = counselingTraits(target, masters);
  return traits.length ? random.pick(traits) : null;
}

export function selectEncounterTarget(definition, party, masters, random) {
  const selector = definition.targetSelector;
  if (!selector || party.length === 0) return null;
  const type = selectorType(selector);
  const parameter = selectorParameter(selector, definition);

  switch (type) {
    case "random":
      return random.pick(party);
    case "highest_parameter":
      return stableExtreme(party, (member) => effectiveParameter(member, parameter, masters), true);
    case "lowest_parameter":
      return stableExtreme(party, (member) => effectiveParameter(member, parameter, masters), false);
    case "lowest_hp_ratio":
      return stableExtreme(party, (member) => member.currentHp / maxHp(member, masters), false);
    case "highest_hp_missing":
      return stableExtreme(party, (member) => maxHp(member, masters) - member.currentHp, true);
    case "specific_job": {
      const candidates = party.filter((member) => member.jobId === selector.jobId);
      return candidates[0] ?? null;
    }
    case "specific_trait": {
      const candidates = party.filter((member) => member.traits.some((trait) => trait.id === selector.traitId));
      return candidates[0] ?? null;
    }
    case "counseling_removable_trait": {
      const candidates = counselingCandidates(party, masters);
      return candidates.length ? random.pick(candidates) : null;
    }
    default:
      throw new Error(`Unsupported encounter target selector: ${type}`);
  }
}

export function encounterCanResolveTarget(definition, party, masters) {
  if (definition.requiredJobId && !party.some((member) => member.jobId === definition.requiredJobId)) {
    return false;
  }
  const selector = definition.targetSelector;
  if (definition.relationshipSelector?.type === "hatred_protection_pair") {
    return Boolean(masters) && protectionPairs(party, masters).length > 0;
  }
  if (!selector) return true;
  const type = selectorType(selector);
  if (party.length === 0) return false;
  if (type === "specific_job") return party.some((member) => member.jobId === selector.jobId);
  if (type === "specific_trait") return party.some((member) => member.traits.some((trait) => trait.id === selector.traitId));
  if (type === "counseling_removable_trait") return Boolean(masters) && counselingCandidates(party, masters).length > 0;
  return true;
}

export function encounterTargetIsValid(card, state) {
  const memberById = (id) => state.party.find((member) => member.id === id);
  if (card?.targetCharacterId && !memberById(card.targetCharacterId)) return false;
  if (card?.protectorCharacterId && !memberById(card.protectorCharacterId)) return false;
  if (card?.protectedCharacterId && !memberById(card.protectedCharacterId)) return false;
  if (card?.targetTraitId && !memberById(card.targetCharacterId)?.traits.some((trait) => trait.id === card.targetTraitId)) return false;
  if (card?.removeTraitId && !memberById(card.protectedCharacterId)?.traits.some((trait) => trait.id === card.removeTraitId)) return false;
  return true;
}

export function resolveEffectTargets(target, state, card) {
  const definition = typeof target === "string" ? { type: target } : target;
  switch (definition?.type) {
    case "all_party": return [...state.party];
    case "target_character": return state.party.filter((member) => member.id === card.targetCharacterId);
    case "non_target_party": return state.party.filter((member) => member.id !== card.targetCharacterId);
    case "all_with_job": return state.party.filter((member) => member.jobId === definition.jobId);
    case "all_with_species": return state.party.filter((member) => member.speciesId === definition.speciesId);
    case "all_with_trait": return state.party.filter((member) => member.traits.some((trait) => trait.id === definition.traitId));
    case "protector_character": return state.party.filter((member) => member.id === card.protectorCharacterId);
    case "protected_character": return state.party.filter((member) => member.id === card.protectedCharacterId);
    default: throw new Error(`Unsupported effect target: ${definition?.type}`);
  }
}

export function effectTargetLabel(target, masters) {
  const definition = typeof target === "string" ? { type: target } : target;
  switch (definition.type) {
    case "all_party": return "全員";
    case "target_character": return "対象";
    case "non_target_party": return "対象外メンバー";
    case "all_with_job": return masters.jobsById[definition.jobId]?.name ?? definition.jobId;
    case "all_with_species": return masters.speciesById[definition.speciesId]?.name ?? definition.speciesId;
    case "all_with_trait": return masters.traitsById[definition.traitId]?.name ?? definition.traitId;
    case "protector_character": return "かばう側";
    case "protected_character": return "かばわれる側";
    default: return definition.type;
  }
}

export function effectDisplaySection(target) {
  const type = typeof target === "string" ? target : target?.type;
  if (type === "target_character") return "target";
  if (["protector_character", "protected_character"].includes(type)) return "target";
  if (type === "non_target_party") return "others";
  return "party";
}

export function applyTargetNameTemplate(template, card) {
  if (!template) return "";
  return template
    .replaceAll("{targetName}", card.targetCharacterName ?? "対象不在")
    .replaceAll("{targetTraitName}", card.targetTraitName ?? "対象特性なし")
    .replaceAll("{protectorName}", card.protectorCharacterName ?? "対象不在")
    .replaceAll("{protectedName}", card.protectedCharacterName ?? "対象不在");
}
