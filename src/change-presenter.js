import { PARAMETER_BY_ID } from "./constants.js";

const groupKey = (change) => {
  if (change.type === "parameter") return `parameter:${change.parameter}:${change.amount}`;
  if (change.type === "hp") return `hp:${change.amount}`;
  return null;
};

const signed = (amount) => `${amount > 0 ? "+" : ""}${amount}`;

function statusText(change, subject) {
  if (change.type === "parameter") {
    return `${subject} ${PARAMETER_BY_ID[change.parameter]?.name ?? change.parameter} ${signed(change.amount)}`;
  }
  return `${subject} HP ${signed(change.amount)}`;
}

export function summarizePartyWideChanges(changes, party) {
  if (party.length < 2) return changes;
  const partyIds = new Set(party.map(({ id }) => id));
  const groups = new Map();

  for (const change of changes) {
    const key = groupKey(change);
    if (!key || !change.characterId) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(change);
  }

  const partyWideKeys = new Set([...groups.entries()]
    .filter(([, group]) => {
      const changedIds = new Set(group.map(({ characterId }) => characterId));
      return group.length === partyIds.size
        && changedIds.size === partyIds.size
        && [...partyIds].every((characterId) => changedIds.has(characterId));
    })
    .map(([key]) => key));

  const emitted = new Set();
  const summarized = [];
  for (const change of changes) {
    const key = groupKey(change);
    if (!partyWideKeys.has(key)) {
      summarized.push(change);
      continue;
    }
    if (emitted.has(key)) continue;
    emitted.add(key);
    summarized.push({
      ...change,
      characterId: null,
      characterName: "全員",
      text: statusText(change, "全員")
    });
  }
  return summarizeEffectGroups(summarized);
}

function summarizeEffectGroups(changes) {
  const groups = new Map();
  for (const change of changes) {
    const status = groupKey(change);
    if (!status || !change.effectGroupId) continue;
    const key = `${change.effectGroupId}:${status}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(change);
  }

  const groupable = new Set([...groups.entries()]
    .filter(([, group]) => {
      const expected = new Set(group[0].effectGroupMemberIds ?? []);
      const actual = new Set(group.map(({ characterId }) => characterId));
      return expected.size >= 2
        && group.length === expected.size
        && actual.size === expected.size
        && [...expected].every((id) => actual.has(id));
    })
    .map(([key]) => key));

  const emitted = new Set();
  return changes.flatMap((change) => {
    const status = groupKey(change);
    const key = change.effectGroupId && status ? `${change.effectGroupId}:${status}` : null;
    if (!groupable.has(key)) return [change];
    if (emitted.has(key)) return [];
    emitted.add(key);
    const subject = `${change.effectGroupLabel}全員`;
    return [{
      ...change,
      characterId: null,
      characterName: subject,
      text: statusText(change, subject)
    }];
  });
}

export function presentChanges(changes, party, card = null) {
  const summarized = summarizePartyWideChanges(changes, party);
  if (!card?.targetCharacterId) return summarized;

  const sections = [
    {
      id: "target",
      label: `TARGET｜${card.targetCharacterName}`,
      changes: summarized.filter((change) =>
        change.displaySection === "target" || change.characterId === card.targetCharacterId)
    },
    {
      id: "others",
      label: "OTHERS｜対象外メンバー",
      changes: summarized.filter((change) =>
        change.displaySection === "others"
        || (change.characterId && change.characterId !== card.targetCharacterId))
    },
    {
      id: "party",
      label: "PARTY｜共通効果・資源",
      changes: summarized.filter((change) =>
        !change.characterId && !["target", "others"].includes(change.displaySection))
    }
  ];

  return sections.flatMap((section) => section.changes.length
    ? [{ type: "section", section: section.id, text: section.label }, ...section.changes]
    : []);
}

export function presentSwipePreviewChanges(changes, party, card = null) {
  return presentChanges(
    changes.filter((change) => change.type !== "ability"),
    party,
    card
  );
}

export function requirementDisplayClass(currentValue, requiredTarget, decision = null, changes = []) {
  if (decision === "yes" && changes.some((change) => change.type === "death")) {
    return "requirement-lethal";
  }
  return currentValue >= requiredTarget ? "requirement-met" : "requirement-unmet";
}
