export function hashSeed(input) {
  let hash = 2166136261;
  for (const char of String(input)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createRandom(seed, restoredState = undefined) {
  if (restoredState !== undefined && (!Number.isInteger(restoredState) || restoredState < 0 || restoredState > 0xffffffff)) {
    throw new Error(`Invalid random state: ${restoredState}`);
  }
  let value = restoredState === undefined ? hashSeed(seed) : restoredState | 0;
  const next = () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let result = Math.imul(value ^ (value >>> 15), 1 | value);
    result = (result + Math.imul(result ^ (result >>> 7), 61 | result)) ^ result;
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (minimum, maximum) => Math.floor(next() * (maximum - minimum + 1)) + minimum;
  next.pick = (items) => items[Math.floor(next() * items.length)];
  next.weighted = (items, getWeight = (item) => item.weight) => {
    const total = items.reduce((sum, item) => sum + getWeight(item), 0);
    let cursor = next() * total;
    for (const item of items) {
      cursor -= getWeight(item);
      if (cursor < 0) return item;
    }
    return items.at(-1);
  };
  next.getState = () => value >>> 0;
  return next;
}

export function rollDice(random, { diceCount, diceSides, flatBonus }) {
  let total = flatBonus;
  for (let index = 0; index < diceCount; index += 1) total += random.int(1, diceSides);
  return total;
}
