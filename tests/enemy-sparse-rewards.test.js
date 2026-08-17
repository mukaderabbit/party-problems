import test from "node:test";
import assert from "node:assert/strict";
import { presentSwipePreviewChanges } from "../src/change-presenter.js";
import { createEncounterInstance } from "../src/encounter-instance.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { character, masters, runState } from "./helpers.js";

function sequenceRandom(values) {
  let index = 0;
  const random = () => values[Math.min(index++, values.length - 1)] ?? 0;
  random.int = () => 1;
  random.pick = (items) => items[0];
  random.calls = () => index;
  return random;
}

test("戦闘成長対象はEncounter生成時に個別固定しPreviewとCommitで再抽選しない", () => {
  const party = [
    character({ id: "alice", name: "アリス", jobId: "warrior", base: { vitality: 30, dexterity: 30 } }),
    character({ id: "bob", name: "ボブ", jobId: "warrior", base: { vitality: 30, dexterity: 30 } }),
    character({ id: "carol", name: "キャロル", jobId: "warrior", base: { vitality: 30, dexterity: 30 } })
  ];
  const random = sequenceRandom([0.2, 0.8, 0.4]);
  const definition = masters.enemiesById.bandits;
  const card = { kind: "enemy", ...createEncounterInstance(definition, 1, random, party, masters) };
  const resolution = card.resolvedCharacterEffects.find(({ sourceId }) => sourceId === "accept.reward");

  assert.deepEqual(resolution.appliedCharacterIds, ["alice", "carol"]);
  assert.deepEqual(resolution.skippedCharacterIds, ["bob"]);
  assert.equal(random.calls(), 3);

  const state = runState(party);
  const preview = PreviewResolver.preview(state, card, "yes", masters);
  const commit = PreviewResolver.commit(state, card, "yes", masters);
  assert.deepEqual(preview, commit);
  assert.equal(random.calls(), 3);
  assert.deepEqual(commit.changes
    .filter(({ type, parameter }) => type === "parameter" && parameter === "dexterity")
    .map(({ characterId, amount }) => [characterId, amount]), [["alice", 1], ["carol", 1]]);

  const displayed = presentSwipePreviewChanges(commit.changes, state.party, card).map(({ text }) => text);
  assert.ok(displayed.some((text) => text.includes("アリス")));
  assert.ok(displayed.some((text) => text.includes("キャロル")));
  assert.equal(displayed.some((text) => text.includes("ボブ")), false);
});

test("恒久成長を持つ全12通常Enemyだけを2/3個別抽選へ変更する", () => {
  const growthEnemies = masters.enemies.filter(({ accept }) => accept.reward?.base_parameter_all);
  assert.equal(growthEnemies.length, 12);
  assert.ok(growthEnemies.every(({ accept }) => accept.reward.perCharacterRoll?.chance === 0.6666666667));
  assert.ok(masters.enemies
    .filter(({ accept }) => !accept.reward?.base_parameter_all)
    .every(({ accept }) => accept.reward?.perCharacterRoll === undefined));
});
