import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { masters } from "./helpers.js";

const root = fileURLToPath(new URL("..", import.meta.url));

test("144枚の仮立ち絵が属性別に3パターン揃い、manifest寸法と一致する", () => {
  assert.equal(masters.portraits.length, 144);
  const combinations = new Map();
  for (const portrait of masters.portraits) {
    const bytes = readFileSync(`${root}/${portrait.path}`);
    assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG");
    assert.equal(bytes.readUInt32BE(16), portrait.sourceRect.width);
    assert.equal(bytes.readUInt32BE(20), portrait.sourceRect.height);
    assert.ok(portrait.sourceRect.width >= 76);
    assert.ok(portrait.sourceRect.height >= 108);
    const key = `${portrait.speciesId}/${portrait.gender}/${portrait.jobId}`;
    combinations.set(key, (combinations.get(key) ?? 0) + 1);
  }
  assert.equal(combinations.size, 48);
  assert.ok([...combinations.values()].every((count) => count === 3));
});
