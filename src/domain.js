import { INITIAL_GOLD } from "./constants.js";

export function clone(value) {
  return structuredClone(value);
}

export function indexMasters(raw) {
  const byId = (items) => Object.fromEntries(items.map((item) => [item.id, item]));
  const encounterImages = raw.encounterImages ?? raw["encounter-images"] ?? [];
  const encounterImagesByEncounterId = Object.fromEntries(encounterImages.flatMap((image) =>
    image.encounterIds.map((encounterId) => [encounterId, image])
  ));
  return {
    ...raw,
    encounterImages,
    jobsById: byId(raw.jobs),
    speciesById: byId(raw.species),
    traitsById: byId(raw.traits),
    enemiesById: byId(raw.enemies),
    eventsById: byId(raw.events),
    bossesById: byId(raw.bosses),
    stagesById: byId(raw.stages),
    stagesByNumber: Object.fromEntries(raw.stages.map((stage) => [stage.stageNumber, stage])),
    portraitsById: byId(raw.portraits),
    encounterImagesById: byId(encounterImages),
    encounterImagesByEncounterId
  };
}

export function createRunState(stage, seed, options = {}) {
  const party = clone(options.party ?? []);
  return {
    stageId: stage.id,
    currentStage: stage.stageNumber,
    seed,
    runNumber: options.runNumber ?? 1,
    phase: party.length >= stage.partyLimit ? "adventure" : "recruitment",
    gold: INITIAL_GOLD,
    party,
    initialCandidatesSeen: 0,
    encountersResolved: 0,
    scheduledEncounters: [],
    nextScheduledOrder: 0,
    outcome: null,
    history: []
  };
}

export function nextStageDefinition(previousState, masters) {
  const currentStage = previousState.currentStage ?? masters.stagesById[previousState.stageId]?.stageNumber;
  return masters.stagesByNumber[currentStage + 1] ?? null;
}

export function createNextRunState(previousState, masters, seed) {
  if (previousState.phase !== "won" || previousState.outcome !== "stage_clear") {
    throw new Error("Only a cleared stage can advance to the next stage");
  }
  const stage = nextStageDefinition(previousState, masters);
  if (!stage) throw new Error(`No stage is configured after Stage ${previousState.currentStage}`);
  const runNumber = (previousState.runNumber ?? 1) + 1;
  const state = createRunState(stage, seed, {
    party: previousState.party,
    runNumber
  });
  state.history = [`生存メンバー${state.party.length}人を引き継いでStage ${state.currentStage}・RUN ${runNumber}開始`];
  return state;
}

export function createRetryRunState(previousState, masters, seed) {
  const stage = masters.stagesByNumber[1];
  if (!stage) throw new Error("Stage 1 is not configured");
  const runNumber = (previousState.runNumber ?? 1) + 1;
  const state = createRunState(stage, seed, { runNumber });
  state.history = [`全滅後、Stage 1・RUN ${runNumber}から再出発`];
  return state;
}
