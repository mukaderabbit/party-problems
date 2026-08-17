import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { masters } from "./helpers.js";

const root = fileURLToPath(new URL("..", import.meta.url));

test("敵15枚・イベント30枚を下部レイアウトを含めず個別画像へ分割する", () => {
  assert.equal(masters.encounterImages.length, 45);
  assert.equal(masters.encounterImages.filter(({ sourceType }) => sourceType === "enemy").length, 15);
  assert.equal(masters.encounterImages.filter(({ sourceType }) => sourceType === "event").length, 30);

  for (const image of masters.encounterImages) {
    const bytes = readFileSync(`${root}/${image.path}`);
    assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG");
    assert.equal(bytes.readUInt32BE(16), image.sourceRect.width);
    assert.equal(bytes.readUInt32BE(20), image.sourceRect.height);
    assert.ok(image.sourceRect.y + image.sourceRect.height <= 741);
  }
});

test("既存50Encounterの対応画像を重複なく維持し、新規定義では画像を任意にする", () => {
  const encounterIds = new Set([...masters.enemies, ...masters.events, ...masters.bosses].map(({ id }) => id));
  const mappedIds = masters.encounterImages.flatMap(({ encounterIds: ids }) => ids);
  assert.equal(new Set(mappedIds).size, 50);
  assert.equal(mappedIds.length, 50);
  for (const encounterId of mappedIds) {
    assert.ok(encounterIds.has(encounterId));
    assert.ok(masters.encounterImagesByEncounterId[encounterId]);
  }
});
