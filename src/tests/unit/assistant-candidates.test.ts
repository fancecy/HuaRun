import test from "node:test";
import assert from "node:assert/strict";
import { CandidateSelection } from "../../client/assistant-candidates.js";

const tiers = ["easy", "moderate", "hard"] as const;
const members = {
  easy: Array.from({ length: 20 }, (_, i) => "easy-" + i),
  moderate: ["m1", "m2"],
  hard: ["h1", "h2"],
  not_rated: ["u1", "u2"],
};

function memory() {
  let snapshot: string | null = null;
  return {
    getItem: () => snapshot,
    setItem: (_key: string, value: string) => {
      snapshot = value;
    },
    removeItem: () => {
      snapshot = null;
    },
  };
}

test("tier buttons select exact plan members for every combination", () => {
  const selection = new CandidateSelection(memory());
  for (let mask = 0; mask < 8; mask++) {
    selection.bind(String(mask), members);
    selection.set("u1", true);
    tiers.forEach((tier, i) => {
      if (mask & (1 << i)) selection.toggle(tier);
    });
    tiers.forEach((tier, i) => {
      const active = Boolean(mask & (1 << i));
      assert.equal(selection.pressed(tier), String(active));
      for (const id of members[tier]) assert.equal(selection.has(id), active);
    });
    assert.equal(
      selection.pressed("all"),
      mask === 7 ? "true" : mask ? "mixed" : "false",
    );
    selection.toggle("all");
    assert.equal(selection.size, mask === 7 ? 1 : 25);
    assert.equal(selection.has("u1"), true);
    assert.equal(selection.has("u2"), false);
  }
});

test("manual edits yield mixed states, reselect or clear the whole tier", () => {
  const selection = new CandidateSelection(memory());
  selection.bind("scope", { ...members, hard: [] });
  selection.toggle("all");
  selection.set("other-group", true);
  assert.equal(selection.count("hard"), 0);
  assert.equal(selection.pressed("hard"), "false");
  assert.equal(selection.count("all"), 22);
  assert.equal(selection.size, 22);
  selection.set("easy-19", false);
  assert.equal(selection.pressed("easy"), "mixed");
  assert.equal(selection.pressed("all"), "mixed");
  selection.toggle("easy");
  assert.equal(selection.has("easy-19"), true);
  assert.equal(selection.pressed("all"), "true");
  selection.toggle("easy");
  assert.equal(selection.size, 2);
  assert.equal(selection.pressed("moderate"), "true");
});

test("only matching plan IDs are restored, and reset discards the snapshot", () => {
  const storage = memory();
  const original = new CandidateSelection(storage);
  original.bind("plan", members);
  original.toggle("moderate");
  original.set("u2", true);
  assert.deepEqual(JSON.parse(storage.getItem()!), {
    identity: "plan",
    ids: ["m1", "m2", "u2"],
  });
  const restored = new CandidateSelection(storage);
  restored.bind("plan", members);
  assert.equal(restored.pressed("moderate"), "true");
  assert.equal(restored.has("u2"), true);
  restored.bind("other-plan", members);
  assert.equal(restored.size, 0);
  restored.bind("plan", members);
  assert.equal(restored.size, 0);
  restored.toggle("all");
  restored.clear();
  assert.equal(restored.count("all"), 0);
  assert.equal(storage.getItem(), null);
});

test("invalid stored IDs are discarded and blocked storage permits in-memory use", () => {
  const storage = memory();
  for (const value of ["{", "null", "42", '{"identity":"plan","ids":{}}']) {
    storage.setItem("", value);
    const selection = new CandidateSelection(storage);
    selection.bind("plan", members);
    assert.equal(selection.size, 0);
  }
  storage.setItem(
    "",
    JSON.stringify({ identity: "plan", ids: ["m1", "m1", 2, "outside"] }),
  );
  const restored = new CandidateSelection(storage);
  restored.bind("plan", members);
  assert.equal(restored.size, 1);
  assert.equal(restored.has("m1"), true);
  const fail = (): never => {
    throw new Error("Storage denied");
  };
  const selection = new CandidateSelection({
    getItem: fail,
    setItem: fail,
    removeItem: fail,
  });
  selection.bind("plan", members);
  selection.toggle("easy");
  selection.bind("plan", members);
  assert.equal(selection.size, 20);
  selection.clear();
  assert.equal(selection.size, 0);
});
