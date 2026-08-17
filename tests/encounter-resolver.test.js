import test from "node:test";
import assert from "node:assert/strict";
import { EncounterResolver, partyEvaluation } from "../src/encounter-resolver.js";
import { createEncounterInstance } from "../src/encounter-instance.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { CharacterGenerator } from "../src/character-generator.js";
import { createRandom } from "../src/random.js";
import { RunProgression } from "../src/run-progression.js";
import { character, harmlessEvent, masters, runState } from "./helpers.js";

function generatedEventCard(definition, party) {
  const random = () => 0;
  random.int = () => 1;
  return { kind: "event", ...createEncounterInstance(definition, 1, random, party, masters) };
}

test("max/sum/min/count_at_least/each の全評価方式を決定論的に集計する", () => {
  const party = [
    character({ jobId: "warrior", base: { strength: 10 } }),
    character({ jobId: "warrior", base: { strength: 20 } })
  ];
  assert.equal(partyEvaluation(party, { parameter: "strength", aggregation: "max", target: 1 }, masters).value, 30);
  assert.equal(partyEvaluation(party, { parameter: "strength", aggregation: "sum", target: 1 }, masters).value, 45);
  assert.equal(partyEvaluation(party, { parameter: "strength", aggregation: "min", target: 1 }, masters).value, 15);
  assert.equal(partyEvaluation(party, { parameter: "strength", aggregation: "count_at_least", threshold: 20, target: 1 }, masters).value, 1);
  assert.equal(partyEvaluation(party, { parameter: "strength", aggregation: "each", target: 1 }, masters).value, 15);
});

test("eachはhp_allコストを各メンバーの適性で個別算出する", () => {
  const first = character({ id: "first", jobId: "ranger", base: { strength: 10 } }); // effective 12
  const second = character({ id: "second", jobId: "ranger", base: { strength: 5 } }); // effective 6
  const beforeFirst = first.currentHp;
  const beforeSecond = second.currentHp;
  const definition = harmlessEvent({
    evaluation: { parameter: "strength", aggregation: "each", target: 10 },
    accept: { label: "行う", reward: {}, baseCost: { hp_all: 12 }, costScaling: "inverse_ratio" }
  });
  const result = EncounterResolver.resolve(runState([first, second]), { kind: "event", definition }, "yes", masters);
  assert.equal(result.state.party.find(({ id }) => id === "first").currentHp, beforeFirst - 10);
  assert.equal(result.state.party.find(({ id }) => id === "second").currentHp, beforeSecond - 20);
});

test("HPが0以下になったメンバーは即死亡してパーティから除外", () => {
  const doomed = character({ currentHp: 10 });
  const survivor = character();
  const definition = harmlessEvent({
    accept: { label: "行う", reward: {}, baseCost: { hp_all: 10 }, costScaling: "none" }
  });
  const result = EncounterResolver.resolve(runState([doomed, survivor]), { kind: "event", definition }, "yes", masters);
  assert.ok(!result.state.party.some(({ id }) => id === doomed.id));
  assert.ok(result.changes.some((change) => change.type === "death" && change.characterId === doomed.id));
});

test("死亡→根性無し→日和見→金魚の糞の複数離脱連鎖を安定まで解決", () => {
  const doomed = character({ id: "a", name: "A", jobId: "warrior", base: { strength: 1 }, currentHp: 5 });
  const coward = character({ id: "b", name: "B", jobId: "warrior", base: { strength: 10 }, traits: ["cowardly"] });
  const fair = character({ id: "c", name: "C", jobId: "warrior", base: { strength: 10 }, traits: ["fair_weather"] });
  const follower = character({
    id: "d",
    name: "D",
    jobId: "warrior",
    base: { strength: 10 },
    traits: [{ id: "goldfish_strength", state: { followTargetCharacterId: "c", followTargetCharacterName: "C" } }]
  });
  const enemy = {
    id: "chain_enemy",
    name: "連鎖テスト敵",
    kind: "enemy",
    evaluation: { parameter: "strength", aggregation: "max", target: 1 },
    accept: { label: "戦う", reward: {}, baseCost: { hp_weakest: 10 }, costScaling: "none" },
    reject: { label: "逃げる", effects: {} }
  };
  const result = EncounterResolver.resolve(runState([doomed, coward, fair, follower]), { kind: "enemy", definition: enemy }, "yes", masters);
  assert.deepEqual(result.changes.filter(({ type }) => ["death", "leave"].includes(type)).map(({ characterName }) => characterName), ["A", "B", "C", "D"]);
  assert.equal(result.state.party.length, 0);
  assert.equal(result.state.phase, "failed");
});

test("道連れの残り遭遇数を進行させ、0到達時に離脱", () => {
  const temporary = character({ traits: [{ id: "temporary_companion", state: { remainingEncounters: 1 } }] });
  const result = EncounterResolver.resolve(runState([temporary]), { kind: "event", definition: harmlessEvent() }, "no", masters);
  assert.equal(result.state.party.length, 0);
  assert.ok(result.changes.some((change) => change.type === "leave" && change.traitId === "temporary_companion"));
});

