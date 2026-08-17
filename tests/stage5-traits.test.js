import test from "node:test";
import assert from "node:assert/strict";
import { chainFutureDetails } from "../src/chain-presenter.js";
import { createEncounterInstance } from "../src/encounter-instance.js";
import { encounterCanResolveTarget } from "../src/encounter-targeting.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { encounterAvailableAtStage } from "../src/run-progression.js";
import { character, harmlessEvent, masters, runState } from "./helpers.js";

function fixedRandom(rolls = [2]) {
  let rollIndex = 0;
  let pickCount = 0;
  const random = () => 0;
  random.int = () => rolls[Math.min(rollIndex++, rolls.length - 1)];
  random.pick = (items) => {
    pickCount += 1;
    return items[0];
  };
  random.weighted = (items) => items[0];
  random.pickCount = () => pickCount;
  return random;
}

function stage5State(party, overrides = {}) {
  return runState(party, { stageId: "stage_5", currentStage: 5, ...overrides });
}

function stage5Card(definition, party, random = fixedRandom()) {
  return { kind: definition.kind, ...createEncounterInstance(definition, 5, random, party, masters) };
}

test("AddTraitは対象へ追加後すぐ条件を再評価し、即離脱と日和見連鎖をPreviewする", () => {
  const target = character({ id: "target", name: "対象", speciesId: "human" });
  const elf = character({ id: "elf", name: "エルフ", speciesId: "elf" });
  const follower = character({ id: "follower", name: "日和見", traits: ["fair_weather"] });
  const state = stage5State([target, elf, follower]);
  const definition = harmlessEvent({
    id: "add_trait_test",
    accept: {
      label: "受け入れる",
      reward: {},
      baseCost: {},
      costScaling: "none",
      targetEffects: [{
        target: { type: "target_character" },
        traitChanges: [{ type: "add", traitId: "hates_species_elf" }]
      }]
    }
  });
  const card = { kind: "event", definition, targetCharacterId: target.id, targetCharacterName: target.name };
  const before = structuredClone(state);
  const preview = PreviewResolver.preview(state, card, "yes", masters);
  const commit = PreviewResolver.commit(state, card, "yes", masters);

  assert.deepEqual(preview, commit);
  assert.deepEqual(state, before, "Previewでは実Stateを変更しない");
  assert.ok(commit.changes.some(({ type, characterId, traitId }) => type === "trait_added" && characterId === target.id && traitId === "hates_species_elf"));
  assert.ok(commit.changes.some(({ type, characterId }) => type === "leave" && characterId === target.id));
  assert.ok(commit.changes.some(({ type, characterId }) => type === "leave" && characterId === follower.id));
  assert.deepEqual(commit.state.party.map(({ id }) => id), [elf.id]);
});

test("RemoveTraitは指定Traitだけを削除し、状態付きの削除不能Traitを候補にしない", () => {
  const target = character({
    id: "counsel-target",
    name: "相談者",
    traits: [
      { id: "training", state: { parameter: "strength", threshold: 99 } },
      { id: "battle_junkie", state: {} },
      { id: "pacifist", state: {} }
    ]
  });
  const state = stage5State([target]);
  const random = fixedRandom();
  const card = stage5Card(masters.eventsById.stage5_counseling, state.party, random);
  assert.equal(card.targetCharacterId, target.id);
  assert.equal(card.targetTraitId, "battle_junkie");
  assert.equal(random.pickCount(), 2, "対象CharacterとTraitを生成時に1回ずつ固定する");

  const preview = PreviewResolver.preview(state, card, "yes", masters);
  const commit = PreviewResolver.commit(state, card, "yes", masters);
  assert.deepEqual(preview, commit);
  assert.equal(random.pickCount(), 2, "Preview/Commitでは対象を再抽選しない");
  assert.equal(commit.state.gold, 350);
  assert.deepEqual(commit.state.party[0].traits.map(({ id }) => id), ["training", "pacifist"]);
  assert.ok(commit.changes.some(({ type, traitId }) => type === "trait_removed" && traitId === "battle_junkie"));

  const rejected = PreviewResolver.commit(state, card, "no", masters);
  assert.equal(rejected.state.gold, 500);
  assert.deepEqual(rejected.state.party[0].traits.map(({ id }) => id), ["training", "battle_junkie", "pacifist"]);

  const statefulOnly = [character({ traits: [{ id: "temporary_companion", state: { remainingEncounters: 3 } }] })];
  assert.equal(encounterCanResolveTarget(masters.eventsById.stage5_counseling, statefulOnly, masters), false);
});

test("RemoveTrait後もTrait条件を即時再評価する", () => {
  const target = character({
    id: "remove-reevaluate",
    name: "再評価対象",
    speciesId: "human",
    traits: ["battle_junkie", "hates_species_elf"]
  });
  const elf = character({ id: "remove-reevaluate-elf", name: "同伴エルフ", speciesId: "elf" });
  const state = stage5State([target, elf]);
  const definition = harmlessEvent({
    id: "remove_trait_reevaluate_test",
    accept: {
      label: "受け入れる",
      reward: {},
      baseCost: {},
      costScaling: "none",
      targetEffects: [{
        target: { type: "target_character" },
        traitChanges: [{ type: "remove", traitId: "battle_junkie" }]
      }]
    }
  });
  const card = { kind: "event", definition, targetCharacterId: target.id, targetCharacterName: target.name };
  const result = PreviewResolver.commit(state, card, "yes", masters);

  assert.ok(result.changes.some(({ type, traitId }) => type === "trait_removed" && traitId === "battle_junkie"));
  assert.ok(result.changes.some(({ type, characterId, traitId }) =>
    type === "leave" && characterId === target.id && traitId === "hates_species_elf"));
  assert.deepEqual(result.state.party.map(({ id }) => id), [elf.id]);
});

