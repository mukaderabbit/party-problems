import test from "node:test";
import assert from "node:assert/strict";
import {
  presentSwipePreviewChanges,
  requirementDisplayClass,
  summarizePartyWideChanges
} from "../src/change-presenter.js";

const party = [{ id: "a" }, { id: "b" }, { id: "c" }];

test("全員に同じ基礎パラメータ変化がある場合は1行へまとめる", () => {
  const changes = party.map(({ id }) => ({
    type: "parameter",
    characterId: id,
    characterName: id,
    parameter: "strength",
    amount: 2,
    text: `${id} 筋力 +2`
  }));
  const result = summarizePartyWideChanges(changes, party);
  assert.equal(result.length, 1);
  assert.equal(result[0].text, "全員 筋力 +2");
  assert.equal(result[0].amount, 2);
});

test("全員の実HP変化が同じ場合は1行へまとめる", () => {
  const changes = party.map(({ id }) => ({
    type: "hp",
    characterId: id,
    characterName: id,
    amount: -7,
    text: `${id} HP -7`
  }));
  const result = summarizePartyWideChanges(changes, party);
  assert.deepEqual(result.map(({ text }) => text), ["全員 HP -7"]);
});

test("一部メンバーの変化量が異なる場合は個別表示を維持する", () => {
  const changes = [
    { type: "hp", characterId: "a", amount: 5, text: "a HP +5" },
    { type: "hp", characterId: "b", amount: 3, text: "b HP +3" },
    { type: "hp", characterId: "c", amount: 5, text: "c HP +5" }
  ];
  const result = summarizePartyWideChanges(changes, party);
  assert.deepEqual(result.map(({ text }) => text), changes.map(({ text }) => text));
});

test("全員分が揃わない変化とステータス以外の変化はまとめない", () => {
  const changes = [
    { type: "parameter", characterId: "a", parameter: "spirit", amount: 1, text: "a 精神 +1" },
    { type: "parameter", characterId: "b", parameter: "spirit", amount: 1, text: "b 精神 +1" },
    { type: "gold", amount: 20, text: "+20G" }
  ];
  const result = summarizePartyWideChanges(changes, party);
  assert.deepEqual(result.map(({ text }) => text), changes.map(({ text }) => text));
});

test("スワイプ中Previewは職業補正の説明行だけを表示しない", () => {
  const changes = [
    { type: "ability", text: "魔術師補助 +5" },
    { type: "ability", text: "狩人×2・戦利品：100G→140G" },
    { type: "gold", amount: 140, text: "+140G" },
    { type: "healing", amount: 8, text: "僧侶がaを回復 HP +8" }
  ];
  const result = presentSwipePreviewChanges(changes, party);
  assert.deepEqual(result.map(({ text }) => text), ["+140G", "僧侶がaを回復 HP +8"]);
});

test("要求値は達成なら緑、未達なら黄、右選択で死亡者が出る場合は赤にする", () => {
  assert.equal(requirementDisplayClass(20, 20), "requirement-met");
  assert.equal(requirementDisplayClass(19, 20), "requirement-unmet");
  assert.equal(requirementDisplayClass(30, 20, "yes", [{ type: "death" }]), "requirement-lethal");
  assert.equal(requirementDisplayClass(30, 20, "no", [{ type: "death" }]), "requirement-met");
});
