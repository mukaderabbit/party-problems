import { effectiveParameter } from "./effective-parameter-calculator.js";

function otherMembers(state, character) {
  return state.party.filter((member) => member.id !== character.id);
}

function speciesHasTag(masters, speciesId, tag) {
  return masters.speciesById[speciesId]?.tags?.includes(tag) ?? false;
}

function conditionMet(condition, character, trait, state, masters, context) {
  const others = otherMembers(state, character);
  switch (condition.type) {
    case "always": return true;
    case "other_member_gender_exists":
      return others.some((member) => member.gender === condition.gender);
    case "other_members_gender_ratio_below": {
      if (others.length === 0) return true;
      const ratio = others.filter((member) => member.gender === condition.gender).length / others.length;
      return ratio < condition.ratio;
    }
    case "any_member_died": return context.deadIds.size > 0;
    case "same_job_other_exists": return others.some((member) => member.jobId === character.jobId);
    case "other_member_count_at_least": return others.length >= condition.value;
    case "other_member_left": return [...context.leftIds].some((id) => id !== character.id);
    case "self_base_parameter_at_least": {
      const parameter = trait.state.parameter;
      const threshold = trait.state.threshold;
      return character.base[parameter] >= threshold;
    }
    case "remaining_encounters_at_most":
      return trait.state.remainingEncounters <= condition.value;
    case "any_job_duplicate": {
      const jobs = state.party.map((member) => member.jobId);
      return new Set(jobs).size !== jobs.length;
    }
    case "party_jobs_not_all_same":
      return new Set(state.party.map((member) => member.jobId)).size > 1;
    case "other_member_job_missing":
      return !others.some((member) => member.jobId === condition.jobId);
    case "tracked_member_unavailable":
      return !state.party.some((member) => member.id === trait.state[condition.stateKey]);
    case "other_member_species_tag_missing":
      return !others.some((member) => speciesHasTag(masters, member.speciesId, condition.speciesTag));
    case "other_member_species_tag_exists":
      return others.some((member) => speciesHasTag(masters, member.speciesId, condition.speciesTag));
    case "other_member_species_missing":
      return !others.some((member) => member.speciesId === condition.speciesId);
    case "other_member_species_exists":
      return others.some((member) => member.speciesId === condition.speciesId);
    default:
      throw new Error(`Unsupported trait condition: ${condition.type}`);
  }
}

function triggerActive(definition, trait, state, context) {
  return definition.trigger.some((trigger) => {
    switch (trigger) {
      case "party_changed": return context.partyChanged;
      case "member_died": return context.deadIds.size > 0;
      case "member_left": return context.leftIds.size > 0;
      case "combat_fled": return context.combatFled;
      case "combat_committed": return context.combatCommitted;
      case "parameter_changed": return context.parameterChangedIds.has(context.currentCharacterId);
      case "encounter_advanced": return context.encounterAdvanced;
      case "tracked_member_died":
      case "tracked_member_left": {
        const targetId = trait.state.followTargetCharacterId;
        return context.deadIds.has(targetId)
          || context.leftIds.has(targetId)
          || (context.partyChanged && !state.party.some((member) => member.id === targetId));
      }
      default: throw new Error(`Unsupported trait trigger: ${trigger}`);
    }
  });
}

export function createTraitContext(overrides = {}) {
  return {
    partyChanged: false,
    deadIds: new Set(),
    leftIds: new Set(),
    combatFled: false,
    combatCommitted: false,
    parameterChangedIds: new Set(),
    encounterAdvanced: false,
    ...overrides
  };
}

export class TraitResolver {
  static resolve(state, masters, initialContext = createTraitContext()) {
    const context = createTraitContext(initialContext);
    const changes = [];
    let wave = 0;

    while (wave < 20) {
      const leaving = [];
      for (const character of state.party) {
        for (const trait of character.traits) {
          const definition = masters.traitsById[trait.id];
          if (!definition || definition.effect?.type !== "leave_party") continue;
          context.currentCharacterId = character.id;
          if (triggerActive(definition, trait, state, context) && conditionMet(definition.condition, character, trait, state, masters, context)) {
            leaving.push({ character, trait, definition });
            break;
          }
        }
      }
      if (leaving.length === 0) break;

      const leavingIds = new Set(leaving.map(({ character }) => character.id));
      state.party = state.party.filter((member) => !leavingIds.has(member.id));
      for (const { character, definition } of leaving) {
        context.leftIds.add(character.id);
        changes.push({
          type: "leave",
          characterId: character.id,
          characterName: character.name,
          traitId: definition.id,
          traitName: definition.name,
          text: `${character.name}離脱：${definition.name}`
        });
      }
      context.partyChanged = true;
      wave += 1;
    }

    if (wave === 20) throw new Error("Trait resolution did not stabilize");
    delete context.currentCharacterId;
    return { changes, context };
  }
}

export function lockGoldfishTarget(character, trait, party, masters, random) {
  const definition = masters.traitsById[trait.id];
  const rule = definition?.generation?.targetLock;
  if (!rule) return;
  const candidates = party.filter((member) => member.id !== character.id);
  if (candidates.length === 0) return;
  const best = Math.max(...candidates.map((member) => effectiveParameter(member, rule.parameter, masters)));
  const tied = candidates.filter((member) => effectiveParameter(member, rule.parameter, masters) === best);
  const target = random.pick(tied);
  trait.state.followTargetCharacterId = target.id;
  trait.state.followTargetCharacterName = target.name;
}
