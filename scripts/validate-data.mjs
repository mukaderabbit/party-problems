import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PARAMETER_IDS } from "../src/constants.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const readJson = async (name) => JSON.parse(await readFile(`${root}/GameData/${name}.json`, "utf8"));
const names = ["species", "jobs", "traits", "enemies", "events", "stages", "bosses", "portraits", "encounter-images"];
const data = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readJson(name)])));
const errors = [];
const assert = (condition, message) => { if (!condition) errors.push(message); };
const unique = (items, label) => {
  const ids = items.map(({ id }) => id);
  assert(new Set(ids).size === ids.length, `${label}: duplicate id`);
};

for (const [name, items] of Object.entries(data)) unique(items, name);
const abilityTypes = new Set([
  "non_combat_hp_damage_reduction",
  "encounter_parameter_assist",
  "encounter_end_healing",
  "encounter_end_gold",
  "enemy_gold_efficiency",
  "target_roll_advantage"
]);
for (const job of data.jobs) {
  for (const parameter of PARAMETER_IDS) assert(typeof job.multipliers[parameter] === "number", `jobs/${job.id}: missing multiplier ${parameter}`);
  assert(PARAMETER_IDS.includes(job.primaryParameter), `jobs/${job.id}: unknown primaryParameter`);
  assert(abilityTypes.has(job.ability?.type), `jobs/${job.id}: unknown ability`);
  assert(typeof job.ability?.name === "string" && typeof job.ability?.description === "string", `jobs/${job.id}: ability text missing`);
  const ability = job.ability ?? {};
  if (ability.type === "non_combat_hp_damage_reduction") {
    assert(Number.isInteger(ability.divisor) && ability.divisor > 1, `jobs/${job.id}: invalid damage divisor`);
  }
  if (ability.type === "encounter_parameter_assist") {
    assert(PARAMETER_IDS.includes(ability.parameter), `jobs/${job.id}: unknown assist parameter`);
    assert(Number.isInteger(ability.divisor) && ability.divisor > 0, `jobs/${job.id}: invalid assist divisor`);
  }
  if (ability.type === "encounter_end_healing") {
    assert(PARAMETER_IDS.includes(ability.parameter), `jobs/${job.id}: unknown healing parameter`);
    assert(typeof ability.ratio === "number" && ability.ratio > 0, `jobs/${job.id}: invalid healing ratio`);
    assert(ability.target === "highest_hp_missing_injured", `jobs/${job.id}: unsupported healing target`);
    assert(ability.rounding === "floor", `jobs/${job.id}: unsupported healing rounding`);
  }
  if (ability.type === "encounter_end_gold") {
    assert(PARAMETER_IDS.includes(ability.parameter), `jobs/${job.id}: unknown income parameter`);
    assert(typeof ability.ratio === "number" && ability.ratio > 0, `jobs/${job.id}: invalid income ratio`);
    assert(ability.rounding === "floor", `jobs/${job.id}: unsupported income rounding`);
  }
  if (ability.type === "enemy_gold_efficiency") {
    assert(typeof ability.victoryBonusPerMember === "number" && ability.victoryBonusPerMember >= 0, `jobs/${job.id}: invalid victory bonus`);
    assert(typeof ability.fleeDivisorPerMember === "number" && ability.fleeDivisorPerMember >= 0, `jobs/${job.id}: invalid flee divisor`);
  }
  if (ability.type === "target_roll_advantage") {
    assert(Number.isInteger(ability.extraRollsPerMember) && ability.extraRollsPerMember >= 0, `jobs/${job.id}: invalid extra target rolls`);
  }
}
for (const type of abilityTypes) {
  assert(data.jobs.filter((job) => job.ability?.type === type).length === 1, `jobs: expected exactly one ${type} ability`);
}
const jobIds = new Set(data.jobs.map(({ id }) => id));
const speciesIds = new Set(data.species.map(({ id }) => id));
const traitIds = new Set(data.traits.map(({ id }) => id));
const bossIds = new Set(data.bosses.map(({ id }) => id));
const aggregations = new Set(["max", "sum", "min", "count_at_least", "each"]);
const rewardKeys = new Set(["gold", "base_parameter_all", "hp_all", "hp_all_percent_max", "stage_clear", "game_clear", "perCharacterRoll"]);
const targetSelectorTypes = new Set(["random", "highest_parameter", "lowest_parameter", "lowest_hp_ratio", "highest_hp_missing", "specific_job", "specific_trait", "counseling_removable_trait"]);
const effectTargetTypes = new Set(["all_party", "target_character", "non_target_party", "all_with_job", "all_with_species", "all_with_trait", "protector_character", "protected_character"]);

