import test from "node:test";
import assert from "node:assert/strict";
import { CharacterGenerator } from "../src/character-generator.js";
import { createRandom } from "../src/random.js";
import { createTraitContext, lockGoldfishTarget, TraitResolver } from "../src/trait-resolver.js";
import { character, masters } from "./helpers.js";

function resolve(party, context = createTraitContext({ partyChanged: true })) {
  const state = { party };
  const result = TraitResolver.resolve(state, masters, context);
  return { state, result };
}

test("男嫌い・女嫌いは該当する他メンバーがいると離脱", () => {
  const woman = character({ name: "男嫌い", gender: "female", traits: ["hates_men"] });
  const man = character({ gender: "male" });
  assert.deepEqual(resolve([woman, man]).state.party.map(({ id }) => id), [man.id]);

  const man2 = character({ name: "女嫌い", gender: "male", traits: ["hates_women"] });
  const woman2 = character({ gender: "female" });
  assert.deepEqual(resolve([man2, woman2]).state.party.map(({ id }) => id), [woman2.id]);
});

test("男好き・女好きは他メンバー比率が閾値未満になると離脱", () => {
  const likesMen = character({ gender: "female", traits: ["likes_men"] });
  const oneMan = character({ gender: "male" });
  const twoWomen = [character({ gender: "female" }), character({ gender: "female" })];
  assert.ok(!resolve([likesMen, oneMan, ...twoWomen]).state.party.some(({ id }) => id === likesMen.id));

  const likesWomen = character({ gender: "male", traits: ["likes_women"] });
  const oneWoman = character({ gender: "female" });
  const twoMen = [character({ gender: "male" }), character({ gender: "male" })];
  assert.ok(!resolve([likesWomen, oneWoman, ...twoMen]).state.party.some(({ id }) => id === likesWomen.id));
});

test("種族好き・嫌いと亜人好き・嫌いを解決する", () => {
  const elfHater = character({ traits: ["hates_species_elf"] });
  const elf = character({ speciesId: "elf" });
  assert.ok(!resolve([elfHater, elf]).state.party.some(({ id }) => id === elfHater.id));

  const dwarfLover = character({ traits: ["likes_species_dwarf"] });
  const human = character({ speciesId: "human" });
  assert.ok(!resolve([dwarfLover, human]).state.party.some(({ id }) => id === dwarfLover.id));

  const demihumanLover = character({ traits: ["likes_demihuman"] });
  assert.ok(resolve([demihumanLover, elf]).state.party.some(({ id }) => id === demihumanLover.id));

  const demihumanHater = character({ traits: ["hates_demihuman"] });
  assert.ok(!resolve([demihumanHater, elf]).state.party.some(({ id }) => id === demihumanHater.id));
});

test("全6種の職業好きは対象職がいないと離脱する", () => {
  for (const jobId of ["warrior", "mage", "priest", "rogue", "ranger", "bard"]) {
    const holder = character({ jobId: "ranger", traits: [`likes_job_${jobId}`] });
    const wrongJob = jobId === "warrior" ? "mage" : "warrior";
    assert.ok(!resolve([holder, character({ jobId: wrongJob })]).state.party.some(({ id }) => id === holder.id));
    const supported = character({ jobId: "ranger", traits: [`likes_job_${jobId}`] });
    assert.ok(resolve([supported, character({ jobId })]).state.party.some(({ id }) => id === supported.id));
  }
});

test("自信喪失・バランス好き・統一主義を職業構成から解決する", () => {
  const confidence = character({ jobId: "warrior", traits: ["loss_of_confidence"] });
  assert.ok(!resolve([confidence, character({ jobId: "warrior" })]).state.party.some(({ id }) => id === confidence.id));

  const balanced = character({ jobId: "mage", traits: ["balanced_jobs"] });
  assert.ok(!resolve([balanced, character({ jobId: "warrior" }), character({ jobId: "warrior" })]).state.party.some(({ id }) => id === balanced.id));

  const unifier = character({ jobId: "warrior", traits: ["job_unifier"] });
  assert.ok(!resolve([unifier, character({ jobId: "mage" })]).state.party.some(({ id }) => id === unifier.id));
});

test("根性無し・日和見・戦闘狂・平和主義は対応トリガーだけで離脱", () => {
  const coward = character({ traits: ["cowardly"] });
  assert.equal(resolve([coward], createTraitContext({ deadIds: new Set(["dead"]) })).state.party.length, 0);

  const fair = character({ traits: ["fair_weather"] });
  assert.equal(resolve([fair], createTraitContext({ leftIds: new Set(["left"]) })).state.party.length, 0);

  const junkie = character({ traits: ["battle_junkie"] });
  assert.equal(resolve([junkie], createTraitContext({ combatFled: true })).state.party.length, 0);

  const pacifist = character({ traits: ["pacifist"] });
  assert.equal(resolve([pacifist], createTraitContext({ combatCommitted: true })).state.party.length, 0);
});

test("修行中は対象基礎値が閾値に達したparameter_changedで離脱", () => {
  const trainee = character({
    base: { strength: 12 },
    traits: [{ id: "training", state: { parameter: "strength", threshold: 12 } }]
  });
  const context = createTraitContext({ parameterChangedIds: new Set([trainee.id]) });
  assert.equal(resolve([trainee], context).state.party.length, 0);
});

test("道連れは残り遭遇数0で離脱", () => {
  const temporary = character({ traits: [{ id: "temporary_companion", state: { remainingEncounters: 0 } }] });
  assert.equal(resolve([temporary], createTraitContext({ encounterAdvanced: true })).state.party.length, 0);
});

test("金魚の糞は加入時に指定実効値最高の対象をロックし、後から変更しない", () => {
  const follower = character();
  const weak = character({ name: "弱い人", base: { strength: 5 }, jobId: "warrior" });
  const strong = character({ name: "強い人", base: { strength: 15 }, jobId: "warrior" });
  const trait = { id: "goldfish_strength", state: {} };
  lockGoldfishTarget(follower, trait, [weak, strong], masters, { pick: (items) => items[0] });
  assert.equal(trait.state.followTargetCharacterId, strong.id);
  assert.equal(trait.state.followTargetCharacterName, "強い人");

  const strongerLater = character({ base: { strength: 20 }, jobId: "warrior" });
  resolve([follower, weak, strong, strongerLater]);
  assert.equal(trait.state.followTargetCharacterId, strong.id);
});

test("金魚の糞はロック対象の死亡・離脱で離脱", () => {
  const target = character({ id: "target" });
  const follower = character({ traits: [{ id: "goldfish_vitality", state: { followTargetCharacterId: target.id, followTargetCharacterName: target.name } }] });
  const context = createTraitContext({ deadIds: new Set([target.id]), partyChanged: true });
  assert.equal(resolve([follower], context).state.party.length, 0);
});

test("特性候補フィルタは新規本人が即離脱する候補を除外する", () => {
  const generator = new CharacterGenerator(masters, createRandom("filter-test"));
  const candidate = character({ gender: "female", jobId: "mage", traits: [] });
  const existingMan = character({ gender: "male", jobId: "warrior" });
  assert.equal(generator.isSafeOnJoin(candidate, { id: "hates_men", state: {} }, [existingMan]), false);
  assert.equal(generator.isSafeOnJoin(candidate, { id: "likes_job_priest", state: {} }, [existingMan]), false);
});
