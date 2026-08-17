export const PARAMETERS = [
  { id: "vitality", name: "体力", icon: "♥" },
  { id: "strength", name: "筋力", icon: "◆" },
  { id: "intelligence", name: "知力", icon: "✦" },
  { id: "dexterity", name: "器用", icon: "➤" },
  { id: "spirit", name: "精神", icon: "●" },
  { id: "charisma", name: "魅力", icon: "★" }
];

export const PARAMETER_IDS = PARAMETERS.map(({ id }) => id);
export const PARAMETER_BY_ID = Object.fromEntries(PARAMETERS.map((value) => [value.id, value]));
export const INITIAL_GOLD = 500;
export const HIRE_COST = 100;

// TODO(spec): encounter-rules.md names clamp bounds but does not provide values.
// These conservative readability bounds are isolated here pending a design decision.
export const COST_MULTIPLIER_MIN = 0.5;
export const COST_MULTIPLIER_MAX = 3;

export const GENDERS = {
  male: "男性",
  female: "女性"
};
