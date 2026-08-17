export const CARD_CATEGORY_STYLES = Object.freeze({
  character: Object.freeze({
    categoryLabel: "CHARACTER",
    categoryIcon: "○",
    borderColor: "#4C7DFF",
    borderWidth: "2px",
    borderStyle: "solid",
    borderRadius: "22px",
    frameSprite: null
  }),
  enemy: Object.freeze({
    categoryLabel: "ENEMY",
    categoryIcon: "▲",
    borderColor: "#8B5CF6",
    borderWidth: "2px",
    borderStyle: "solid",
    borderRadius: "4px 16px 4px 16px",
    frameSprite: null
  }),
  event: Object.freeze({
    categoryLabel: "EVENT",
    categoryIcon: "◇",
    borderColor: "#19A7CE",
    borderWidth: "2px",
    borderStyle: "solid",
    borderRadius: "12px",
    frameSprite: null
  }),
  boss: Object.freeze({
    categoryLabel: "BOSS",
    categoryIcon: "▣",
    borderColor: "#D6DAE1",
    borderWidth: "5px",
    borderStyle: "double",
    borderRadius: "8px",
    frameSprite: null
  })
});

export const EVENT_SUBTYPE_STYLES = Object.freeze({
  job: Object.freeze({ label: "JOB", icon: "▤" }),
  personal: Object.freeze({ label: "PERSONAL", icon: "◎" }),
  chain: Object.freeze({ label: "CHAIN", icon: "∞" }),
  follow_up: Object.freeze({ label: "FOLLOW-UP", icon: "↪" }),
  trait: Object.freeze({ label: "TRAIT", icon: "◆" })
});

function targetEffects(definition) {
  return [
    ...(definition.accept?.targetEffects ?? []),
    ...(definition.reject?.targetEffects ?? []),
    ...(definition.bonusRewards ?? []).flatMap(({ targetEffects: effects }) => effects ?? [])
  ];
}

function changesTraits(definition) {
  return Boolean(definition.traitSelector || definition.relationshipSelector)
    || targetEffects(definition).some(({ traitChanges }) => (traitChanges?.length ?? 0) > 0);
}

export function eventSubtypeForCard(card) {
  const definition = card.definition;
  if (!definition || card.kind !== "event") return null;
  if (card.source === "scheduled") return "follow_up";
  if (changesTraits(definition)) return "trait";
  if (definition.chain) return "chain";
  if (definition.requiredJobId) return "job";
  if (definition.targetSelector || definition.relationshipSelector) return "personal";
  return null;
}

function categoryIdForCard(card) {
  if (card.kind === "recruit") return "character";
  if (card.kind === "boss") return "boss";
  if (card.kind === "enemy") return "enemy";
  return "event";
}

function sourceLabelForCard(card) {
  if (card.kind === "recruit") {
    if (card.source === "initial") return "ADVENTURER FILE";
    if (card.source === "scheduled") return "CHAIN FOLLOW-UP";
    return "NEW COMPANION";
  }
  if (card.kind === "boss") return "FINAL";
  return "";
}

export function cardCategoryPresentation(card) {
  const categoryId = categoryIdForCard(card);
  const style = CARD_CATEGORY_STYLES[categoryId];
  const eventSubtypeId = eventSubtypeForCard(card);
  const subtype = eventSubtypeId ? EVENT_SUBTYPE_STYLES[eventSubtypeId] : null;
  const chainRole = card.source === "scheduled" ? "follow-up" : card.definition?.chain ? "start" : null;
  return {
    ...style,
    categoryId,
    eventSubtypeId,
    categoryText: subtype ? `${style.categoryLabel} / ${subtype.label}` : style.categoryLabel,
    displayIcon: subtype?.icon ?? style.categoryIcon,
    sourceLabel: sourceLabelForCard(card),
    chainRole,
    classNames: [
      `card-category-${categoryId}`,
      eventSubtypeId ? `event-subtype-${eventSubtypeId.replaceAll("_", "-")}` : "",
      chainRole ? "card-chain-linked" : "",
      chainRole ? `card-chain-${chainRole}` : ""
    ].filter(Boolean)
  };
}
