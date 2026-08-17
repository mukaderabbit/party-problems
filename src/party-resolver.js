import { clone } from "./domain.js";
import { createTraitContext, TraitResolver } from "./trait-resolver.js";

export class PartyResolver {
  static previewDeparture(runState, characterId, masters) {
    return PartyResolver.resolveDeparture(runState, characterId, masters);
  }

  static commitDeparture(runState, characterId, masters) {
    return PartyResolver.resolveDeparture(runState, characterId, masters);
  }

  static resolveDeparture(runState, characterId, masters) {
    const state = clone(runState);
    const character = state.party.find((member) => member.id === characterId);
    if (!character) {
      return { state, changes: [{ type: "blocked", text: "対象メンバーが見つかりません" }] };
    }

    state.party = state.party.filter((member) => member.id !== characterId);
    const changes = [{
      type: "dismiss",
      characterId,
      characterName: character.name,
      text: `${character.name}を脱退させる`
    }];
    const traitResult = TraitResolver.resolve(state, masters, createTraitContext({
      partyChanged: true,
      leftIds: new Set([characterId])
    }));
    changes.push(...traitResult.changes);

    if (state.party.length === 0 && state.phase !== "recruitment") {
      state.phase = "failed";
      state.outcome = "party_empty";
      changes.push({ type: "run_failed", text: "パーティ全滅：Stage 1から再開" });
    }

    state.history = [...state.history, ...changes.map((change) => change.text).filter(Boolean)].slice(-20);
    return { state, changes };
  }
}
