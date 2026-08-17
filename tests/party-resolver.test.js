import test from "node:test";
import assert from "node:assert/strict";
import { PartyResolver } from "../src/party-resolver.js";
import { character, masters, runState } from "./helpers.js";

test("任意脱退は日和見・金魚の糞の連鎖を安定までプレビューする", () => {
  const target = character({ id: "target", name: "対象" });
  const fair = character({ id: "fair", name: "日和見", traits: ["fair_weather"] });
  const follower = character({
    id: "follower",
    name: "追従者",
    traits: [{
      id: "goldfish_vitality",
      state: { followTargetCharacterId: fair.id, followTargetCharacterName: fair.name }
    }]
  });
  const state = runState([target, fair, follower], { encountersResolved: 7 });
  const preview = PartyResolver.previewDeparture(state, target.id, masters);
  assert.deepEqual(preview.changes.filter(({ type }) => ["dismiss", "leave"].includes(type)).map(({ characterName }) => characterName), ["対象", "日和見", "追従者"]);
  assert.equal(preview.state.party.length, 0);
  assert.equal(preview.state.encountersResolved, 7);
  assert.equal(preview.state.phase, "failed");
  assert.equal(state.party.length, 3);
});

test("任意脱退のプレビューと確定は一致し、募集時は0人でもラン失敗しない", () => {
  const member = character({ name: "募集メンバー" });
  const state = runState([member], { phase: "recruitment" });
  const preview = PartyResolver.previewDeparture(state, member.id, masters);
  const commit = PartyResolver.commitDeparture(state, member.id, masters);
  assert.deepEqual(preview, commit);
  assert.equal(commit.state.party.length, 0);
  assert.equal(commit.state.phase, "recruitment");
});
