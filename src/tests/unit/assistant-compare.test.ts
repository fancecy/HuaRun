import test from "node:test";
import assert from "node:assert/strict";
import {
  CompareSelection,
  comparisonPages,
} from "../../client/assistant-compare.js";

const tiers = ["easy", "moderate", "hard"] as const;
const members = {
  easy: Array.from({ length: 20 }, (_, i) => "easy-" + i),
  moderate: ["m1", "m2"],
  hard: ["h1", "h2"],
  not_rated: ["u1", "u2"],
  other: ["ready", "closed"],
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
  const selection = new CompareSelection(memory());
  for (let mask = 0; mask < 8; mask++) {
    selection.bind(String(mask), members);
    selection.set("u1", true);
    selection.set("ready", true);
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
    assert.equal(selection.size, mask === 7 ? 2 : 26);
    assert.equal(selection.has("ready"), true);
    assert.equal(selection.has("closed"), false);
    assert.equal(selection.has("u1"), true);
    assert.equal(selection.has("u2"), false);
  }
});

test("manual edits yield mixed states, reselect or clear the whole tier", () => {
  const selection = new CompareSelection(memory());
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
  const original = new CompareSelection(storage);
  original.bind("plan", members);
  original.toggle("moderate");
  original.set("u2", true);
  original.set("closed", true);
  assert.deepEqual(JSON.parse(storage.getItem()!), {
    identity: "plan",
    ids: ["m1", "m2", "u2", "closed"],
  });
  const restored = new CompareSelection(storage);
  restored.bind("plan", members);
  assert.equal(restored.pressed("moderate"), "true");
  assert.equal(restored.has("u2"), true);
  assert.deepEqual([...restored], ["m1", "m2", "u2", "closed"]);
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
    const selection = new CompareSelection(storage);
    selection.bind("plan", members);
    assert.equal(selection.size, 0);
  }
  storage.setItem(
    "",
    JSON.stringify({ identity: "plan", ids: ["m1", "m1", 2, "outside"] }),
  );
  const restored = new CompareSelection(storage);
  restored.bind("plan", members);
  assert.equal(restored.size, 1);
  assert.equal(restored.has("m1"), true);
  const fail = (): never => {
    throw new Error("Storage denied");
  };
  const selection = new CompareSelection({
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

test("an open tab can compare paths checked before the single-selection update", () => {
  const saved = JSON.stringify({
    identity: "session:turn:revision:scope",
    ids: members.hard,
  });
  const selection = new CompareSelection({
    ...memory(),
    getItem(key) {
      return key === "huarun.assistant.pathwayCandidates" ? saved : null;
    },
  });
  selection.bind("session:turn:revision:scope", members);
  assert.deepEqual([...selection], members.hard);
});

test("all selection sizes through the full catalogue form complete ordered 2–6 item pages", () => {
  for (let count = 0; count <= 190; count++) {
    const ids = Array.from({ length: count }, (_, i) => String(i));
    const pages = comparisonPages(ids);
    if (count < 2) {
      assert.deepEqual(pages, []);
      continue;
    }
    assert.equal(pages.length, Math.ceil(count / 6));
    assert.deepEqual(pages.flat(), ids);
    assert.ok(pages.every((page) => page.length >= 2 && page.length <= 6));
    if (count % 6 === 1) {
      assert.equal(pages.at(-2)?.length, 5);
      assert.equal(pages.at(-1)?.length, 2);
    }
  }
});
