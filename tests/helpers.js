import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { indexMasters } from "../src/domain.js";
import { maxHp } from "../src/effective-parameter-calculator.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (name) => JSON.parse(readFileSync(`${root}/GameData/${name}.json`, "utf8"));

export const masters = indexMasters({
  species: read("species"),
  jobs: read("jobs"),
  traits: read("traits"),
  enemies: read("enemies"),
  events: read("events"),
  stages: read("stages"),
  bosses: read("bosses"),
  portraits: read("portraits"),
  encounterImages: read("encounter-images")
});

let serial = 0;
export function character(overrides = {}) {
  serial += 1;
  const result = {
    id: overrides.id ?? `test-${serial}`,
    name: overrides.name ?? `テスト${serial}`,
    gender: overrides.gender ?? "female",
    speciesId: overrides.speciesId ?? "human",
    jobId: overrides.jobId ?? "ranger",
    base: {
      vitality: 10,
      strength: 10,
      intelligence: 10,
      dexterity: 10,
      spirit: 10,
      charisma: 10,
      ...overrides.base
    },
    currentHp: 0,
    traits: (overrides.traits ?? []).map((trait) => typeof trait === "string" ? { id: trait, state: {} } : structuredClone(trait))
  };
  result.currentHp = overrides.currentHp ?? maxHp(result, masters);
  result.portraitId = overrides.portraitId ?? masters.portraits.find((portrait) =>
    portrait.speciesId === result.speciesId
    && portrait.gender === result.gender
    && portrait.jobId === result.jobId
  )?.id;
  return result;
}

export function runState(party, overrides = {}) {
  const stageId = overrides.stageId ?? "stage_1";
  return {
    stageId,
    currentStage: overrides.currentStage ?? masters.stagesById[stageId].stageNumber,
    seed: "test",
    phase: "adventure",
    gold: 500,
    party,
    initialCandidatesSeen: 0,
    encountersResolved: 0,
    outcome: null,
    history: [],
    ...overrides
  };
}

export function harmlessEvent(overrides = {}) {
  return {
    id: "test_event",
    name: "テストイベント",
    kind: "event",
    evaluation: { parameter: "strength", aggregation: "sum", target: 10 },
    accept: { label: "行う", reward: {}, baseCost: {}, costScaling: "none" },
    reject: { label: "無視", effects: {} },
    ...overrides
  };
}
