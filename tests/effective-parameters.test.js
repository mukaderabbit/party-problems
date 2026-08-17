import test from "node:test";
import assert from "node:assert/strict";
import { effectiveParameters, maxHp } from "../src/effective-parameter-calculator.js";
import { character, masters } from "./helpers.js";

test("職業倍率をfloorで基礎6パラメータへ適用する", () => {
  const warrior = character({ jobId: "warrior" });
  assert.deepEqual(effectiveParameters(warrior, masters), {
    vitality: 14,
    strength: 15,
    intelligence: 6,
    dexterity: 9,
    spirit: 10,
    charisma: 8
  });
});

test("最大HPは実効体力×10", () => {
  const warrior = character({ jobId: "warrior", base: { vitality: 11 } });
  assert.equal(maxHp(warrior, masters), 150);
});
