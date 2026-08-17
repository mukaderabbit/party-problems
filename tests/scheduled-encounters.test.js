import test from "node:test";
import assert from "node:assert/strict";
import { chainFutureDetails } from "../src/chain-presenter.js";
import { CharacterGenerator } from "../src/character-generator.js";
import { createEncounterInstance } from "../src/encounter-instance.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { createRandom } from "../src/random.js";
import { encounterAvailableAtStage, RunProgression } from "../src/run-progression.js";
import { character, harmlessEvent, masters, runState } from "./helpers.js";

function sequenceRandom(rolls, pickLast = false) {
  let index = 0;
  const random = () => 0;
  random.int = () => rolls[Math.min(index++, rolls.length - 1)];
  random.pick = (items) => pickLast ? items.at(-1) : items[0];
  random.weighted = (items) => items.find(({ id }) => id === "event") ?? items[0];
  random.rollCount = () => index;
  return random;
}

function stage4State(party, overrides = {}) {
  return runState(party, { stageId: "stage_4", currentStage: 4, ...overrides });
}

test("Stage 4チェーン開始イベントはStage 1〜3で出ずStage 4から出現する", () => {
  const starts = masters.events.filter(({ chain, minStage }) => chain && minStage === 4);
  assert.equal(starts.length, 5);
  for (const definition of starts) {
    assert.equal(encounterAvailableAtStage(definition, 1), false);
    assert.equal(encounterAvailableAtStage(definition, 2), false);
    assert.equal(encounterAvailableAtStage(definition, 3), false);
    assert.equal(encounterAvailableAtStage(definition, 4), true);
  }
});

test("チェーンdelayは2D6で固定され、右だけが後続を予約しPreviewは本番Stateを変更しない", () => {
  const member = character({ jobId: "warrior" });
  const state = stage4State([member], { scheduledEncounters: [], nextScheduledOrder: 0 });
  const definition = masters.eventsById.collapsed_orphanage;
  const random = sequenceRandom([2, 3, 4]);
  const card = { kind: "event", ...createEncounterInstance(definition, 4, random, state.party, masters) };
  assert.deepEqual(card.chainDelayRolls, [3, 4]);
  assert.equal(card.chainDelay, 7);
  assert.equal(random.rollCount(), 3);

  const preview = PreviewResolver.preview(state, card, "yes", masters);
  assert.equal(state.scheduledEncounters.length, 0);
  assert.equal(preview.state.scheduledEncounters.length, 1);
  assert.equal(preview.state.scheduledEncounters[0].remainingDelay, 7);
  assert.equal(preview.state.scheduledEncounters[0].encounterId, "orphanage_thanks");
  assert.equal(preview.state.scheduledEncounters[0].sourceChainId, "orphanage_chain");
  assert.ok(preview.changes.some(({ text }) => text === "後日イベント予約：孤児院からのお礼"));
  assert.deepEqual(preview, PreviewResolver.commit(state, card, "yes", masters));
  assert.equal(random.rollCount(), 3);

  const rejected = PreviewResolver.commit(state, card, "no", masters);
  assert.equal(rejected.state.scheduledEncounters.length, 0);
});

test("後続詳細は開始カードから全報酬を確認できるがdelay値を含まない", () => {
  const card = {
    chainFollowUpEncounterId: "orphanage_thanks",
    chainDelay: 7,
    chainDelayRolls: [3, 4]
  };
  const details = chainFutureDetails(card, masters);
  assert.equal(details.title, "孤児院からのお礼");
  assert.equal(details.timingLabel, "後日発生（時期非公開）");
  assert.deepEqual(details.lines, ["Gold +350", "全員 HP +20", "全員 精神 +1"]);
  assert.equal("chainDelay" in details, false);
  assert.equal("remainingDelay" in details, false);
});