for (const trait of data.traits) {
  if (trait.counselingRemovable !== undefined) {
    assert(typeof trait.counselingRemovable === "boolean", `traits/${trait.id}: invalid counselingRemovable`);
  }
}
for (const traitId of ["training", "temporary_companion", "goldfish_vitality", "goldfish_strength", "goldfish_intelligence", "goldfish_dexterity", "goldfish_spirit", "goldfish_charisma"]) {
  assert(data.traits.find(({ id }) => id === traitId)?.counselingRemovable !== true, `traits/${traitId}: stateful trait must not be counseling removable`);
}

function validateTargetReference(target, label) {
  assert(target && effectTargetTypes.has(target.type), `${label}: unknown effect target`);
  if (target?.type === "all_with_job") assert(jobIds.has(target.jobId), `${label}: unknown target job`);
  if (target?.type === "all_with_species") assert(speciesIds.has(target.speciesId), `${label}: unknown target species`);
  if (target?.type === "all_with_trait") assert(traitIds.has(target.traitId), `${label}: unknown target trait`);
}

function validateTargetEffects(effects, label) {
  for (const [index, effect] of (effects ?? []).entries()) {
    const effectLabel = `${label}/targetEffects/${index}`;
    validateTargetReference(effect.target, effectLabel);
    for (const parameter of Object.keys(effect.baseParameters ?? {})) {
      assert(PARAMETER_IDS.includes(parameter), `${effectLabel}: unknown parameter ${parameter}`);
      assert(typeof effect.baseParameters[parameter] === "number", `${effectLabel}: invalid parameter amount`);
    }
    if (effect.hp !== undefined) assert(typeof effect.hp === "number", `${effectLabel}: invalid hp`);
    if (effect.primaryParameter !== undefined) assert(typeof effect.primaryParameter === "number", `${effectLabel}: invalid primaryParameter`);
    for (const [traitIndex, change] of (effect.traitChanges ?? []).entries()) {
      const traitLabel = `${effectLabel}/traitChanges/${traitIndex}`;
      assert(["add", "remove"].includes(change.type), `${traitLabel}: unsupported type`);
      assert(Boolean(change.traitId) !== Boolean(change.traitIdField), `${traitLabel}: exactly one trait source is required`);
      if (change.traitId) assert(traitIds.has(change.traitId), `${traitLabel}: unknown trait ${change.traitId}`);
      if (change.traitIdField) assert(["targetTraitId", "removeTraitId"].includes(change.traitIdField), `${traitLabel}: unsupported card field`);
    }
    assert(effect.hp !== undefined || effect.primaryParameter !== undefined || Object.keys(effect.baseParameters ?? {}).length > 0 || (effect.traitChanges ?? []).length > 0, `${effectLabel}: empty effect`);
  }
}

function validateParameterContainer(container, label) {
  for (const [parameter, amount] of Object.entries(container?.base_parameter_all ?? {})) {
    assert(PARAMETER_IDS.includes(parameter), `${label}: unknown parameter ${parameter}`);
    assert(typeof amount === "number" && amount !== 0, `${label}: invalid parameter amount`);
  }
  if (!container?.perCharacterRoll) return;
  assert(Object.keys(container.base_parameter_all ?? {}).length > 0, `${label}: perCharacterRoll requires base_parameter_all`);
  const chance = container.perCharacterRoll.chance;
  assert(typeof chance === "number" && chance > 0 && chance <= 1, `${label}: invalid per-character chance`);
}

function validateSparseSignConsistency(containers, label) {
  if (!containers.some((container) => container?.perCharacterRoll)) return;
  for (const parameter of PARAMETER_IDS) {
    const signs = new Set(containers
      .map((container) => Math.sign(container?.base_parameter_all?.[parameter] ?? 0))
      .filter((sign) => sign !== 0));
    assert(signs.size <= 1, `${label}: per-character ${parameter} mixes positive and negative deltas`);
  }
}

