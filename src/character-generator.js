import { PARAMETER_IDS } from "./constants.js";
import { clone } from "./domain.js";
import { maxHp } from "./effective-parameter-calculator.js";
import { rollDice } from "./random.js";
import { createTraitContext, lockGoldfishTarget, TraitResolver } from "./trait-resolver.js";

const NAMES = {
  male: ["アレン", "ボリス", "カイ", "ダリオ", "エドガー", "フィン", "ガレス", "ハロルド", "イヴァン", "ジュード", "レオン", "マルコ", "ノア", "オスカー", "ローワン"],
  female: ["アリス", "ベラ", "キャロル", "ディアナ", "エマ", "フレイ", "グレタ", "ハンナ", "イリス", "ジュリア", "リナ", "ミラ", "ノラ", "オリヴィア", "ルーシー"]
};

const TRAIT_COUNTS = [
  { count: 0, weight: 35 },
  { count: 1, weight: 40 },
  { count: 2, weight: 20 },
  { count: 3, weight: 5 }
];

export class CharacterGenerator {
  constructor(masters, random) {
    this.masters = masters;
    this.random = random;
    this.serial = 0;
    this.usedNames = new Set();
  }

  reserveExistingCharacters(party) {
    for (const character of party) {
      const match = /^character-(\d+)$/.exec(character.id);
      if (match) this.serial = Math.max(this.serial, Number(match[1]));
      this.usedNames.add(character.name);
    }
  }

  reserveExistingCharacterIds(party) {
    this.reserveExistingCharacters(party);
  }

  getState() {
    return {
      serial: this.serial,
      usedNames: [...this.usedNames]
    };
  }

  restoreState(snapshot) {
    if (!snapshot || !Number.isInteger(snapshot.serial) || snapshot.serial < 0 || !Array.isArray(snapshot.usedNames)) {
      throw new Error("Invalid CharacterGenerator state");
    }
    this.serial = snapshot.serial;
    this.usedNames = new Set(snapshot.usedNames.map(String));
  }

  createUniqueName(gender) {
    const available = NAMES[gender].filter((name) => !this.usedNames.has(name));
    if (available.length) {
      const name = this.random.pick(available);
      this.usedNames.add(name);
      return name;
    }

    const baseName = this.random.pick(NAMES[gender]);
    let suffix = 2;
    while (this.usedNames.has(`${baseName}${suffix}`)) suffix += 1;
    const name = `${baseName}${suffix}`;
    this.usedNames.add(name);
    return name;
  }

  generate(stage, party) {
    this.reserveExistingCharacters(party);
    this.serial += 1;
    // TODO(spec): gender generation weights are not present in GameData.
    const gender = this.random() < 0.5 ? "male" : "female";
    const species = this.random.weighted(this.masters.species, (item) => item.generationWeight);
    const job = this.random.pick(this.masters.jobs);
    const base = Object.fromEntries(PARAMETER_IDS.map((parameter) => [
      parameter,
      rollDice(this.random, stage.characterRoll)
    ]));
    const character = {
      id: `character-${this.serial}`,
      name: this.createUniqueName(gender),
      gender,
      speciesId: species.id,
      jobId: job.id,
      base,
      currentHp: 0,
      traits: []
    };
    const portraits = this.masters.portraits.filter((portrait) =>
      portrait.speciesId === character.speciesId
      && portrait.gender === character.gender
      && portrait.jobId === character.jobId
    );
    if (portraits.length === 0) {
      throw new Error(`Portrait not found: ${character.speciesId}/${character.gender}/${character.jobId}`);
    }
    character.portraitId = this.random.pick(portraits).id;
    character.currentHp = maxHp(character, this.masters);

    const wantedCount = this.random.weighted(TRAIT_COUNTS).count;
    for (let index = 0; index < wantedCount; index += 1) {
      const selectedIds = new Set(character.traits.map((trait) => trait.id));
      const candidates = [];
      for (const definition of this.masters.traits) {
        if (selectedIds.has(definition.id)) continue;
        const trait = this.instantiateTrait(definition, character, party);
        if (this.isSafeOnJoin(character, trait, party)) candidates.push(trait);
      }
      if (candidates.length === 0) break;
      character.traits.push(this.random.pick(candidates));
    }
    return character;
  }

  instantiateTrait(definition, character, party) {
    const trait = { id: definition.id, state: {} };
    const generation = definition.generation ?? {};
    if (generation.parameters) {
      const parameter = this.random.pick(generation.parameters);
      const rule = generation.thresholdRule;
      trait.state.parameter = parameter;
      trait.state.threshold = character.base[parameter] + this.random.int(rule.min, rule.max);
    }
    if (generation.state?.remainingEncounters) {
      trait.state.remainingEncounters = rollDice(this.random, generation.state.remainingEncounters);
    }
    if (generation.targetLock) {
      lockGoldfishTarget(character, trait, party, this.masters, this.random);
    }
    return trait;
  }

  isSafeOnJoin(character, prospectiveTrait, party) {
    const definition = this.masters.traitsById[prospectiveTrait.id];
    if (definition.generation?.requires_other_member && party.length === 0) return false;
    const candidate = clone(character);
    candidate.traits.push(clone(prospectiveTrait));
    const testState = { party: [...clone(party), candidate] };
    TraitResolver.resolve(testState, this.masters, createTraitContext({ partyChanged: true }));
    return testState.party.some((member) => member.id === candidate.id);
  }
}
