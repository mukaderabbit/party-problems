import test from "node:test";
import assert from "node:assert/strict";
import { PreviewResolver } from "../src/preview-resolver.js";
import { character, harmlessEvent, masters, runState } from "./helpers.js";

function retreatEnemy(overrides = {}) {
  return {
    ...harmlessEvent(),
    id: "retreat_enemy",
    kind: "enemy",
    retreatHpDamage: 12,
    accept: { label: "戦う", reward: {}, baseCost: {}, costScaling: "none" },
    reject: { label: "逃げる", effects: { gold: -30 } },
    ...overrides
  };
}

test("通常逃走は狩人0〜3人でGoldとretreatHpDamageを同じ人数式により軽減する", () => {
  const cases = [
    { rangerCount: 0, goldLoss: 30, hpDamage: 12 },
    { rangerCount: 1, goldLoss: 15, hpDamage: 6 },
    { rangerCount: 2, goldLoss: 10, hpDamage: 4 },
    { rangerCount: 3, goldLoss: 7, hpDamage: 3 }
  ];
  for (const current of cases) {
    const party = current.rangerCount
      ? Array.from({ length: current.rangerCount }, () => character({ jobId: "ranger" }))
      : [character({ jobId: "bard" })];
    const result = PreviewResolver.commit(runState(party), { kind: "enemy", definition: retreatEnemy() }, "no", masters);
    assert.equal(result.state.gold, 500 - current.goldLoss, `狩人${current.rangerCount}人 Gold`);
    for (const member of party) {
      assert.equal(
        result.state.party.find(({ id }) => id === member.id).currentHp,
        member.currentHp - current.hpDamage,
        `狩人${current.rangerCount}人 HP`
      );
    }
  }
});

test("通常逃走HPは戦闘由来として戦士の不屈で半減しない", () => {
  const warrior = character({ jobId: "warrior", currentHp: 100 });
  const enemy = retreatEnemy({ retreatHpDamage: 11, reject: { label: "逃げる", effects: {} } });
  const result = PreviewResolver.commit(runState([warrior]), { kind: "enemy", definition: enemy }, "no", masters);
  assert.equal(result.state.party[0].currentHp, 89);
  assert.equal(result.changes.some(({ text }) => text?.includes("不屈")), false);
});

test("通常逃走の死亡とTrait連鎖はPreviewとCommitで一致し入力Stateを変更しない", () => {
  const doomed = character({ name: "逃げ遅れ", jobId: "bard", currentHp: 10 });
  const coward = character({ name: "根性無し", jobId: "warrior", traits: ["cowardly"] });
  const survivor = character({ name: "生存者", jobId: "bard" });
  const state = runState([doomed, coward, survivor]);
  const card = { kind: "enemy", definition: retreatEnemy({ reject: { label: "逃げる", effects: {} } }) };
  const preview = PreviewResolver.preview(state, card, "no", masters);
  const commit = PreviewResolver.commit(state, card, "no", masters);

  assert.deepEqual(preview, commit);
  assert.equal(state.party[0].currentHp, 10);
  assert.deepEqual(commit.state.party.map(({ name }) => name), ["生存者"]);
  assert.ok(commit.changes.some(({ type, characterId }) => type === "death" && characterId === doomed.id));
  assert.ok(commit.changes.some(({ type, characterId }) => type === "leave" && characterId === coward.id));
});