const stageNumbers = data.stages.map(({ stageNumber }) => stageNumber);
assert(new Set(stageNumbers).size === stageNumbers.length, "stages: duplicate stageNumber");
for (const stage of data.stages) {
  assert(bossIds.has(stage.bossId), `stages/${stage.id}: unknown boss ${stage.bossId}`);
  assert(Number.isInteger(stage.stageNumber) && stage.stageNumber >= 1, `stages/${stage.id}: invalid stageNumber`);
  assert(stage.partyLimit > 0 && stage.initialCandidateCount > 0 && stage.encounterCount > 0, `stages/${stage.id}: invalid counts`);
}
for (let stageNumber = 1; stageNumber <= data.stages.length; stageNumber += 1) {
  assert(stageNumbers.includes(stageNumber), `stages: missing stageNumber ${stageNumber}`);
}
const portraitCombinations = new Map();
for (const portrait of data.portraits) {
  assert(speciesIds.has(portrait.speciesId), `portraits/${portrait.id}: unknown species`);
  assert(["male", "female"].includes(portrait.gender), `portraits/${portrait.id}: unknown gender`);
  assert(jobIds.has(portrait.jobId), `portraits/${portrait.id}: unknown job`);
  assert(portrait.provisional === true, `portraits/${portrait.id}: provisional flag missing`);
  const combination = `${portrait.speciesId}/${portrait.gender}/${portrait.jobId}`;
  portraitCombinations.set(combination, (portraitCombinations.get(combination) ?? 0) + 1);
  try {
    const info = await stat(`${root}/${portrait.path}`);
    assert(info.isFile() && info.size > 0, `portraits/${portrait.id}: empty asset`);
  } catch {
    errors.push(`portraits/${portrait.id}: missing asset ${portrait.path}`);
  }
}
for (const species of data.species) {
  for (const gender of ["male", "female"]) {
    for (const job of data.jobs) {
      const combination = `${species.id}/${gender}/${job.id}`;
      assert(portraitCombinations.get(combination) === 3, `portraits: expected 3 variants for ${combination}`);
    }
  }
}
const encounterIds = new Set([...data.enemies, ...data.events, ...data.bosses].map(({ id }) => id));
const chainIds = new Set();
const referencedFollowUps = new Set();
const mappedEncounterIds = new Map();
for (const image of data["encounter-images"]) {
  assert(["enemy", "event"].includes(image.sourceType), `encounter-images/${image.id}: invalid sourceType`);
  assert(image.provisional === true, `encounter-images/${image.id}: provisional flag missing`);
  assert(image.sourceRect.y + image.sourceRect.height <= 741, `encounter-images/${image.id}: crop includes ignored layout area`);
  for (const encounterId of image.encounterIds) {
    assert(encounterIds.has(encounterId), `encounter-images/${image.id}: unknown encounter ${encounterId}`);
    mappedEncounterIds.set(encounterId, (mappedEncounterIds.get(encounterId) ?? 0) + 1);
  }
  try {
    const info = await stat(`${root}/${image.path}`);
    assert(info.isFile() && info.size > 0, `encounter-images/${image.id}: empty asset`);
  } catch {
    errors.push(`encounter-images/${image.id}: missing asset ${image.path}`);
  }
}
assert(data["encounter-images"].filter(({ sourceType }) => sourceType === "enemy").length === 15, "encounter-images: expected 15 enemy crops");
assert(data["encounter-images"].filter(({ sourceType }) => sourceType === "event").length === 30, "encounter-images: expected 30 event crops");
for (const encounterId of encounterIds) {
  assert((mappedEncounterIds.get(encounterId) ?? 0) <= 1, `encounter-images: duplicate image mapping for ${encounterId}`);
}
for (const encounter of [...data.enemies, ...data.events, ...data.bosses]) {
  assert(PARAMETER_IDS.includes(encounter.evaluation.parameter), `${encounter.id}: unknown parameter`);
  assert(aggregations.has(encounter.evaluation.aggregation), `${encounter.id}: unknown aggregation`);
  assert(Number.isInteger(encounter.evaluation.target) && encounter.evaluation.target > 0, `${encounter.id}: invalid base target`);
  assert(encounter.accept && encounter.reject, `${encounter.id}: missing choice`);
  if (encounter.targetSelector) {
    assert(targetSelectorTypes.has(encounter.targetSelector.type), `${encounter.id}: unknown targetSelector`);
    if (["highest_parameter", "lowest_parameter"].includes(encounter.targetSelector.type) && encounter.targetSelector.parameter !== undefined) {
      assert(PARAMETER_IDS.includes(encounter.targetSelector.parameter), `${encounter.id}: unknown selector parameter`);
    }
    if (encounter.targetSelector.type === "specific_job") assert(jobIds.has(encounter.targetSelector.jobId), `${encounter.id}: unknown selector job`);
    if (encounter.targetSelector.type === "specific_trait") assert(traitIds.has(encounter.targetSelector.traitId), `${encounter.id}: unknown selector trait`);
  }
  if (encounter.traitSelector) assert(encounter.traitSelector.type === "counseling_removable", `${encounter.id}: unknown traitSelector`);
  if (encounter.relationshipSelector) assert(encounter.relationshipSelector.type === "hatred_protection_pair", `${encounter.id}: unknown relationshipSelector`);
  if (encounter.requiredJobId !== undefined) {
    assert(jobIds.has(encounter.requiredJobId), `${encounter.id}: unknown requiredJobId`);
  }
  if (encounter.titleTemplate || encounter.descriptionTemplate) assert(encounter.targetSelector || encounter.relationshipSelector, `${encounter.id}: template requires selector`);
  if (encounter.chain) {
    assert(typeof encounter.chain.id === "string", `${encounter.id}: chain id missing`);
    assert(!chainIds.has(encounter.chain.id), `${encounter.id}: duplicate chain id ${encounter.chain.id}`);
    chainIds.add(encounter.chain.id);
    const followUp = data.events.find(({ id }) => id === encounter.chain.followUpEncounterId);
    assert(Boolean(followUp), `${encounter.id}: unknown chain follow-up`);
    assert(followUp?.scheduledOnly === true, `${encounter.id}: chain follow-up must be scheduledOnly`);
    assert((encounter.minStage ?? 1) >= 4, `${encounter.id}: chain start must unlock at Stage 4 or later`);
    referencedFollowUps.add(encounter.chain.followUpEncounterId);
    assert(encounter.chain.delayRoll?.diceCount === 2 && encounter.chain.delayRoll?.diceSides === 6, `${encounter.id}: chain delay must be 2D6`);
  }
  for (const key of Object.keys(encounter.accept.reward ?? {})) assert(rewardKeys.has(key), `${encounter.id}: unknown reward ${key}`);
  validateParameterContainer(encounter.accept.reward, `${encounter.id}/accept/reward`);
  validateParameterContainer(encounter.accept.baseCost, `${encounter.id}/accept/baseCost`);
  validateParameterContainer(encounter.reject.effects, `${encounter.id}/reject/effects`);
  validateTargetEffects(encounter.accept.targetEffects, `${encounter.id}/accept`);
  validateTargetEffects(encounter.reject.targetEffects, `${encounter.id}/reject`);
  if (encounter.evaluation.aggregation === "count_at_least") assert(typeof encounter.evaluation.threshold === "number", `${encounter.id}: missing threshold`);
  for (const bonus of encounter.bonusRewards ?? []) {
    for (const key of Object.keys(bonus.reward ?? {})) assert(rewardKeys.has(key), `${encounter.id}: unknown bonus reward ${key}`);
    validateParameterContainer(bonus.reward, `${encounter.id}/bonus/reward`);
    if (bonus.condition.type === "job_present") assert(jobIds.has(bonus.condition.jobId), `${encounter.id}: unknown bonus job`);
    if (bonus.condition.type === "species_present") assert(speciesIds.has(bonus.condition.speciesId), `${encounter.id}: unknown bonus species`);
    if (bonus.condition.type === "trait_present") assert(traitIds.has(bonus.condition.traitId), `${encounter.id}: unknown bonus trait`);
    validateTargetEffects(bonus.targetEffects, `${encounter.id}/bonus`);
  }
  validateSparseSignConsistency([
    encounter.accept.reward,
    encounter.accept.baseCost,
    ...(encounter.bonusRewards ?? []).map(({ reward }) => reward)
  ], `${encounter.id}/accept`);
  validateSparseSignConsistency([encounter.reject.effects], `${encounter.id}/reject`);
  const variantIds = new Set();
  for (const variant of encounter.stateVariants ?? []) {
    const variantLabel = `${encounter.id}/variant/${variant.id}`;
    assert(typeof variant.id === "string" && variant.id.length > 0, `${encounter.id}: variant id missing`);
    assert(!variantIds.has(variant.id), `${encounter.id}: duplicate variant ${variant.id}`);
    variantIds.add(variant.id);
    assert(variant.condition?.type === "party_full_hp", `${variantLabel}: unsupported condition`);
    const overrides = variant.overrides ?? {};
    for (const key of Object.keys(overrides.accept?.reward ?? {})) assert(rewardKeys.has(key), `${variantLabel}: unknown reward ${key}`);
    validateParameterContainer(overrides.accept?.reward, `${variantLabel}/accept/reward`);
    validateParameterContainer(overrides.accept?.baseCost, `${variantLabel}/accept/baseCost`);
    validateParameterContainer(overrides.reject?.effects, `${variantLabel}/reject/effects`);
    validateTargetEffects(overrides.accept?.targetEffects, `${variantLabel}/accept`);
    validateTargetEffects(overrides.reject?.targetEffects, `${variantLabel}/reject`);
    for (const bonus of overrides.bonusRewards ?? []) {
      for (const key of Object.keys(bonus.reward ?? {})) assert(rewardKeys.has(key), `${variantLabel}: unknown bonus reward ${key}`);
      validateParameterContainer(bonus.reward, `${variantLabel}/bonus/reward`);
      if (bonus.condition.type === "job_present") assert(jobIds.has(bonus.condition.jobId), `${variantLabel}: unknown bonus job`);
      if (bonus.condition.type === "species_present") assert(speciesIds.has(bonus.condition.speciesId), `${variantLabel}: unknown bonus species`);
      if (bonus.condition.type === "trait_present") assert(traitIds.has(bonus.condition.traitId), `${variantLabel}: unknown bonus trait`);
      validateTargetEffects(bonus.targetEffects, `${variantLabel}/bonus`);
    }
    const resolvedAccept = { ...encounter.accept, ...(overrides.accept ?? {}) };
    const resolvedReject = { ...encounter.reject, ...(overrides.reject ?? {}) };
    const resolvedBonuses = overrides.bonusRewards ?? encounter.bonusRewards ?? [];
    validateSparseSignConsistency([
      resolvedAccept.reward,
      resolvedAccept.baseCost,
      ...resolvedBonuses.map(({ reward }) => reward)
    ], `${variantLabel}/accept`);
    validateSparseSignConsistency([resolvedReject.effects], `${variantLabel}/reject`);
  }
}
for (const followUp of data.events.filter(({ scheduledOnly }) => scheduledOnly)) {
  assert(referencedFollowUps.has(followUp.id), `${followUp.id}: scheduledOnly event is not referenced by a chain`);
}
for (const encounter of [...data.enemies, ...data.events]) {
  if (encounter.minStage !== undefined) {
    assert(Number.isInteger(encounter.minStage) && encounter.minStage >= 1, `${encounter.id}: invalid minStage`);
  }
  if (encounter.maxStage !== undefined) {
    assert(Number.isInteger(encounter.maxStage) && encounter.maxStage >= (encounter.minStage ?? 1), `${encounter.id}: invalid maxStage`);
  }
}
for (const enemy of [...data.enemies, ...data.events.filter(({ kind }) => kind === "enemy")]) {
  assert(Number.isInteger(enemy.retreatHpDamage) && enemy.retreatHpDamage >= 0, `${enemy.id}: invalid retreatHpDamage`);
}
for (const boss of data.bosses) {
  assert(boss.reject?.label === "撤退", `${boss.id}: boss reject label must be 撤退`);
  assert(boss.retreat?.damageType === "max_hp_ratio_plus_flat", `${boss.id}: unsupported retreat damageType`);
  assert(typeof boss.retreat?.value === "number" && boss.retreat.value >= 0, `${boss.id}: invalid retreat ratio`);
  assert(Number.isInteger(boss.retreat?.flat) && boss.retreat.flat >= 0, `${boss.id}: invalid retreat flat damage`);
  assert(boss.retreat?.rounding === "floor", `${boss.id}: unsupported retreat rounding`);
  assert(typeof boss.retreat?.goldRetainedRatio === "number" && boss.retreat.goldRetainedRatio >= 0 && boss.retreat.goldRetainedRatio <= 1, `${boss.id}: invalid retreat gold ratio`);
  assert(boss.retreat?.goldRounding === "floor", `${boss.id}: unsupported retreat gold rounding`);
  assert(boss.shortfallDamage?.type === "missing_target_flat", `${boss.id}: unsupported shortfall damage type`);
  assert(boss.shortfallDamage?.target === "all_party", `${boss.id}: unsupported shortfall damage target`);
  assert(typeof boss.shortfallDamage?.perPoint === "number" && boss.shortfallDamage.perPoint > 0, `${boss.id}: invalid shortfall damage perPoint`);
  assert(boss.shortfallDamage?.rounding === "floor", `${boss.id}: unsupported shortfall damage rounding`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Validated ${names.length} master files: ${data.jobs.length} jobs, ${data.traits.length} traits, ${data.enemies.length + data.events.length + data.bosses.length} encounters, ${data.portraits.length} portraits, ${data["encounter-images"].length} encounter images.`);
}
