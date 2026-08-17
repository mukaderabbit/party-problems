import test from "node:test";
import assert from "node:assert/strict";
import { createRetryRunState } from "../src/domain.js";
import { PARAMETER_IDS } from "../src/constants.js";
import { effectiveParameter } from "../src/effective-parameter-calculator.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { RunProgression } from "../src/run-progression.js";
import { character, masters, runState } from "./helpers.js";

function bossCard(stageNumber) {
  const stage = masters.stagesByNumber[stageNumber];
  return {
    id: `test-boss-${stageNumber}`,
    kind: "boss",
    definition: masters.bossesById[stage.bossId],
    resolvedTarget: masters.bossesById[stage.bossId].evaluation.target
  };
}

function progressionRandom() {
  let picks = 0;
  const random = () => 0;
  random.int = () => 1;
  random.weighted = (items) => items.find(({ id }) => id === "enemy") ?? items[0];
  random.pick = (items) => { picks += 1; return items[0]; };
  random.pickCount = () => picks;
  return random;
}

test("Boss撤退は戦闘由来ダメージとGold1/10を適用し、生存者の成長・Trait状態を保持して同Stageを再開する", () => {
  const warrior = character({
    name: "戦士",
    jobId: "warrior",
    base: { strength: 18 },
    currentHp: 100,
    traits: [{ id: "temporary_companion", state: { remainingEncounters: 4 } }]
  });
  const priest = character({ name: "僧侶", jobId: "priest", base: { spirit: 20 }, currentHp: 95 });
  const champion = character({
    name: "犠牲者",
    jobId: "ranger",
    base: { vitality: 20, strength: 20, intelligence: 20, dexterity: 20, spirit: 20, charisma: 20 }
  });
  const ranger = character({ name: "狩人", jobId: "ranger", currentHp: 100 });
  const state = runState([warrior, priest, champion, ranger], {
    stageId: "stage_2",
    currentStage: 2,
    runNumber: 4,
    gold: 777,
    initialCandidatesSeen: 15,
    encountersResolved: masters.stagesById.stage_2.encounterCount,
    scheduledEncounters: [{ encounterId: "orphanage_thanks", remainingDelay: 3, order: 1 }],
    nextScheduledOrder: 1
  });
  const card = bossCard(2);
  const preview = PreviewResolver.preview(state, card, "no", masters);
  const commit = PreviewResolver.commit(state, card, "no", masters);

  assert.deepEqual(preview, commit);
  assert.equal(state.party[0].currentHp, 100, "Previewは本番Stateを変更しない");
  assert.ok(commit.changes.some(({ type, characterId, baseTotal }) =>
    type === "sacrifice" && characterId === champion.id && baseTotal === 120));
  assert.ok(!commit.state.party.some(({ id }) => id === champion.id));
  assert.equal(commit.state.party.find(({ id }) => id === warrior.id).currentHp, 62); // MaxHP140×20%+10=38
  assert.equal(commit.state.party.find(({ id }) => id === priest.id).currentHp, 65); // MaxHP100×20%+10=30
  assert.equal(commit.state.party.find(({ id }) => id === ranger.id).currentHp, 66); // 狩人でも軽減なし
  assert.equal(commit.changes.some(({ type }) => type === "healing"), false);
  assert.equal(commit.changes.some(({ text }) => text?.includes("不屈")), false);
  assert.equal(commit.state.party[0].base.strength, 18);
  assert.equal(commit.state.party[0].traits[0].state.remainingEncounters, 4);
  assert.equal(commit.state.gold, 77);
  assert.ok(commit.changes.some(({ type, text }) => type === "gold" && text === "Gold 777 → 77"));
  assert.equal(commit.state.currentStage, 2);
  assert.equal(commit.state.stageId, "stage_2");
  assert.equal(commit.state.phase, "adventure");
  assert.equal(commit.state.outcome, null);
  assert.equal(commit.state.runNumber, 5);
  assert.equal(commit.state.initialCandidatesSeen, 0);
  assert.equal(commit.state.encountersResolved, 0);
  assert.deepEqual(commit.state.scheduledEncounters, []);
  assert.equal(commit.state.nextScheduledOrder, 0);
  assert.ok(commit.changes.some(({ type, text }) => type === "run_restart" && text === "Stage 2を最初から再開"));
});

