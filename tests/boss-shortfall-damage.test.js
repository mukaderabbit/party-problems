import test from "node:test";
import assert from "node:assert/strict";
import { PreviewResolver } from "../src/preview-resolver.js";
import { character, masters, runState } from "./helpers.js";

function bossCard(definition, resolvedTarget) {
  return {
    kind: "boss",
    definition,
    baseTarget: definition.evaluation.target,
    resolvedTarget
  };
}

test("Boss要求不足値を既存倍率ダメージへ全員分加算しPreviewとCommitで一致する", () => {
  const member = character({
    id: "shortfall-target",
    jobId: "ranger",
    base: { vitality: 10, strength: 10 }
  }); // 実効筋力12、最大HP120
  const state = runState([member]);
  const before = structuredClone(state);
  const card = bossCard(masters.bossesById.boss_stage_1, 20);

  const preview = PreviewResolver.preview(state, card, "yes", masters);
  const commit = PreviewResolver.commit(state, card, "yes", masters);

  assert.deepEqual(preview, commit);
  assert.deepEqual(state, before);
  assert.equal(commit.evaluation.value, 12);
  assert.equal(commit.evaluation.target, 20);
  assert.equal(commit.multiplier, 20 / 12);
  assert.equal(commit.state.party[0].currentHp, 82); // 既存30 + 要求不足8
  assert.ok(commit.changes.some(({ type, shortfall, amount }) =>
    type === "boss_shortfall_damage" && shortfall === 8 && amount === -8));
  assert.ok(commit.changes.some(({ type, amount }) => type === "hp" && amount === -38));
});

test("Boss要求を満たしていれば不足追加ダメージは発生しない", () => {
  const member = character({
    id: "boss-qualified",
    jobId: "ranger",
    base: { vitality: 10, strength: 20 }
  }); // 実効筋力24
  const card = bossCard(masters.bossesById.boss_stage_1, 20);
  const result = PreviewResolver.commit(runState([member]), card, "yes", masters);

  assert.equal(result.changes.some(({ type }) => type === "boss_shortfall_damage"), false);
  assert.equal(result.state.party[0].currentHp, 105); // 既存inverse-ratioダメージのみ
});

test("全Bossがデータ駆動の不足ダメージを持ちStage 5 Boss名を更新する", () => {
  for (const boss of masters.bosses) {
    assert.deepEqual(boss.shortfallDamage, {
      type: "missing_target_flat",
      target: "all_party",
      perPoint: 1,
      rounding: "floor"
    });
  }
  assert.equal(masters.bossesById.boss_stage_5.name, "世界を操る黒幕");
});
