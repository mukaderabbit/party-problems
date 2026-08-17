import test from "node:test";
import assert from "node:assert/strict";
import { presentChanges, summarizePartyWideChanges } from "../src/change-presenter.js";
import { createEncounterInstance } from "../src/encounter-instance.js";
import { encounterCanResolveTarget, encounterTargetIsValid, selectEncounterTarget } from "../src/encounter-targeting.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { encounterAvailableAtStage, RunProgression } from "../src/run-progression.js";
import { character, masters, runState } from "./helpers.js";

function fixedRandom({ roll = 2, targetIndex = 0 } = {}) {
  let targetPicks = 0;
  const random = () => 0;
  random.int = () => roll;
  random.pick = (items) => {
    targetPicks += 1;
    return items[Math.min(targetIndex, items.length - 1)];
  };
  random.weighted = (items) => items.find(({ id }) => id === "event") ?? items[0];
  random.targetPicks = () => targetPicks;
  return random;
}

function eventCard(definition, party, random = fixedRandom()) {
  return {
    kind: "event",
    ...createEncounterInstance(definition, 3, random, party, masters)
  };
}

test("同職3人への職業限定効果は3人全員だけに適用され、表示も職業単位に集約する", () => {
  const warriors = ["A", "B", "C"].map((name) => character({ name, jobId: "warrior" }));
  const outsider = character({ name: "D", jobId: "ranger" });
  const state = runState([...warriors, outsider], { stageId: "stage_2", currentStage: 2 });
  const definition = masters.eventsById.special_training_warrior;
  const result = PreviewResolver.commit(state, { kind: "event", definition }, "yes", masters);

  for (const warrior of warriors) {
    const after = result.state.party.find(({ id }) => id === warrior.id);
    assert.equal(after.base.strength, warrior.base.strength + 1);
    assert.equal(after.currentHp, warrior.currentHp - 4);
  }
  const afterOutsider = result.state.party.find(({ id }) => id === outsider.id);
  assert.equal(afterOutsider.base.strength, outsider.base.strength);
  assert.equal(afterOutsider.currentHp, outsider.currentHp);
  const displayed = summarizePartyWideChanges(result.changes, state.party).map(({ text }) => text);
  assert.ok(displayed.includes("戦士全員 筋力 +1"));
  assert.ok(displayed.includes("戦士全員 HP -4"));
});

test("対象職が0人なら職業限定効果も条件付き報酬も誤適用されない", () => {
  const party = [character({ jobId: "mage" }), character({ jobId: "ranger" })];
  const state = runState(party, { stageId: "stage_2", currentStage: 2 });
  const result = PreviewResolver.commit(state, { kind: "event", definition: masters.eventsById.warrior_contest }, "yes", masters);
  assert.deepEqual(result.state.party.map(({ base, currentHp }) => ({ strength: base.strength, currentHp })),
    party.map(({ base, currentHp }) => ({ strength: base.strength, currentHp })));
  assert.equal(result.state.gold, state.gold);
});

test("古代の祭壇の僧侶Bonusは僧侶全員だけへ精神+1を追加する", () => {
  const priests = [character({ jobId: "priest" }), character({ jobId: "priest" })];
  const outsider = character({ jobId: "ranger" });
  const state = runState([...priests, outsider]);
  const result = PreviewResolver.commit(state, eventCard(masters.eventsById.ancient_shrine, state.party), "yes", masters);
  for (const priest of priests) {
    assert.equal(result.state.party.find(({ id }) => id === priest.id).base.spirit, priest.base.spirit + 3);
  }
  assert.equal(result.state.party.find(({ id }) => id === outsider.id).base.spirit, outsider.base.spirit + 2);
});

test("職業イベントはStage 2、個人イベントはStage 3から解禁される", () => {
  const jobEvent = masters.eventsById.special_training_mage;
  const personalEvent = masters.eventsById.personal_equipment_upgrade;
  assert.equal(encounterAvailableAtStage(jobEvent, 1), false);
  assert.equal(encounterAvailableAtStage(jobEvent, 2), true);
  assert.equal(encounterAvailableAtStage(personalEvent, 2), false);
  assert.equal(encounterAvailableAtStage(personalEvent, 3), true);
});

