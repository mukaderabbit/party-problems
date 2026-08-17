import { EncounterResolver } from "./encounter-resolver.js";

export class PreviewResolver {
  static preview(runState, card, decision, masters) {
    return EncounterResolver.resolve(runState, card, decision, masters);
  }

  static commit(runState, card, decision, masters) {
    return EncounterResolver.resolve(runState, card, decision, masters);
  }
}
