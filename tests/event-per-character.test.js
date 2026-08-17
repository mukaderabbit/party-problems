import test from "node:test";
import assert from "node:assert/strict";
import { presentSwipePreviewChanges } from "../src/change-presenter.js";
import { createEncounterInstance } from "../src/encounter-instance.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { character, harmlessEvent, masters, runState } from "./helpers.js";

function sequenceRandom(values = []) {
  let index = 0;
  const random = () => values[Math.min(index++, values.length - 1)] ?? 0;
  random.int = () => 2;
  random.pick = (items) => items[0];
  random.calls = () => index;
  return random;
}

function eventCard(definition, party, random = sequenceRandom()) {
  return {
    kind: "event",
    ...createEncounterInstance(definition, 1, random, party, masters)
  };
}

test("個別対象はEncounter生成時に1回だけ抽選しPreview・Commitで同じ人物へ適用する", () => {
  const party = [
    character({ id: "alice", name: "アリス" }),
    character({ id: "bob", name: "ボブ" }),
    character({ id: "carol", name: "キャロル" })
  ];
  const definition = harmlessEvent({
    id: "sparse_growth",
    accept: {
      label: "鍛える",
      reward: {
        base_parameter_all: { strength: 1 },
        perCharacterRoll: { chance: 0.5 }
      },
      baseCost: {},
      costScaling: "none"
    }
  });
  const random = sequenceRandom([0.2, 0.8, 0.1]);
  const card = eventCard(definition, party, random);
  const resolution = card.resolvedCharacterEffects[0];

  assert.deepEqual(resolution.appliedCharacterIds, ["alice", "carol"]);
  assert.deepEqual(resolution.skippedCharacterIds, ["bob"]);
  assert.equal(random.calls(), 3);

  const state = runState(party);
  const firstPreview = PreviewResolver.preview(state, card, "yes", masters);
  const secondPreview = PreviewResolver.preview(state, card, "yes", masters);
  const commit = PreviewResolver.commit(state, card, "yes", masters);
  assert.deepEqual(firstPreview, secondPreview);
  assert.deepEqual(firstPreview, commit);
  assert.equal(random.calls(), 3, "PreviewとCommitでは再抽選しない");
  assert.deepEqual(commit.changes
    .filter(({ type, parameter }) => type === "parameter" && parameter === "strength")
    .map(({ characterId, amount }) => [characterId, amount]), [["alice", 1], ["carol", 1]]);
  const displayed = presentSwipePreviewChanges(commit.changes, state.party, card).map(({ text }) => text);
  assert.ok(displayed.some((text) => text.includes("アリス")));
  assert.ok(displayed.some((text) => text.includes("キャロル")));
  assert.equal(displayed.some((text) => text.includes("ボブ")), false, "変化なしの人物はPreviewへ列挙しない");
});

test("上昇・下降の個別Effectは同一パラメータで符号を混在させず、別パラメータなら併存する", () => {
  const party = [character({ id: "a" }), character({ id: "b" }), character({ id: "c" })];
  const definition = harmlessEvent({
    id: "mixed_parameters",
    accept: {
      label: "進む",
      reward: {
        base_parameter_all: { strength: 1 },
        perCharacterRoll: { chance: 0.5 }
      },
      baseCost: {
        base_parameter_all: { spirit: -1 },
        perCharacterRoll: { chance: 0.5 }
      },
      costScaling: "none"
    }
  });
  const card = eventCard(definition, party, sequenceRandom([
    0.1, 0.9, 0.2,
    0.8, 0.1, 0.7
  ]));
  const result = PreviewResolver.commit(runState(party), card, "yes", masters);
  const strength = result.changes.filter(({ type, parameter }) => type === "parameter" && parameter === "strength");
  const spirit = result.changes.filter(({ type, parameter }) => type === "parameter" && parameter === "spirit");

  assert.deepEqual(strength.map(({ characterId, amount }) => [characterId, amount]), [["a", 1], ["c", 1]]);
  assert.deepEqual(spirit.map(({ characterId, amount }) => [characterId, amount]), [["b", -1]]);
  assert.ok(strength.every(({ amount }) => amount > 0));
  assert.ok(spirit.every(({ amount }) => amount < 0));
});

test("職業限定イベントは個別抽選せず対象職全員への効果を維持する", () => {
  const definition = masters.eventsById.special_training_warrior;
  assert.equal(definition.accept.reward?.perCharacterRoll, undefined);
  assert.equal(definition.accept.baseCost?.perCharacterRoll, undefined);
  assert.equal(definition.accept.targetEffects[0].target.type, "all_with_job");
});

test("薬草と宿屋は全員HP満タン時だけ回復以外のVariantへ固定される", () => {
  const ranger = character({ id: "ranger", jobId: "ranger" });
  const fullState = runState([ranger]);
  const herbs = eventCard(masters.eventsById.healing_herbs, fullState.party);
  assert.equal(herbs.resolvedVariantId, "party_full_hp");
  assert.equal(herbs.definition.accept.reward.gold, 25);
  assert.equal(herbs.definition.accept.reward.hp_all, undefined);
  const herbPreview = PreviewResolver.preview(fullState, herbs, "yes", masters);
  const herbCommit = PreviewResolver.commit(fullState, herbs, "yes", masters);
  assert.deepEqual(herbPreview, herbCommit);
  assert.equal(herbCommit.state.gold, 535);
  assert.equal(herbCommit.state.party[0].currentHp, ranger.currentHp);
  const herbReject = PreviewResolver.commit(fullState, herbs, "no", masters);
  assert.equal(herbReject.state.gold, fullState.gold);
  assert.equal(herbs.definition.reject.label, "見送る");

  const bard = character({ id: "bard", jobId: "bard", speciesId: "human" });
  const innState = runState([bard]);
  const inn = eventCard(masters.eventsById.roadside_inn, innState.party);
  assert.equal(inn.resolvedVariantId, "party_full_hp");
  assert.equal(inn.definition.accept.label, "交流する");
  assert.equal(inn.definition.accept.reward.hp_all_percent_max, undefined);
  assert.equal(PreviewResolver.commit(innState, inn, "yes", masters).state.gold, 530);
});

test("1人でも負傷していれば薬草と宿屋は通常回復内容になる", () => {
  const woundedRanger = character({ id: "wounded-ranger", jobId: "ranger", currentHp: 50 });
  const herbState = runState([woundedRanger]);
  const herbs = eventCard(masters.eventsById.healing_herbs, herbState.party);
  assert.equal(herbs.resolvedVariantId, null);
  assert.equal(herbs.definition.accept.reward.hp_all, 20);
  assert.equal(PreviewResolver.commit(herbState, herbs, "yes", masters).state.party[0].currentHp, 80);

  const woundedBard = character({ id: "wounded-bard", jobId: "bard", speciesId: "human", currentHp: 50 });
  const innState = runState([woundedBard]);
  const inn = eventCard(masters.eventsById.roadside_inn, innState.party);
  assert.equal(inn.resolvedVariantId, null);
  assert.equal(inn.definition.accept.label, "泊まる");
  const result = PreviewResolver.commit(innState, inn, "yes", masters);
  assert.equal(result.state.gold, 455);
  assert.ok(result.state.party[0].currentHp > woundedBard.currentHp);
});