test("職業イベントはrequiredJobIdの職業がパーティにいる場合だけ抽選候補になる", () => {
  const jobEvents = masters.events.filter(({ requiredJobId }) => requiredJobId);
  assert.equal(jobEvents.length, 9);
  for (const definition of jobEvents) {
    const otherJob = masters.jobs.find(({ id }) => id !== definition.requiredJobId).id;
    assert.equal(encounterCanResolveTarget(definition, [character({ jobId: otherJob })]), false, definition.id);
    assert.equal(encounterCanResolveTarget(definition, [character({ jobId: definition.requiredJobId })]), true, definition.id);
  }

  const localMasters = {
    ...masters,
    events: [masters.eventsById.special_training_warrior, masters.eventsById.special_training_mage]
  };
  const random = fixedRandom();
  const progression = new RunProgression(localMasters, random, { generate() {} });
  const state = runState([character({ jobId: "mage" })], { stageId: "stage_2", currentStage: 2 });
  const card = progression.nextCard(state);
  assert.equal(card.definition.id, "special_training_mage");
});

test("個人Selectorは指定方式で対象を決定し、同率はパーティ表示順を維持する", () => {
  const first = character({ name: "先頭", jobId: "warrior", base: { spirit: 5 }, currentHp: 40, traits: ["pacifist"] });
  const second = character({ name: "後方", jobId: "priest", base: { spirit: 20 }, currentHp: 20 });
  const party = [first, second];
  const definition = masters.eventsById.personal_counseling;
  const random = fixedRandom({ targetIndex: 1 });

  assert.equal(selectEncounterTarget({ ...definition, targetSelector: { type: "highest_parameter", parameter: "spirit" } }, party, masters, random).id, second.id);
  assert.equal(selectEncounterTarget(definition, party, masters, random).id, first.id);
  assert.equal(selectEncounterTarget({ ...definition, targetSelector: { type: "lowest_hp_ratio" } }, party, masters, random).id, second.id);
  assert.equal(selectEncounterTarget({ ...definition, targetSelector: { type: "highest_hp_missing" } }, party, masters, random).id, first.id);
  assert.equal(selectEncounterTarget({ ...definition, targetSelector: { type: "specific_job", jobId: "priest" } }, party, masters, random).id, second.id);
  assert.equal(selectEncounterTarget({ ...definition, targetSelector: { type: "specific_trait", traitId: "pacifist" } }, party, masters, random).id, first.id);
  assert.equal(encounterCanResolveTarget({ ...definition, targetSelector: { type: "specific_job", jobId: "bard" } }, party), false);
});

test("個人イベントのrandom対象は生成時の1回だけ選ばれPreviewとCommitで固定される", () => {
  const party = [character({ name: "A", jobId: "warrior" }), character({ name: "B", jobId: "mage" })];
  const state = runState(party, { stageId: "stage_3", currentStage: 3 });
  const random = fixedRandom({ targetIndex: 1 });
  const card = eventCard(masters.eventsById.personal_equipment_upgrade, party, random);
  assert.equal(card.targetCharacterId, party[1].id);
  assert.equal(card.targetCharacterName, "B");
  assert.equal(card.targetParameter, "intelligence");
  assert.equal(random.targetPicks(), 1);

  const first = PreviewResolver.preview(state, card, "yes", masters);
  const second = PreviewResolver.preview(state, card, "yes", masters);
  const committed = PreviewResolver.commit(state, card, "yes", masters);
  assert.deepEqual(first, second);
  assert.deepEqual(first, committed);
  assert.equal(card.targetCharacterId, party[1].id);
  assert.equal(random.targetPicks(), 1);
});

test("個人休憩は対象だけを回復し対象外だけへHP負担を適用する", () => {
  const target = character({ name: "重傷", jobId: "warrior", currentHp: 20 });
  const otherA = character({ name: "同行A", jobId: "mage", currentHp: 60 });
  const otherB = character({ name: "同行B", jobId: "ranger", currentHp: 70 });
  const party = [target, otherA, otherB];
  const state = runState(party, { stageId: "stage_3", currentStage: 3 });
  const card = eventCard(masters.eventsById.personal_rest, party);
  const result = PreviewResolver.commit(state, card, "yes", masters);
  assert.equal(card.targetCharacterId, target.id);
  assert.equal(result.state.party.find(({ id }) => id === target.id).currentHp, 70);
  assert.equal(result.state.party.find(({ id }) => id === otherA.id).currentHp, 50);
  assert.equal(result.state.party.find(({ id }) => id === otherB.id).currentHp, 60);
});