test("敵との戦闘・逃走は平和主義・戦闘狂をそれぞれ発火する", () => {
  const enemy = masters.enemiesById.slime;
  const pacifist = character({ traits: ["pacifist"] });
  const fighter = EncounterResolver.resolve(runState([pacifist]), { kind: "enemy", definition: enemy }, "yes", masters);
  assert.ok(fighter.changes.some((change) => change.traitId === "pacifist"));

  const junkie = character({ traits: ["battle_junkie"] });
  const fled = EncounterResolver.resolve(runState([junkie]), { kind: "enemy", definition: enemy }, "no", masters);
  assert.ok(fled.changes.some((change) => change.traitId === "battle_junkie"));
});

test("成立したbonusRewardsを複数すべて通常報酬へ加算する", () => {
  const warriorDwarf = character({ jobId: "warrior", speciesId: "dwarf", base: { strength: 20 } });
  const state = runState([warriorDwarf]);
  const result = EncounterResolver.resolve(state, generatedEventCard(masters.eventsById.fallen_tree, state.party), "yes", masters);
  assert.equal(result.state.gold, 541); // normal 25 + warrior 8 + dwarf 8
  assert.equal(result.changes.filter(({ type }) => type === "bonus").length, 2);
});

test("職業と特性のbonusRewardsも同時発動して基礎成長へ加算する", () => {
  const trainee = character({ jobId: "warrior", traits: ["battle_junkie"], base: { strength: 20 } });
  const state = runState([trainee]);
  const result = EncounterResolver.resolve(state, generatedEventCard(masters.eventsById.training_ground, state.party), "yes", masters);
  const survivor = result.state.party.find(({ id }) => id === trainee.id);
  assert.equal(survivor.base.strength, 24);
  assert.equal(result.changes.filter(({ type }) => type === "bonus").length, 2);
});

test("プレビューと確定は同一Resolver結果で完全一致し、入力状態を変更しない", () => {
  const state = runState([character({ jobId: "warrior", speciesId: "dwarf", base: { strength: 20 } })]);
  const before = structuredClone(state);
  const card = generatedEventCard(masters.eventsById.fallen_tree, state.party);
  const preview = PreviewResolver.preview(state, card, "yes", masters);
  const committed = PreviewResolver.commit(state, card, "yes", masters);
  assert.deepEqual(preview, committed);
  assert.deepEqual(state, before);
});

test("募集加入は100Gを消費し、既存メンバーの離脱までプレビューする", () => {
  const existing = character({ gender: "male", traits: ["hates_women"] });
  const candidate = character({ name: "新入り", gender: "female" });
  const state = runState([existing], { phase: "recruitment", initialCandidatesSeen: 0 });
  const card = { kind: "recruit", source: "initial", character: candidate };
  const preview = PreviewResolver.preview(state, card, "yes", masters);
  assert.equal(preview.state.gold, 400);
  assert.deepEqual(preview.state.party.map(({ id }) => id), [candidate.id]);
  assert.ok(preview.changes.some((change) => change.type === "leave" && change.characterId === existing.id));
  assert.deepEqual(state.party.map(({ id }) => id), [existing.id]);
});

test("初期募集はパーティが満員でもstages.json指定の15候補まで進行する", () => {
  const fullParty = Array.from({ length: 5 }, () => character());
  const candidate = character({ name: "候補" });
  const card = { kind: "recruit", source: "initial", character: candidate };
  const beforeLast = EncounterResolver.resolve(
    runState(fullParty, { phase: "recruitment", initialCandidatesSeen: 13 }),
    card,
    "no",
    masters
  );
  assert.equal(beforeLast.state.phase, "recruitment");
  const last = EncounterResolver.resolve(beforeLast.state, card, "no", masters);
  assert.equal(last.state.initialCandidatesSeen, 15);
  assert.equal(last.state.phase, "adventure");
});

test("Stage 1の30遭遇を処理するとボスが提示され、撃破で勝利する", () => {
  const random = createRandom("full-run-smoke");
  const generator = new CharacterGenerator(masters, random);
  const progression = new RunProgression(masters, random, generator);
  const party = Array.from({ length: 5 }, (_, index) => character({
    name: `勇者${index + 1}`,
    jobId: "warrior",
    base: { vitality: 15, strength: 15, intelligence: 15, dexterity: 15, spirit: 15, charisma: 15 }
  }));
  let state = runState(party);

  for (let index = 0; index < 30; index += 1) {
    const card = progression.nextCard(state);
    assert.notEqual(card.kind, "boss");
    const yes = PreviewResolver.preview(state, card, "yes", masters);
    const no = PreviewResolver.preview(state, card, "no", masters);
    const score = (result) => result.state.party.length * 1_000_000
      + result.state.party.reduce((sum, member) => sum + member.currentHp, 0) * 100
      + result.state.gold;
    state = (score(yes) >= score(no) ? yes : no).state;
    assert.notEqual(state.phase, "failed");
  }

  const boss = progression.nextCard(state);
  assert.equal(boss.kind, "boss");
  assert.equal(boss.definition.id, "boss_stage_1");
  const result = PreviewResolver.commit(state, boss, "yes", masters);
  assert.equal(result.state.phase, "won");
  assert.equal(result.state.outcome, "stage_clear");
});

