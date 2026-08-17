import test from "node:test";
import assert from "node:assert/strict";
import { createEncounterInstance, calculateResolvedTarget } from "../src/encounter-instance.js";
import { createNextRunState, nextStageDefinition } from "../src/domain.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { encounterAvailableAtStage, RunProgression } from "../src/run-progression.js";
import { character, masters, runState } from "./helpers.js";

function controlledRandom({ kind = "enemy", rolls = [2] } = {}) {
  let rollIndex = 0;
  const random = () => 0;
  random.int = () => rolls[Math.min(rollIndex++, rolls.length - 1)];
  random.weighted = (items) => items.find(({ id }) => id === kind) ?? items[0];
  random.pick = (items) => items.at(-1);
  random.rollCount = () => rollIndex;
  return random;
}

test("minStage未指定はStage 1から出現し、minStage=2はStage 1で除外・Stage 2で解禁する", () => {
  const basic = { ...masters.enemiesById.slime, id: "basic_enemy" };
  const advanced = { ...masters.enemiesById.ogre, id: "advanced_enemy", minStage: 2 };
  const localMasters = { ...masters, enemies: [basic, advanced] };

  assert.equal(encounterAvailableAtStage(basic, 1), true);
  assert.equal(encounterAvailableAtStage(advanced, 1), false);
  assert.equal(encounterAvailableAtStage(advanced, 2), true);

  const stage1Random = controlledRandom({ rolls: [1] });
  const stage1Progression = new RunProgression(localMasters, stage1Random, { generate() {} });
  const stage1Card = stage1Progression.nextCard(runState([character()]));
  assert.equal(stage1Card.definition.id, "basic_enemy");

  const stage2Random = controlledRandom({ rolls: [1] });
  const stage2Progression = new RunProgression(localMasters, stage2Random, { generate() {} });
  const stage2Card = stage2Progression.nextCard(runState([character()], { stageId: "stage_2", currentStage: 2 }));
  assert.equal(stage2Card.definition.id, "advanced_enemy");
});

test("baseTargetから指定式でresolvedTargetを算出する", () => {
  assert.deepEqual([1, 2, 3].map((roll) => calculateResolvedTarget(20, 1, roll)), [16, 20, 24]);
  assert.deepEqual([1, 2, 3].map((roll) => calculateResolvedTarget(20, 2, roll)), [20, 28, 36]);
  assert.deepEqual([1, 2, 3].map((roll) => calculateResolvedTarget(20, 3, roll)), [24, 36, 48]);
  assert.equal(calculateResolvedTarget(23, 2, 3), 39);
});

test("D3はEncounter生成時に1回だけ振り、Preview・Commitで固定値を共有する", () => {
  const random = controlledRandom({ rolls: [3] });
  const progression = new RunProgression(masters, random, { generate() {} });
  const state = runState([character({ base: { strength: 20 } })], { encountersResolved: 30 });
  const card = progression.nextCard(state);

  assert.equal(card.kind, "boss");
  assert.equal(card.targetRoll, 3);
  assert.equal(card.baseTarget, 85);
  assert.equal(card.resolvedTarget, calculateResolvedTarget(85, 1, 3));
  assert.equal(random.rollCount(), 1);

  const firstPreview = PreviewResolver.preview(state, card, "yes", masters);
  const secondPreview = PreviewResolver.preview(state, card, "yes", masters);
  const committed = PreviewResolver.commit(state, card, "yes", masters);
  assert.equal(firstPreview.evaluation.target, card.resolvedTarget);
  assert.equal(secondPreview.evaluation.target, card.resolvedTarget);
  assert.equal(committed.evaluation.target, card.resolvedTarget);
  assert.deepEqual(firstPreview, secondPreview);
  assert.deepEqual(firstPreview, committed);
  assert.equal(random.rollCount(), 1);
});

