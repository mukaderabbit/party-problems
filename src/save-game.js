export const AUTOSAVE_KEY = "swipe-party-mvp.autosave";
export const AUTOSAVE_VERSION = 1;

const ACTIVE_PHASES = new Set(["recruitment", "adventure"]);
const END_PHASES = new Set(["won", "failed"]);

function validSnapshot(snapshot, masters) {
  if (!snapshot || snapshot.version !== AUTOSAVE_VERSION) return false;
  if (typeof snapshot.seed !== "string" || !snapshot.seed) return false;
  if (!Number.isInteger(snapshot.randomState) || snapshot.randomState < 0 || snapshot.randomState > 0xffffffff) return false;
  if (!Number.isInteger(snapshot.generatorState?.serial) || snapshot.generatorState.serial < 0) return false;
  if (!Array.isArray(snapshot.generatorState?.usedNames) || !snapshot.generatorState.usedNames.every((name) => typeof name === "string")) return false;
  if (!Number.isInteger(snapshot.progressionState?.cardSerial) || snapshot.progressionState.cardSerial < 0) return false;
  const state = snapshot.state;
  if (!state || !masters.stagesById[state.stageId]) return false;
  if (!Number.isInteger(state.currentStage) || state.currentStage !== masters.stagesById[state.stageId].stageNumber) return false;
  if (typeof state.gold !== "number" || !Number.isFinite(state.gold)) return false;
  if (![...ACTIVE_PHASES, ...END_PHASES].includes(state.phase)) return false;
  if (!Array.isArray(state.party) || !Array.isArray(state.scheduledEncounters ?? [])) return false;
  if (ACTIVE_PHASES.has(state.phase) && !snapshot.card) return false;
  if (END_PHASES.has(state.phase) && snapshot.card !== null) return false;
  if (snapshot.card && typeof snapshot.card.kind !== "string") return false;
  return true;
}

export function buildAutosave(runtime, savedAt = Date.now()) {
  return {
    version: AUTOSAVE_VERSION,
    savedAt,
    seed: runtime.seed,
    state: runtime.state,
    card: runtime.card,
    randomState: runtime.randomState,
    generatorState: runtime.generatorState,
    progressionState: runtime.progressionState
  };
}

export function saveAutosave(storage, runtime) {
  if (!storage) return false;
  try {
    storage.setItem(AUTOSAVE_KEY, JSON.stringify(buildAutosave(runtime)));
    return true;
  } catch (error) {
    console.warn("Autosave failed", error);
    return false;
  }
}

export function loadAutosave(storage, masters, requestedSeed = null) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const snapshot = JSON.parse(raw);
    if (!validSnapshot(snapshot, masters)) {
      storage.removeItem(AUTOSAVE_KEY);
      return null;
    }
    if (requestedSeed && snapshot.seed !== requestedSeed) return null;
    return snapshot;
  } catch (error) {
    console.warn("Autosave load failed", error);
    try { storage.removeItem(AUTOSAVE_KEY); } catch { /* Storage may be unavailable. */ }
    return null;
  }
}

export function clearAutosave(storage) {
  if (!storage) return false;
  try {
    storage.removeItem(AUTOSAVE_KEY);
    return true;
  } catch (error) {
    console.warn("Autosave clear failed", error);
    return false;
  }
}