test("全Encounterの左右選択を共通Resolverで処理できる", () => {
  const definitions = [...masters.enemies, ...masters.events, ...masters.bosses];
  for (const definition of definitions) {
    for (const decision of ["yes", "no"]) {
      const party = Array.from({ length: 5 }, (_, index) => character({
        name: `${definition.id}-${index}`,
        jobId: ["warrior", "mage", "priest", "rogue", "ranger"][index],
        speciesId: ["human", "elf", "dwarf", "beastfolk", "human"][index],
        base: { vitality: 30, strength: 30, intelligence: 30, dexterity: 30, spirit: 30, charisma: 30 },
        traits: index === 0 ? ["hates_species_elf"] : []
      }));
      const kind = definition.id.startsWith("boss_") ? "boss" : definition.kind;
      const card = {
        kind,
        ...createEncounterInstance(definition, 3, createRandom(`${definition.id}-${decision}`), party, masters)
      };
      assert.doesNotThrow(() => EncounterResolver.resolve(runState(party), card, decision, masters), `${definition.id}/${decision}`);
    }
  }
});

test("宿屋は金を消費して最大HP割合回復し、吟遊詩人と人間の値引きを加算する", () => {
  const bardHuman = character({
    jobId: "bard",
    speciesId: "human",
    currentHp: 40,
    traits: []
  });
  const result = EncounterResolver.resolve(
    runState([bardHuman]),
    { kind: "event", definition: masters.eventsById.roadside_inn },
    "yes",
    masters
  );
  assert.equal(result.state.gold, 455); // 60G消費、吟遊詩人+10G、人間+5G
  assert.equal(result.state.party[0].currentHp, 72); // bardのmax80、その40%=32回復
  assert.equal(result.changes.filter((change) => change.type === "bonus").length, 2);
});

test("薬草は固定値回復し、狩人ボーナスを加算して最大HPで止まる", () => {
  const ranger = character({ jobId: "ranger", currentHp: 110 }); // max120
  const result = EncounterResolver.resolve(
    runState([ranger]),
    { kind: "event", definition: masters.eventsById.healing_herbs },
    "yes",
    masters
  );
  assert.equal(result.state.party[0].currentHp, 120);
  const hpChange = result.changes.find((change) => change.type === "hp");
  assert.equal(hpChange.amount, 10); // 指定30ではなく実回復量
  assert.ok(result.changes.some((change) => change.type === "bonus"));
});

test("僧侶はEncounter終了時に実効精神の半分でHP欠損最大の負傷者を回復する", () => {
  const priest = character({ name: "僧侶", jobId: "priest", base: { spirit: 11 } }); // effective18, heal9
  const lowest = character({ name: "重傷者", jobId: "ranger", currentHp: 20 });
  const other = character({ name: "軽傷者", jobId: "warrior", currentHp: 25 });
  const state = runState([priest, lowest, other]);
  const card = { kind: "event", definition: harmlessEvent() };
  const preview = PreviewResolver.preview(state, card, "no", masters);
  const commit = PreviewResolver.commit(state, card, "no", masters);

  assert.deepEqual(preview, commit);
  assert.equal(preview.state.party.find(({ id }) => id === lowest.id).currentHp, 20);
  assert.equal(preview.state.party.find(({ id }) => id === other.id).currentHp, 34);
  const healing = preview.changes.find((change) => change.type === "healing");
  assert.equal(healing.healerId, priest.id);
  assert.equal(healing.characterId, other.id);
  assert.equal(healing.amount, 9);
});

test("複数の僧侶は表示順に回復し、回復後の現在HPから対象を選び直す", () => {
  const firstPriest = character({ name: "第一僧侶", jobId: "priest", base: { spirit: 10 } }); // heal8
  const secondPriest = character({ name: "第二僧侶", jobId: "priest", base: { spirit: 12 } }); // heal10
  const firstTarget = character({ name: "負傷A", currentHp: 10 });
  const secondTarget = character({ name: "負傷B", currentHp: 15 });
  const result = EncounterResolver.resolve(
    runState([firstPriest, secondPriest, firstTarget, secondTarget]),
    { kind: "event", definition: harmlessEvent() },
    "no",
    masters
  );

  assert.equal(result.state.party.find(({ id }) => id === firstTarget.id).currentHp, 18);
  assert.equal(result.state.party.find(({ id }) => id === secondTarget.id).currentHp, 25);
  assert.deepEqual(result.changes.filter(({ type }) => type === "healing").map(({ healerName, characterName, amount }) =>
    [healerName, characterName, amount]
  ), [
    ["第一僧侶", "負傷A", 8],
    ["第二僧侶", "負傷B", 10]
  ]);
});
