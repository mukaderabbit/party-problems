import test from "node:test";
import assert from "node:assert/strict";
import { createNextRunState, createRetryRunState } from "../src/domain.js";
import { character, masters, runState } from "./helpers.js";

test("ステージクリア生存者の全キャラクター状態を次ランへコピーする", () => {
  const survivor = character({
    name: "生存者",
    base: { strength: 18 },
    currentHp: 37,
    traits: [{ id: "temporary_companion", state: { remainingEncounters: 4 } }]
  });
  const previous = runState([survivor], {
    phase: "won",
    outcome: "stage_clear",
    runNumber: 3,
    gold: 912,
    encountersResolved: 30
  });
  const next = createNextRunState(previous, masters, "next-seed");

  assert.deepEqual(next.party, previous.party);
  assert.notEqual(next.party, previous.party);
  assert.notEqual(next.party[0], previous.party[0]);
  assert.equal(next.party[0].currentHp, 37);
  assert.equal(next.party[0].base.strength, 18);
  assert.equal(next.party[0].traits[0].state.remainingEncounters, 4);
  assert.equal(next.gold, 500);
  assert.equal(next.encountersResolved, 0);
  assert.equal(next.initialCandidatesSeen, 0);
  assert.equal(next.runNumber, 4);
  assert.equal(next.stageId, "stage_2");
  assert.equal(next.currentStage, 2);
  assert.equal(next.phase, "recruitment");

  next.party[0].base.strength += 1;
  assert.equal(previous.party[0].base.strength, 18);
});

test("生存者が5人なら次ランの初期募集を省略する", () => {
  const survivors = Array.from({ length: 5 }, (_, index) => character({ name: `生存者${index + 1}` }));
  const previous = runState(survivors, { phase: "won", outcome: "stage_clear", runNumber: 1 });
  const next = createNextRunState(previous, masters, "full-party-next");
  assert.equal(next.party.length, 5);
  assert.equal(next.phase, "adventure");
  assert.equal(next.runNumber, 2);
  assert.equal(next.stageId, "stage_2");
});

test("全滅後の再挑戦はStage 1へ戻り、生存者を引き継がない", () => {
  const previous = runState([character()], {
    stageId: "stage_2",
    currentStage: 2,
    phase: "failed",
    outcome: "party_empty",
    runNumber: 4
  });
  const retry = createRetryRunState(previous, masters, "retry-seed");

  assert.equal(retry.stageId, "stage_1");
  assert.equal(retry.currentStage, 1);
  assert.equal(retry.runNumber, 5);
  assert.equal(retry.party.length, 0);
  assert.equal(retry.phase, "recruitment");
});
