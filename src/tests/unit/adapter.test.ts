import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { baseline, verifyBaseline } from "../../scripts/verify-baseline.mjs";
import { evaluate, PATHWAYS, catalogue } from "../../server/adapters/main.js";
import { syntheticProfile } from "../../shared/fixture.js";
import { regressionFixtures } from "../fixtures/profiles.js";
// Independent test-only execution of the untouched upstream classic scripts.
// The production adapter statically generates ESM and never evaluates code at runtime.
const context = vm.createContext({});
const original = ["data.js", "engine.js"]
  .map((f) => fs.readFileSync(baseline + "/source/js/" + f, "utf8"))
  .join("\n");
const app = fs.readFileSync(baseline + "/source/js/app.js", "utf8");
const inCountries = app.slice(
  app.indexOf("function inCountries("),
  app.indexOf("\nfunction chip(", app.indexOf("function inCountries(")),
);
const keeps = app.slice(
  app.indexOf("function keeps("),
  app.indexOf("\nfunction applyFilters(", app.indexOf("function keeps(")),
);
vm.runInContext(
  original +
    '\nconst EU_WIDE="欧盟";\n' +
    inCountries +
    "\n" +
    keeps +
    "\nglobalThis.original={matchAll,keeps,PATHWAYS};",
  context,
);
test("fixed 24 files, full catalogue, 51 countries plus aggregate, 26 nomad subset", () => {
  assert.equal(verifyBaseline().files, 24);
  assert.equal(PATHWAYS.length, 171);
  assert.equal(catalogue.length, 190);
  assert.equal(PATHWAYS.filter((p: any) => p.type === "nomad").length, 26);
  assert.equal(
    new Set(
      PATHWAYS.map((p: any) => p.country).filter((c: string) => c !== "欧盟"),
    ).size,
    51,
  );
});
for (const fixture of regressionFixtures) {
  test(
    "original engine and page filter compatibility: " + fixture.fixture_id,
    () => {
      const native = context.original.matchAll(fixture.native);
      const f = fixture.filters;
      const upstreamFilter = {
        developed: !!f.developed,
        regions: new Set(f.regions || []),
        countries: new Set(f.destinations || []),
        excludes: f.excludes || [],
      };
      const all = Object.values(native).flat() as any[];
      const expected = all.filter(
        (r) =>
          context.original.keeps(r.pathway, upstreamFilter, fixture.native) &&
          (!f.types?.length || f.types.includes(r.pathway.type)),
      );
      const result = evaluate(fixture.profile, f);
      assert.equal(result.kind, "baseline_replay");
      assert.equal(all.length, 171);
      assert.deepEqual(
        JSON.parse(
          JSON.stringify(
            result.results.map((r: any) => ({
              id: r.native_id,
              status: r.native_status,
              score: r.native_score,
              hard: r.hard_gaps,
              soft: r.soft_gaps,
            })),
          ),
        ),
        JSON.parse(
          JSON.stringify(
            expected.map((r) => ({
              id: r.pathway.id,
              status: r.status,
              score: r.score,
              hard: r.hardGaps,
              soft: r.softGaps,
            })),
          ),
        ),
      );
    },
  );
}
test("unknown boundary does not become zero, false or current student", () => {
  for (const field of [
    "english",
    "funds",
    "degree",
    "yearsSinceGrad",
    "ugRank",
    "hasOffer",
  ]) {
    const profile = structuredClone(syntheticProfile);
    profile[field] = { state: "unknown" };
    const r = evaluate(profile);
    assert.equal(r.kind, "needs_information");
    assert.ok(r.missing_fields.includes(field));
    assert.equal(r.results.length, 0);
  }
  const withoutAge = evaluate({
    ...syntheticProfile,
    age: { state: "unknown" },
  });
  assert.equal(withoutAge.kind, "baseline_replay");
  assert.ok(withoutAge.missing_fields.includes("age"));
  assert.ok(
    withoutAge.excluded.some(
      (row) =>
        row.pathway_id === "main:sg-whp" &&
        row.reasons.includes("AGE_INFORMATION_MISSING"),
    ),
  );
  const partial = evaluate({
    ...syntheticProfile,
    age: { state: "unknown" },
    english: { state: "unknown" },
  });
  assert.equal(partial.kind, "needs_information");
  assert.ok(partial.missing_fields.includes("english"));
  assert.ok(!partial.missing_fields.includes("age"));
  const requiresAge = evaluate(
    { ...syntheticProfile, age: { state: "unknown" } },
    { destinations: ["新加坡"], types: ["workholiday"] },
  );
  assert.equal(requiresAge.kind, "needs_information");
  assert.deepEqual(requiresAge.missing_fields, ["age"]);
  const p = structuredClone(syntheticProfile);
  p.hasOffer = { state: "known", value: false };
  assert.equal(evaluate(p).kind, "baseline_replay");
  assert.throws(
    () => evaluate(syntheticProfile, { destinations: ["Germany"] }),
    /VALIDATION_ERROR/,
  );
  assert.throws(
    () =>
      evaluate({ ...syntheticProfile, degree: { state: "known", value: 9 } }),
    /VALIDATION_ERROR/,
  );
});
