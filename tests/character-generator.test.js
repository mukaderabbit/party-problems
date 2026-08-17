import test from "node:test";
import assert from "node:assert/strict";
import { CharacterGenerator } from "../src/character-generator.js";
import { EncounterResolver } from "../src/encounter-resolver.js";
import { createRandom } from "../src/random.js";
import { character, masters, runState } from "./helpers.js";

function firstChoiceRandom() {
  const random = () => 0;
  random.int = (minimum) => minimum;
  random.pick = (items) => items[0];
  random.weighted = (items) => items[0];
  return random;
}

test("同一ランの生成候補と引き継ぎメンバーでキャラクター名が重複しない", () => {
  const generator = new CharacterGenerator(masters, firstChoiceRandom());
  const stage = masters.stagesById.stage_1;
  const carryover = character({ id: "character-20", name: "アレン", gender: "male" });
  generator.reserveExistingCharacterIds([carryover]);

  const generated = Array.from({ length: 20 }, () => generator.generate(stage, [carryover]));
  const names = [carryover.name, ...generated.map(({ name }) => name)];
  assert.equal(new Set(names).size, names.length);
  assert.ok(generated.some(({ name }) => /\d+$/.test(name)), "基本名を使い切った後は番号付きの一意名を使う");
  assert.equal(generated[0].id, "character-21");
});

test("Stage 1生成値・種族・職業・特性数が正本の範囲内", () => {
  const generator = new CharacterGenerator(masters, createRandom("generation-range"));
  const stage = masters.stagesById.stage_1;
  for (let index = 0; index < 200; index += 1) {
    const generated = generator.generate(stage, []);
    for (const value of Object.values(generated.base)) assert.ok(value >= 5 && value <= 15);
    assert.ok(masters.speciesById[generated.speciesId]);
    assert.ok(masters.jobsById[generated.jobId]);
    assert.ok(generated.traits.length >= 0 && generated.traits.length <= 3);
    const portrait = masters.portraitsById[generated.portraitId];
    assert.ok(portrait);
    assert.equal(portrait.speciesId, generated.speciesId);
    assert.equal(portrait.gender, generated.gender);
    assert.equal(portrait.jobId, generated.jobId);
  }
});

test("段階的フィルタで生成した候補本人は加入直後の連鎖でも残る", () => {
  const random = createRandom("generation-safety");
  const generator = new CharacterGenerator(masters, random);
  const stage = masters.stagesById.stage_1;
  const party = [
    character({ gender: "male", speciesId: "human", jobId: "warrior" }),
    character({ gender: "female", speciesId: "elf", jobId: "mage" }),
    character({ gender: "female", speciesId: "dwarf", jobId: "priest" })
  ];
  for (let index = 0; index < 100; index += 1) {
    const candidate = generator.generate(stage, party);
    const state = runState(structuredClone(party), { gold: 500 });
    const result = EncounterResolver.resolve(state, { kind: "recruit", source: "encounter", character: candidate }, "yes", masters);
    assert.ok(result.state.party.some(({ id }) => id === candidate.id), `${candidate.name}: ${candidate.traits.map(({ id }) => id).join(",")}`);
  }
});

test("引き継ぎメンバーのCharacterIdを予約して次ラン候補との衝突を防ぐ", () => {
  const generator = new CharacterGenerator(masters, createRandom("reserved-id"));
  generator.reserveExistingCharacterIds([
    character({ id: "character-3" }),
    character({ id: "character-17" })
  ]);
  const generated = generator.generate(masters.stagesById.stage_1, []);
  assert.equal(generated.id, "character-18");
});