test("2件経過してdelayが0になると後続が通常抽選より優先して必ず提示される", () => {
  const member = character({ jobId: "warrior" });
  const state = stage4State([member], { scheduledEncounters: [], nextScheduledOrder: 0 });
  const start = masters.eventsById.collapsed_orphanage;
  const card = { kind: "event", ...createEncounterInstance(start, 4, sequenceRandom([2, 1, 1]), state.party, masters) };
  let current = PreviewResolver.commit(state, card, "yes", masters).state;
  assert.equal(current.scheduledEncounters[0].remainingDelay, 2);

  const ordinary = { kind: "event", definition: harmlessEvent() };
  current = PreviewResolver.commit(current, ordinary, "no", masters).state;
  assert.equal(current.scheduledEncounters[0].remainingDelay, 1);
  current = PreviewResolver.commit(current, ordinary, "no", masters).state;
  assert.equal(current.scheduledEncounters[0].remainingDelay, 0);

  const progression = new RunProgression(masters, sequenceRandom([2]), { generate() {} });
  const followUp = progression.nextCard(current);
  assert.equal(followUp.source, "scheduled");
  assert.equal(followUp.definition.id, "orphanage_thanks");
  const resolved = PreviewResolver.commit(current, followUp, "yes", masters).state;
  assert.equal(resolved.scheduledEncounters.length, 0);
});

test("scheduledOnly後続は通常プールへ戻らず、複数予約は予約順に処理する", () => {
  const member = character({ jobId: "warrior" });
  const localMasters = {
    ...masters,
    events: [masters.eventsById.orphanage_thanks, masters.eventsById.collapsed_orphanage]
  };
  const progression = new RunProgression(localMasters, sequenceRandom([2]), { generate() {} });
  const ordinaryState = stage4State([member], { scheduledEncounters: [], nextScheduledOrder: 0 });
  const randomCard = progression.nextCard(ordinaryState);
  assert.equal(randomCard.definition.id, "collapsed_orphanage");

  let scheduledState = stage4State([member], {
    scheduledEncounters: [
      { encounterId: "orphanage_thanks", remainingDelay: 0, sourceChainId: "a", optionalTargetCharacterId: null, order: 2, payload: null },
      { encounterId: "merchant_reunion", remainingDelay: 0, sourceChainId: "b", optionalTargetCharacterId: null, order: 1, payload: null }
    ],
    nextScheduledOrder: 2
  });
  const first = progression.nextCard(scheduledState);
  assert.equal(first.definition.id, "merchant_reunion");
  scheduledState = PreviewResolver.commit(scheduledState, first, "yes", masters).state;
  assert.equal(scheduledState.scheduledEncounters[0].remainingDelay, 0, "後日イベント自体では他のdelayを進めない");
  const second = progression.nextCard(scheduledState);
  assert.equal(second.definition.id, "orphanage_thanks");
});

test("通常遭遇数に到達しても未到来の後日イベントをBossより先に提示する", () => {
  const member = character({ jobId: "warrior" });
  const stage = masters.stagesById.stage_4;
  const state = stage4State([member], {
    encountersResolved: stage.encounterCount,
    scheduledEncounters: [{
      encounterId: "research_results",
      remainingDelay: 9,
      sourceChainId: "research_chain",
      optionalTargetCharacterId: null,
      order: 1,
      payload: null
    }],
    nextScheduledOrder: 1
  });
  const progression = new RunProgression(masters, sequenceRandom([2]), { generate() {} });
  const card = progression.nextCard(state);
  assert.equal(card.source, "scheduled");
  assert.equal(card.definition.id, "research_results");
});

test("駆け出し冒険者は開始時の同一CharacterId・能力値で後続加入候補になる", () => {
  const member = character({ jobId: "warrior" });
  const state = stage4State([member], { scheduledEncounters: [], nextScheduledOrder: 0 });
  const localMasters = { ...masters, events: [masters.eventsById.rookie_training_request] };
  const random = createRandom("scheduled-recruit");
  const weighted = random.weighted;
  random.weighted = (items, getWeight) => items.some(({ id }) => id === "event")
    ? items.find(({ id }) => id === "event")
    : weighted(items, getWeight);
  const generator = new CharacterGenerator(localMasters, random);
  const progression = new RunProgression(localMasters, random, generator);
  const startCard = progression.nextCard(state);
  const futureCharacter = structuredClone(startCard.chainPayload.character);
  let scheduled = PreviewResolver.commit(state, startCard, "yes", localMasters).state;
  scheduled.scheduledEncounters[0].remainingDelay = 0;

  const recruitCard = progression.nextCard(scheduled);
  assert.equal(recruitCard.source, "scheduled");
  assert.equal(recruitCard.scheduledDefinition.id, "grown_adventurer");
  assert.deepEqual(recruitCard.character, futureCharacter);
});
