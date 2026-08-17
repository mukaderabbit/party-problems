export function effectiveParameter(character, parameter, masters) {
  const multiplier = masters.jobsById[character.jobId]?.multipliers?.[parameter];
  if (typeof multiplier !== "number") throw new Error(`Unknown job/parameter: ${character.jobId}/${parameter}`);
  return Math.floor(character.base[parameter] * multiplier);
}

export function effectiveParameters(character, masters) {
  return Object.fromEntries(Object.keys(character.base).map((parameter) => [
    parameter,
    effectiveParameter(character, parameter, masters)
  ]));
}

export function maxHp(character, masters) {
  return effectiveParameter(character, "vitality", masters) * 10;
}
