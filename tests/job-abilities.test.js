import test from "node:test";
import assert from "node:assert/strict";
import { createEncounterInstance } from "../src/encounter-instance.js";
import { EncounterResolver, partyEvaluation } from "../src/encounter-resolver.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { character, harmlessEvent, masters, runState } from "./helpers.js";

function sequenceRandom(rolls) {
  let index = 0;
  const random = () => 0;
  random.int = () => rolls[index++];
  random.pick = (items) => items[0];
  random.rollCount = () => index;
  return random;
}

test("戦士はEventのHP-11を本人だけ-5にし、複数いても軽減率は重複しない", () => {
  const warriors = [character({ jobId: "warrior" }), character({ jobId: "warrior" })];
  const event = harmlessEvent({
    accept: { label: "行う", reward: {}, baseCost: { hp_all: 11 }, costScaling: "none" }
  });
  const result = EncounterResolver.resolve(runState(warriors), { kind: "event", definition: event }, "yes", masters);
  for (const warrior of warriors) {
    assert.equal(result.state.party.find(({ id }) => id === warrior.id).currentHp, warrior.currentHp - 5);
  }
  assert.equal(result.changes.filter(({ type }) => type === "ability").length, 2);
});

test("戦士は敵と戦って受けるHP Damageを半減しない", () => {
  const warrior = character({ jobId: "warrior" });
  const enemy = {
    ...harmlessEvent(),
    id: "combat_damage",
    kind: "enemy",
    accept: { label: "戦う", reward: {}, baseCost: { hp_all: 11 }, costScaling: "none" },
    reject: { label: "逃げる", effects: {} }
  };
  const result = EncounterResolver.resolve(runState([warrior]), { kind: "enemy", definition: enemy }, "yes", masters);
  assert.equal(result.state.party[0].currentHp, warrior.currentHp - 11);
  assert.equal(result.changes.some(({ text }) => text?.includes("不屈")), false);
});

test("複数魔術師の知力補助を合算し全6パラメータ条件へ加算する", () => {
  const party = [
    character({ jobId: "mage", base: { intelligence: 15 } }), // effective 27 => +2
    character({ jobId: "mage", base: { intelligence: 20 } }), // effective 36 => +3
    character({ jobId: "warrior" })
  ];
  for (const parameter of ["vitality", "strength", "intelligence", "dexterity", "spirit", "charisma"]) {
    const result = partyEvaluation(party, { parameter, aggregation: "sum", target: 100 }, masters);
    assert.equal(result.magicAssist, 5, parameter);
    assert.equal(result.value, result.baseValue + 5, parameter);
  }

  const state = runState(party);
  const card = { kind: "event", definition: harmlessEvent() };
  assert.deepEqual(PreviewResolver.preview(state, card, "yes", masters), PreviewResolver.commit(state, card, "yes", masters));
  assert.equal(state.gold, 500);
});

test("count_at_leastは魔術師補助を各メンバーのパラメータへ足してから達成人数を数える", () => {
  const party = [
    character({ jobId: "mage", base: { intelligence: 15, strength: 10 } }), // 補助+2、実効筋力5
    character({ jobId: "mage", base: { intelligence: 20, strength: 10 } }), // 補助+3、実効筋力5
    character({ jobId: "ranger", base: { strength: 10 } }), // 実効筋力12→17
    character({ jobId: "warrior", base: { strength: 10 } }) // 実効筋力15→20
  ];
  const result = partyEvaluation(party, {
    parameter: "strength",
    aggregation: "count_at_least",
    threshold: 17,
    target: 2
  }, masters);
  assert.equal(result.magicAssist, 5);
  assert.equal(result.baseValue, 0);
  assert.equal(result.value, 2);
});