test("Boss撤退の犠牲と追加死亡からTrait離脱を安定まで解決する", () => {
  const sacrifice = character({
    name: "最強者",
    jobId: "ranger",
    base: { vitality: 20, strength: 20, intelligence: 20, dexterity: 20, spirit: 20, charisma: 20 }
  });
  const doomed = character({ name: "追加死亡", jobId: "ranger", currentHp: 34 });
  const coward = character({ name: "根性無し", jobId: "warrior", traits: ["cowardly"] });
  const survivor = character({ name: "生存者", jobId: "ranger" });
  const state = runState([sacrifice, doomed, coward, survivor], {
    encountersResolved: masters.stagesById.stage_1.encounterCount
  });
  const result = PreviewResolver.commit(state, bossCard(1), "no", masters);

  assert.deepEqual(result.state.party.map(({ name }) => name), ["生存者"]);
  assert.ok(result.changes.some(({ type, characterId }) => type === "sacrifice" && characterId === sacrifice.id));
  assert.ok(result.changes.some(({ type, characterId }) => type === "death" && characterId === sacrifice.id));
  assert.ok(result.changes.some(({ type, characterId }) => type === "death" && characterId === doomed.id));
  assert.ok(result.changes.some(({ type, characterId, traitId }) => type === "leave" && characterId === coward.id && traitId === "cowardly"));
  assert.equal(result.state.phase, "adventure");
});

test("Boss撤退の犠牲者は実効値合計ではなく基礎6値合計で決定する", () => {
  const baseWinner = character({
    name: "基礎値最大",
    jobId: "mage",
    base: { vitality: 12, strength: 12, intelligence: 12, dexterity: 12, spirit: 12, charisma: 12 }
  });
  const effectiveWinner = character({
    name: "実効値最大",
    jobId: "warrior",
    base: { vitality: 9, strength: 20, intelligence: 9, dexterity: 9, spirit: 9, charisma: 9 }
  });
  const survivor = character({
    name: "生存者",
    jobId: "ranger",
    base: { vitality: 5, strength: 5, intelligence: 5, dexterity: 5, spirit: 5, charisma: 5 }
  });
  const effectiveTotal = (member) => PARAMETER_IDS.reduce(
    (sum, parameter) => sum + effectiveParameter(member, parameter, masters),
    0
  );
  assert.ok(effectiveTotal(effectiveWinner) > effectiveTotal(baseWinner));

  const result = PreviewResolver.commit(runState([baseWinner, effectiveWinner, survivor]), bossCard(1), "no", masters);
  assert.equal(result.changes.find(({ type }) => type === "sacrifice").characterId, baseWinner.id);
});

test("Boss撤退の基礎値合計が同率ならCharacterId順で犠牲者を固定する", () => {
  const laterId = character({ id: "z-character", name: "Z" });
  const earlierId = character({ id: "a-character", name: "A" });
  const survivor = character({
    id: "survivor",
    name: "生存者",
    base: { vitality: 5, strength: 5, intelligence: 5, dexterity: 5, spirit: 5, charisma: 5 }
  });
  const result = PreviewResolver.commit(runState([laterId, earlierId, survivor]), bossCard(1), "no", masters);
  assert.equal(result.changes.find(({ type }) => type === "sacrifice").characterId, earlierId.id);
});

test("撤退後は通常Encounterを再抽選し、進行後に同じBossへ再挑戦できる", () => {
  const sacrifice = character({
    jobId: "ranger",
    base: { vitality: 20, strength: 20, intelligence: 20, dexterity: 20, spirit: 20, charisma: 20 }
  });
  const state = runState([sacrifice, character({ jobId: "ranger" })], {
    stageId: "stage_3",
    currentStage: 3,
    encountersResolved: masters.stagesById.stage_3.encounterCount
  });
  const retreated = PreviewResolver.commit(state, bossCard(3), "no", masters).state;
  const random = progressionRandom();
  const progression = new RunProgression(masters, random, { generate() {} });
  const firstCard = progression.nextCard(retreated);
  assert.equal(firstCard.kind, "enemy");
  assert.ok(random.pickCount() > 0, "通常Encounterを新たに抽選する");

  retreated.encountersResolved = masters.stagesById.stage_3.encounterCount;
  const retriedBoss = progression.nextCard(retreated);
  assert.equal(retriedBoss.kind, "boss");
  assert.equal(retriedBoss.definition.id, "boss_stage_3");
});

test("Boss撤退で全滅した場合の再出発先はStage 1の初期募集", () => {
  const doomed = character({ jobId: "ranger", currentHp: 1 });
  const state = runState([doomed], {
    stageId: "stage_4",
    currentStage: 4,
    runNumber: 7,
    encountersResolved: masters.stagesById.stage_4.encounterCount
  });
  const wiped = PreviewResolver.commit(state, bossCard(4), "no", masters).state;
  assert.equal(wiped.phase, "failed");
  assert.equal(wiped.outcome, "party_empty");

  const restarted = createRetryRunState(wiped, masters, "restart-stage-1");
  assert.equal(restarted.currentStage, 1);
  assert.equal(restarted.stageId, "stage_1");
  assert.equal(restarted.phase, "recruitment");
  assert.equal(restarted.party.length, 0);
  assert.equal(restarted.gold, 500);
});