test("同じbaseTargetでも新しいEncounterインスタンスならD3により要求値が変化し得る", () => {
  const definition = {
    id: "scaling_test",
    evaluation: { parameter: "strength", aggregation: "sum", target: 20 }
  };
  const random = controlledRandom({ rolls: [1, 3] });
  const first = createEncounterInstance(definition, 2, random);
  const second = createEncounterInstance(definition, 2, random);
  assert.equal(first.resolvedTarget, 20);
  assert.equal(second.resolvedTarget, 36);
  assert.notEqual(first.resolvedTarget, second.resolvedTarget);
});

test("Stageが進むほど要求値のD3分布が高くなる", () => {
  const distribution = (stage) => [1, 2, 3].map((roll) => calculateResolvedTarget(20, stage, roll));
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const stage1 = distribution(1);
  const stage2 = distribution(2);
  const stage3 = distribution(3);
  assert.ok(average(stage2) > average(stage1));
  assert.ok(average(stage3) > average(stage2));
  assert.ok(stage2.every((value, index) => value >= stage1[index]));
  assert.ok(stage3.every((value, index) => value >= stage2[index]));
});

test("Stage 2〜5のボスを順番に使用し、Stage 5をゲームクリア終端とする", () => {
  const survivors = Array.from({ length: 5 }, (_, index) => character({
    name: `継続${index + 1}`,
    jobId: "warrior",
    base: { vitality: 40, strength: 40, intelligence: 40, dexterity: 40, spirit: 40, charisma: 40 }
  }));
  const clearedStage1 = runState(survivors, { phase: "won", outcome: "stage_clear" });
  const stage2 = createNextRunState(clearedStage1, masters, "stage-2");
  stage2.encountersResolved = masters.stagesById.stage_2.encounterCount;
  const stage2Progression = new RunProgression(masters, controlledRandom({ rolls: [2] }), { generate() {} });
  const stage2Boss = stage2Progression.nextCard(stage2);
  assert.equal(stage2Boss.definition.id, "boss_stage_2");
  const clearedStage2 = PreviewResolver.commit(stage2, stage2Boss, "yes", masters).state;
  assert.equal(clearedStage2.outcome, "stage_clear");

  const stage3 = createNextRunState(clearedStage2, masters, "stage-3");
  assert.equal(stage3.currentStage, 3);
  stage3.encountersResolved = masters.stagesById.stage_3.encounterCount;
  const stage3Progression = new RunProgression(masters, controlledRandom({ rolls: [2] }), { generate() {} });
  const stage3Boss = stage3Progression.nextCard(stage3);
  assert.equal(stage3Boss.definition.id, "boss_stage_3");
  const clearedStage3 = PreviewResolver.commit(stage3, stage3Boss, "yes", masters).state;
  assert.equal(clearedStage3.outcome, "stage_clear");

  const stage4 = createNextRunState(clearedStage3, masters, "stage-4");
  assert.equal(stage4.currentStage, 4);
  stage4.encountersResolved = masters.stagesById.stage_4.encounterCount;
  const stage4Progression = new RunProgression(masters, controlledRandom({ rolls: [2] }), { generate() {} });
  const stage4Boss = stage4Progression.nextCard(stage4);
  assert.equal(stage4Boss.definition.id, "boss_stage_4");
  const clearedStage4 = PreviewResolver.commit(stage4, stage4Boss, "yes", masters).state;
  assert.equal(clearedStage4.outcome, "stage_clear");

  const stage5 = createNextRunState(clearedStage4, masters, "stage-5");
  assert.equal(stage5.currentStage, 5);
  stage5.encountersResolved = masters.stagesById.stage_5.encounterCount;
  const stage5Progression = new RunProgression(masters, controlledRandom({ rolls: [2] }), { generate() {} });
  const stage5Boss = stage5Progression.nextCard(stage5);
  assert.equal(stage5Boss.definition.id, "boss_stage_5");
  const gameClear = PreviewResolver.commit(stage5, stage5Boss, "yes", masters).state;
  assert.equal(gameClear.outcome, "game_clear");
  assert.equal(nextStageDefinition(gameClear, masters), null);
});
