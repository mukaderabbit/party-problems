import test from "node:test";
import assert from "node:assert/strict";
import { CharacterGenerator } from "../src/character-generator.js";
import { createRunState } from "../src/domain.js";
import { PreviewResolver } from "../src/preview-resolver.js";
import { createRandom } from "../src/random.js";
import { RunProgression } from "../src/run-progression.js";
import {
  AUTOSAVE_KEY,
  AUTOSAVE_VERSION,
  clearAutosave,
  loadAutosave,
  saveAutosave
} from "../src/save-game.js";
import { masters } from "./helpers.js";

class MemoryStorage {
  constructor() { this.values = new Map(); }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

function runtimeSnapshot(seed, state, card, random, generator, progression) {
  return {
    seed,
    state,
    card,
    randomState: random.getState(),
    generatorState: generator.getState(),
    progressionState: progression.getState()
  };
}

test("乱数内部状態を復元すると次の抽選列が完全一致する", () => {
  const original = createRandom("autosave-random");
  original();
  original.int(1, 3);
  original.pick(["a", "b", "c"]);
  const savedState = original.getState();
  const expected = [original(), original(), original.int(1, 100)];
  const restored = createRandom("autosave-random", savedState);
  assert.deepEqual([restored(), restored(), restored.int(1, 100)], expected);
});

test("RunState・提示中カード・生成器状態を保存し次カードまで同じ進行を復元する", () => {
  const storage = new MemoryStorage();
  const seed = "autosave-flow";
  const stage = masters.stagesById.stage_1;
  const random = createRandom(seed);
  const generator = new CharacterGenerator(masters, random);
  const progression = new RunProgression(masters, random, generator);
  const state = createRunState(stage, seed);
  const card = progression.nextCard(state);
  assert.equal(saveAutosave(storage, runtimeSnapshot(seed, state, card, random, generator, progression)), true);

  const loaded = loadAutosave(storage, masters);
  assert.equal(loaded.version, AUTOSAVE_VERSION);
  assert.deepEqual(loaded.card, card);
  const continuedState = PreviewResolver.commit(state, card, "no", masters).state;
  const continuedCard = progression.nextCard(continuedState);

  const restoredRandom = createRandom(seed, loaded.randomState);
  const restoredGenerator = new CharacterGenerator(masters, restoredRandom);
  restoredGenerator.restoreState(loaded.generatorState);
  const restoredProgression = new RunProgression(masters, restoredRandom, restoredGenerator);
  restoredProgression.restoreState(loaded.progressionState);
  const restoredState = PreviewResolver.commit(loaded.state, loaded.card, "no", masters).state;
  const restoredCard = restoredProgression.nextCard(restoredState);

  assert.deepEqual(restoredState, continuedState);
  assert.deepEqual(restoredCard, continuedCard);
});

test("異なるseed指定では既存セーブを使わず、破損セーブは安全に破棄する", () => {
  const storage = new MemoryStorage();
  const seed = "saved-seed";
  const stage = masters.stagesById.stage_1;
  const random = createRandom(seed);
  const generator = new CharacterGenerator(masters, random);
  const progression = new RunProgression(masters, random, generator);
  const state = createRunState(stage, seed);
  const card = progression.nextCard(state);
  saveAutosave(storage, runtimeSnapshot(seed, state, card, random, generator, progression));

  assert.equal(loadAutosave(storage, masters, "different-seed"), null);
  assert.ok(loadAutosave(storage, masters, seed));
  storage.setItem(AUTOSAVE_KEY, "{broken-json");
  const previousWarn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(loadAutosave(storage, masters), null);
  } finally {
    console.warn = previousWarn;
  }
  assert.equal(storage.getItem(AUTOSAVE_KEY), null);
  assert.equal(clearAutosave(storage), true);
});