test("死亡した僧侶は回復せず、生存僧侶の回復は最大HPを超えない", () => {
  const doomedPriest = character({ name: "死亡僧侶", jobId: "priest", currentHp: 5 });
  const wounded = character({ name: "負傷者", jobId: "ranger", currentHp: 117 });
  const event = harmlessEvent({
    accept: { label: "行う", reward: {}, baseCost: { hp_all: 10 }, costScaling: "none" }
  });
  const deadResult = EncounterResolver.resolve(runState([doomedPriest, wounded]), { kind: "event", definition: event }, "yes", masters);
  assert.equal(deadResult.state.party[0].currentHp, 107);
  assert.equal(deadResult.changes.some(({ type }) => type === "healing"), false);

  const priest = character({ name: "生存僧侶", jobId: "priest", base: { spirit: 20 } });
  const nearMax = character({ name: "軽傷", jobId: "ranger", currentHp: 117 });
  const healed = EncounterResolver.resolve(runState([priest, nearMax]), { kind: "event", definition: harmlessEvent() }, "no", masters);
  assert.equal(healed.state.party.find(({ id }) => id === nearMax.id).currentHp, 120);
  assert.equal(healed.changes.find(({ type }) => type === "healing").amount, 3);
});

test("Encounter確定ごとに全盗賊の実効器用半分をGoldへ加算しPreviewは元状態を変更しない", () => {
  const rogues = [character({ jobId: "rogue" }), character({ jobId: "rogue" })]; // effective17 => 8G each
  const state = runState(rogues);
  const card = { kind: "event", definition: harmlessEvent() };
  const preview = PreviewResolver.preview(state, card, "no", masters);
  const commit = PreviewResolver.commit(state, card, "no", masters);
  assert.equal(preview.state.gold, 516);
  assert.equal(state.gold, 500);
  assert.deepEqual(preview, commit);
  assert.ok(preview.changes.some(({ text }) => text === "盗賊収入 +16G"));

  const candidate = character({ jobId: "warrior" });
  const recruit = PreviewResolver.commit(state, { kind: "recruit", source: "encounter", character: candidate }, "yes", masters);
  assert.equal(recruit.state.gold, 416);
});

test("狩人2人は敵基本Gold報酬を1.4倍、逃走GoldとHPを3分の1へ変更する", () => {
  const rangers = [character({ jobId: "ranger" }), character({ jobId: "ranger" })];
  const enemy = {
    ...harmlessEvent(),
    id: "ranger_gold",
    kind: "enemy",
    retreatHpDamage: 12,
    accept: { label: "戦う", reward: { gold: 100 }, baseCost: {}, costScaling: "none" },
    reject: { label: "逃げる", effects: { gold: -30 } },
    bonusRewards: [{
      condition: { type: "job_present", jobId: "ranger" },
      reward: { gold: 50 },
      label: "追加報酬"
    }]
  };
  const yes = PreviewResolver.commit(runState(rangers), { kind: "enemy", definition: enemy }, "yes", masters);
  const no = PreviewResolver.commit(runState(rangers), { kind: "enemy", definition: enemy }, "no", masters);
  assert.equal(yes.state.gold, 690); // 基本100→140。bonus 50は倍率外
  assert.equal(no.state.gold, 490);
  for (const ranger of rangers) {
    assert.equal(no.state.party.find(({ id }) => id === ranger.id).currentHp, ranger.currentHp - 4);
  }
});

test("吟遊詩人は人数+1回D3を振って最小値を固定し、生成後は振り直さない", () => {
  const definition = harmlessEvent();
  const cases = [
    { count: 0, rolls: [3], expected: 3 },
    { count: 1, rolls: [3, 1], expected: 1 },
    { count: 3, rolls: [3, 2, 3, 2], expected: 2 }
  ];
  for (const current of cases) {
    const party = Array.from({ length: current.count }, () => character({ jobId: "bard" }));
    if (party.length === 0) party.push(character({ jobId: "warrior" }));
    const random = sequenceRandom(current.rolls);
    const card = { kind: "event", ...createEncounterInstance(definition, 2, random, party, masters) };
    assert.equal(card.targetRolls.length, current.count + 1);
    assert.equal(card.resolvedD3, current.expected);
    assert.equal(card.targetRoll, current.expected);
    const state = runState(party, { stageId: "stage_2", currentStage: 2 });
    PreviewResolver.preview(state, card, "yes", masters);
    PreviewResolver.commit(state, card, "yes", masters);
    assert.equal(random.rollCount(), current.count + 1);
  }
});