test("個人イベントの表示はTARGET・OTHERS・PARTYへ分離する", () => {
  const target = character({ name: "アリス", jobId: "warrior", currentHp: 20 });
  const other = character({ name: "ボブ", jobId: "ranger", currentHp: 70 });
  const party = [target, other];
  const state = runState(party, { stageId: "stage_3", currentStage: 3 });
  const restCard = eventCard(masters.eventsById.personal_rest, party);
  const rest = PreviewResolver.preview(state, restCard, "yes", masters);
  const restDisplay = presentChanges(rest.changes, party, restCard).map(({ text }) => text);
  assert.ok(restDisplay.includes("TARGET｜アリス"));
  assert.ok(restDisplay.includes("OTHERS｜対象外メンバー"));

  const gearCard = eventCard(masters.eventsById.personal_equipment_upgrade, party);
  const gear = PreviewResolver.preview(state, gearCard, "yes", masters);
  const gearDisplay = presentChanges(gear.changes, party, gearCard).map(({ text }) => text);
  assert.ok(gearDisplay.includes("TARGET｜アリス"));
  assert.ok(gearDisplay.includes("PARTY｜共通効果・資源"));
});

test("対象が脱退して無効になった個人Encounterは残存メンバー向けに再生成できる", () => {
  const first = character({ name: "残存", jobId: "warrior" });
  const departed = character({ name: "脱退", jobId: "mage" });
  const random = fixedRandom({ targetIndex: 1 });
  const localMasters = { ...masters, events: [masters.eventsById.personal_confession] };
  const progression = new RunProgression(localMasters, random, { generate() {} });
  const before = runState([first, departed], { stageId: "stage_3", currentStage: 3 });
  const card = progression.nextCard(before);
  assert.equal(card.targetCharacterId, departed.id);

  const after = { ...before, party: [first] };
  assert.equal(encounterTargetIsValid(card, after), false);
  const replacement = progression.replaceInvalidTarget(card, after);
  assert.notEqual(replacement.id, card.id);
  assert.equal(replacement.targetCharacterId, first.id);
  assert.equal(encounterTargetIsValid(replacement, after), true);
});

test("武器イベントは右で対象の職業得意値を成長させ、左でGoldを得る", () => {
  const target = character({ name: "戦士", jobId: "warrior" });
  const party = [target];
  const state = runState(party, { stageId: "stage_3", currentStage: 3 });
  const card = eventCard(masters.eventsById.personal_found_weapon, party);
  const yes = PreviewResolver.preview(state, card, "yes", masters);
  const no = PreviewResolver.preview(state, card, "no", masters);
  assert.equal(yes.state.party[0].base.strength, target.base.strength + 2);
  assert.equal(yes.state.gold, state.gold);
  assert.equal(no.state.party[0].base.strength, target.base.strength);
  assert.equal(no.state.gold, state.gold + 80);
});

test("カウンセリングは左右それぞれの対象・対象外効果がPreviewとCommitで一致する", () => {
  const target = character({ name: "対象", jobId: "warrior", base: { spirit: 5 } });
  const other = character({ name: "対象外", jobId: "mage", base: { spirit: 15 } });
  const party = [target, other];
  const state = runState(party, { stageId: "stage_3", currentStage: 3 });
  const card = eventCard(masters.eventsById.personal_counseling, party);

  for (const decision of ["yes", "no"]) {
    assert.deepEqual(
      PreviewResolver.preview(state, card, decision, masters),
      PreviewResolver.commit(state, card, decision, masters)
    );
  }
  const yes = PreviewResolver.preview(state, card, "yes", masters).state;
  const no = PreviewResolver.preview(state, card, "no", masters).state;
  assert.equal(yes.party.find(({ id }) => id === target.id).base.spirit, target.base.spirit + 2);
  assert.equal(yes.party.find(({ id }) => id === other.id).base.spirit, other.base.spirit - 1);
  assert.equal(no.party.find(({ id }) => id === target.id).base.spirit, target.base.spirit - 3);
  assert.equal(no.party.find(({ id }) => id === other.id).base.spirit, other.base.spirit);
});
