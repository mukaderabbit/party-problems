import { createEncounterInstance } from "./encounter-instance.js";
import { encounterCanResolveTarget, encounterTargetIsValid } from "./encounter-targeting.js";
import { clone } from "./domain.js";
import { maxHp } from "./effective-parameter-calculator.js";

export function encounterAvailableAtStage(definition, currentStage) {
  const minimum = definition.minStage ?? 1;
  const maximum = definition.maxStage ?? Number.POSITIVE_INFINITY;
  return currentStage >= minimum && currentStage <= maximum;
}

export class RunProgression {
  constructor(masters, random, characterGenerator) {
    this.masters = masters;
    this.random = random;
    this.characterGenerator = characterGenerator;
    this.cardSerial = 0;
  }

  getState() {
    return { cardSerial: this.cardSerial };
  }

  restoreState(snapshot) {
    if (!snapshot || !Number.isInteger(snapshot.cardSerial) || snapshot.cardSerial < 0) {
      throw new Error("Invalid RunProgression state");
    }
    this.cardSerial = snapshot.cardSerial;
  }

  createDefinitionCard(kind, definition, state, idPrefix = kind) {
    const card = {
      id: `${idPrefix}-${this.cardSerial}`,
      kind,
      ...createEncounterInstance(definition, state.currentStage, this.random, state.party, this.masters)
    };
    if (definition.chain?.generatedRecruit) {
      const stage = this.masters.stagesById[state.stageId];
      const character = this.characterGenerator.generate(stage, state.party);
      const bonus = definition.chain.generatedRecruit.baseParameterBonus ?? 0;
      for (const parameter of Object.keys(character.base)) character.base[parameter] += bonus;
      character.currentHp = maxHp(character, this.masters);
      card.chainPayload = { character };
    }
    return card;
  }

  scheduledCard(schedule, state) {
    const definition = this.masters.eventsById[schedule.encounterId];
    if (!definition) throw new Error(`Unknown scheduled encounter: ${schedule.encounterId}`);
    if (definition.scheduledRecruit) {
      if (!schedule.payload?.character) throw new Error(`Scheduled recruit payload is missing: ${schedule.encounterId}`);
      return {
        id: `scheduled-recruit-${this.cardSerial}`,
        kind: "recruit",
        source: "scheduled",
        scheduledOrder: schedule.order,
        scheduledDefinition: definition,
        character: clone(schedule.payload.character)
      };
    }
    return {
      ...this.createDefinitionCard(definition.kind, definition, state, "scheduled"),
      source: "scheduled",
      scheduledOrder: schedule.order
    };
  }

  nextCard(state) {
    const stage = this.masters.stagesById[state.stageId];
    if (["won", "failed"].includes(state.phase)) return null;
    this.cardSerial += 1;

    if (state.phase === "recruitment") {
      return {
        id: `initial-recruit-${this.cardSerial}`,
        kind: "recruit",
        source: "initial",
        character: this.characterGenerator.generate(stage, state.party)
      };
    }

    const scheduled = [...(state.scheduledEncounters ?? [])].sort((a, b) => a.order - b.order);
    const ready = scheduled.find(({ remainingDelay }) => remainingDelay <= 0);
    if (ready) return this.scheduledCard(ready, state);

    if (state.encountersResolved >= stage.encounterCount) {
      if (scheduled.length) return this.scheduledCard(scheduled[0], state);
      return {
        id: `boss-${this.cardSerial}`,
        kind: "boss",
        ...createEncounterInstance(this.masters.bossesById[stage.bossId], state.currentStage, this.random, state.party, this.masters)
      };
    }

    const kind = this.random.weighted(Object.entries(stage.encounterWeights).map(([id, weight]) => ({ id, weight }))).id;
    if (kind === "recruit") {
      return {
        id: `field-recruit-${this.cardSerial}`,
        kind: "recruit",
        source: "encounter",
        character: this.characterGenerator.generate(stage, state.party)
      };
    }
    const source = (kind === "enemy" ? this.masters.enemies : this.masters.events)
      .filter((definition) => encounterAvailableAtStage(definition, state.currentStage))
      .filter((definition) => !definition.scheduledOnly)
      .filter((definition) => encounterCanResolveTarget(definition, state.party, this.masters));
    if (source.length === 0) throw new Error(`No ${kind} encounters are available at Stage ${state.currentStage}`);
    const definition = this.random.pick(source);
    return this.createDefinitionCard(kind, definition, state);
  }

  replaceInvalidTarget(card, state) {
    return encounterTargetIsValid(card, state) ? card : this.nextCard(state);
  }
}
