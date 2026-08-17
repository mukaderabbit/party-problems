import test from "node:test";
import assert from "node:assert/strict";
import {
  CARD_CATEGORY_STYLES,
  cardCategoryPresentation,
  eventSubtypeForCard
} from "../src/card-category-style.js";

function card(kind, definition = {}, overrides = {}) {
  return { kind, definition, ...overrides };
}

test("4大カテゴリは指定色・枠構造・文字ラベルを共通定義から得る", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(CARD_CATEGORY_STYLES).map(([id, style]) => [id, {
      label: style.categoryLabel,
      color: style.borderColor,
      width: style.borderWidth,
      borderStyle: style.borderStyle,
      radius: style.borderRadius
    }])),
    {
      character: { label: "CHARACTER", color: "#4C7DFF", width: "2px", borderStyle: "solid", radius: "22px" },
      enemy: { label: "ENEMY", color: "#8B5CF6", width: "2px", borderStyle: "solid", radius: "4px 16px 4px 16px" },
      event: { label: "EVENT", color: "#19A7CE", width: "2px", borderStyle: "solid", radius: "12px" },
      boss: { label: "BOSS", color: "#D6DAE1", width: "5px", borderStyle: "double", radius: "8px" }
    }
  );
  assert.equal(cardCategoryPresentation(card("recruit")).categoryId, "character");
  assert.equal(cardCategoryPresentation(card("enemy")).categoryId, "enemy");
  assert.equal(cardCategoryPresentation(card("event")).categoryId, "event");
  assert.equal(cardCategoryPresentation(card("boss")).categoryId, "boss");
});

test("赤・黄・緑をカテゴリ色に使わず全カテゴリにアイコンとFrameSprite枠を持つ", () => {
  const forbidden = new Set(["#FF6D75", "#F6C85F", "#55D890", "#FF0000", "#FFFF00", "#00FF00"]);
  for (const style of Object.values(CARD_CATEGORY_STYLES)) {
    assert.equal(forbidden.has(style.borderColor.toUpperCase()), false);
    assert.ok(style.categoryIcon);
    assert.ok(Object.hasOwn(style, "frameSprite"));
  }
});

test("通常・職業・個人・チェーン・後続・Trait Eventをデータ属性から分類する", () => {
  const cases = [
    [card("event"), null, "EVENT"],
    [card("event", { requiredJobId: "warrior" }), "job", "EVENT / JOB"],
    [card("event", { targetSelector: { type: "random" } }), "personal", "EVENT / PERSONAL"],
    [card("event", { chain: { followUpEncounterId: "later" } }), "chain", "EVENT / CHAIN"],
    [card("event", {}, { source: "scheduled" }), "follow_up", "EVENT / FOLLOW-UP"],
    [card("event", { accept: { targetEffects: [{ traitChanges: [{ type: "add", traitId: "cowardly" }] }] } }), "trait", "EVENT / TRAIT"]
  ];
  for (const [targetCard, subtype, label] of cases) {
    assert.equal(eventSubtypeForCard(targetCard), subtype);
    const presentation = cardCategoryPresentation(targetCard);
    assert.equal(presentation.eventSubtypeId, subtype);
    assert.equal(presentation.categoryText, label);
    assert.equal(presentation.borderColor, "#19A7CE", "EVENTサブタイプで色相を増やさない");
  }
});

test("Trait兼チェーンはTRAIT表示と接続枠を併用し、スケジュールEnemyはENEMY分類を維持する", () => {
  const traitChain = card("event", {
    chain: { followUpEncounterId: "revenge" },
    accept: { targetEffects: [{ traitChanges: [{ type: "add", traitId: "battle_junkie" }] }] }
  });
  const traitPresentation = cardCategoryPresentation(traitChain);
  assert.equal(traitPresentation.categoryText, "EVENT / TRAIT");
  assert.equal(traitPresentation.chainRole, "start");
  assert.ok(traitPresentation.classNames.includes("card-chain-linked"));

  const scheduledEnemy = card("enemy", {}, { source: "scheduled" });
  const enemyPresentation = cardCategoryPresentation(scheduledEnemy);
  assert.equal(enemyPresentation.categoryText, "ENEMY");
  assert.equal(enemyPresentation.borderColor, "#8B5CF6");
  assert.equal(enemyPresentation.chainRole, "follow-up");
});