test("友好モンスター討伐はStage 5で解禁し、筋力最大者へ戦闘狂と報復予約を固定する", () => {
  const strongest = character({ id: "strongest", name: "最強", jobId: "warrior", base: { strength: 30 } });
  const other = character({ id: "other", name: "他", jobId: "ranger", base: { strength: 20 } });
  const party = [other, strongest];
  const definition = masters.eventsById.friendly_monster_hunt;
  assert.equal(encounterAvailableAtStage(definition, 4), false);
  assert.equal(encounterAvailableAtStage(definition, 5), true);
  const card = stage5Card(definition, party, fixedRandom([2, 3, 4]));
  assert.equal(card.targetCharacterId, strongest.id);

  const state = stage5State(party);
  const preview = PreviewResolver.preview(state, card, "yes", masters);
  const commit = PreviewResolver.commit(state, card, "yes", masters);
  assert.deepEqual(preview, commit);
  assert.equal(commit.state.gold, 650);
  assert.ok(commit.state.party.find(({ id }) => id === strongest.id).traits.some(({ id }) => id === "battle_junkie"));
  assert.equal(commit.state.scheduledEncounters[0].encounterId, "monster_companion_revenge");
  assert.equal(commit.state.scheduledEncounters[0].remainingDelay, 7);

  const details = chainFutureDetails(card, masters);
  assert.equal(details.title, "仲間モンスターの報復");
  assert.ok(details.lines.includes("右：戦う"));
  assert.ok(details.lines.includes("左：逃げる"));
  assert.equal(details.lines.some((line) => line.includes("7")), false, "発生時期は表示しない");

  const rejected = PreviewResolver.commit(state, card, "no", masters);
  assert.ok(rejected.state.party.every((member) => member.base.charisma === party.find(({ id }) => id === member.id).base.charisma - 1));
  assert.equal(rejected.state.scheduledEncounters?.length ?? 0, 0);
});

test("強敵から逃げると狩人はGoldとHPだけを軽減し、筋力最低者への根性無しは防がない", () => {
  const weakest = character({ id: "weakest", name: "最弱", jobId: "ranger", base: { strength: 5 } });
  const ranger = character({ id: "ranger", name: "狩人", jobId: "ranger", base: { strength: 20 } });
  const party = [ranger, weakest];
  const definition = masters.enemiesById.formidable_foe;
  assert.equal(encounterAvailableAtStage(definition, 4), false);
  const card = stage5Card(definition, party);
  assert.equal(card.targetCharacterId, weakest.id);
  const state = stage5State(party);
  const preview = PreviewResolver.preview(state, card, "no", masters);
  const commit = PreviewResolver.commit(state, card, "no", masters);

  assert.deepEqual(preview, commit);
  assert.equal(commit.state.gold, 494); // floor(18 / (1 + 2))
  assert.ok(commit.state.party.every((member) => member.currentHp === party.find(({ id }) => id === member.id).currentHp - 6));
  assert.ok(commit.state.party.find(({ id }) => id === weakest.id).traits.some(({ id }) => id === "cowardly"));
  assert.ok(commit.changes.some(({ type, characterId }) => type === "trait_added" && characterId === weakest.id));
});

test("かばうEventは嫌悪対象とのペアだけを生成し、左右で固定対象へ別の代償を適用する", () => {
  const protectedCharacter = character({
    id: "protected",
    name: "ボブ",
    speciesId: "human",
    traits: ["hates_species_elf"]
  });
  const protector = character({ id: "protector", name: "アリス", speciesId: "elf", jobId: "ranger" });
  const unrelated = character({ id: "unrelated", name: "キャロル", speciesId: "dwarf", jobId: "ranger" });
  const party = [protectedCharacter, protector, unrelated];
  const definition = masters.eventsById.hatred_protection;
  assert.equal(encounterCanResolveTarget(definition, [protectedCharacter, unrelated], masters), false);
  assert.equal(encounterCanResolveTarget(definition, party, masters), true);
  const card = stage5Card(definition, party);
  assert.equal(card.protectorCharacterId, protector.id);
  assert.equal(card.protectedCharacterId, protectedCharacter.id);
  assert.equal(card.removeTraitId, "hates_species_elf");

  const state = stage5State(party);
  const accepted = PreviewResolver.commit(state, card, "yes", masters);
  assert.equal(accepted.state.party.find(({ id }) => id === protector.id).currentHp, protector.currentHp - 25);
  assert.equal(accepted.state.party.find(({ id }) => id === protectedCharacter.id).traits.some(({ id }) => id === "hates_species_elf"), false);
  assert.ok(accepted.changes.some(({ type, traitId }) => type === "trait_removed" && traitId === "hates_species_elf"));

  const rejected = PreviewResolver.commit(state, card, "no", masters);
  assert.equal(rejected.state.party.find(({ id }) => id === protectedCharacter.id).currentHp, protectedCharacter.currentHp - 15);
  assert.ok(rejected.state.party.find(({ id }) => id === protectedCharacter.id).traits.some(({ id }) => id === "hates_species_elf"));
  assert.equal(rejected.state.party.find(({ id }) => id === protector.id).currentHp, protector.currentHp);
});

test("Stage 5の人格変化EncounterはStage 4以前の通常抽選候補に入らない", () => {
  for (const definition of [
    masters.eventsById.friendly_monster_hunt,
    masters.eventsById.hatred_protection,
    masters.eventsById.stage5_counseling,
    masters.enemiesById.formidable_foe
  ]) {
    assert.equal(encounterAvailableAtStage(definition, 4), false);
    assert.equal(encounterAvailableAtStage(definition, 5), true);
  }
});
