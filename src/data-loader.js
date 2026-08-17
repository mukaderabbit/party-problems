import { indexMasters } from "./domain.js";

const FILES = ["species", "jobs", "traits", "enemies", "events", "stages", "bosses", "portraits", "encounter-images"];

export async function loadMasterData() {
  const entries = await Promise.all(FILES.map(async (name) => {
    const response = await fetch(`./GameData/${name}.json`);
    if (!response.ok) throw new Error(`${name}.json を読み込めませんでした (${response.status})`);
    return [name, await response.json()];
  }));
  return indexMasters(Object.fromEntries(entries));
}
