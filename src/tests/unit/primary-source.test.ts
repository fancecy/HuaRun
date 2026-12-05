import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getBaselinePathwayDetails,
  listBaselinePathways,
} from "../../server/adapters/module-adapters.js";
import {
  catalogueSource,
  primarySource,
  withPrimarySource,
} from "../../server/rules/primary-source.js";
import { sourceAllowed } from "../../server/rules/source-filter.js";
import {
  sourceDocument,
  sourceFilter,
  quarantinedDocuments,
} from "../../shared/source-document.js";
import quarantine from "../../shared/source-quarantine.json" with { type: "json" };

test("each current catalogue record links to a research or registered source scoped to its ID", () => {
  const rows = listBaselinePathways({ modules: ["main", "student", "hk"] });
  assert.equal(rows.length, 190);
  for (const row of rows) {
    const direct = catalogueSource(row.pathway_id);
    assert.ok(direct, row.pathway_id);
    assert.ok(sourceAllowed(direct.url), row.pathway_id);
    assert.strictEqual(new URL(direct.url).protocol, "https:");
    assert.strictEqual(direct.review_state, "unreviewed");
    assert.deepEqual(
      primarySource(getBaselinePathwayDetails(row.pathway_id)),
      direct,
    );
  }
  assert.match(
    catalogueSource("main:nz-whv")!.url,
    /\/china-working-holiday-visa\/$/,
  );
  assert.match(catalogueSource("hk:ttps-a")!.url, /immd\.gov\.hk\/.*TTPS/);
  assert.match(
    catalogueSource("main:se-work")!.url,
    /migrationsverket\.se\/.*employees/,
  );
  assert.equal(
    catalogueSource("student:wwoof-global")!.label,
    "Platform source",
  );
  assert.equal(catalogueSource("main:eu-erasmus")!.label, "Programme source");
  assert.equal(catalogueSource("main:fi-vet")!.label, "Official guidance");
  assert.deepEqual(catalogueSource("main:hu-card"), {
    url: "https://oif.gov.hu/en/residence-permit-for-hungarian-card",
    label: "Policy source",
    review_state: "unreviewed",
  });
  assert.equal(
    catalogueSource("main:hu-whitecard")!.label,
    "Official checklist",
  );
  assert.equal(catalogueSource("main:missing"), null);
});

test("reviewed link must belong to the exact path, with safe URL and genuine evidence", () => {
  const path = { pathway_id: "hk:ttps-a" };
  const source = {
    ...path,
    source_review_state: "reviewed",
    source_kind: "real_current",
    url: catalogueSource(path.pathway_id)!.url + "#reviewed",
  };
  const resolve = (values: Partial<typeof source>) =>
    primarySource({
      ...path,
      source_references: [{ ...source, ...values }],
    });
  assert.deepEqual(resolve({}), {
    url: source.url,
    label: "Policy source",
    review_state: "reviewed",
  });
  for (const values of [
    { pathway_id: "hk:ttps-b" },
    { source_review_state: "pending" },
    { url: "javascript:alert(1)" },
    { url: "http://example.org/unchecked" },
    { url: "https://user@example.org/checked" },
    { url: quarantine[0].url + "#old" },
  ]) {
    const actual = resolve(values);
    assert.equal(actual?.review_state, "unreviewed");
    assert.equal(actual?.url, catalogueSource(path.pathway_id)?.url);
  }
  assert.equal(resolve({ source_kind: "synthetic" }), null);
});

test("404 records stay out of anchors and saved comparison links without rewriting history", () => {
  const docs = new Set<string>(),
    paths = new Set<string>();
  for (const item of quarantine) {
    assert.equal(item.http_status, 404);
    assert.ok(Number.isFinite(Date.parse(item.observed_at)));
    assert.equal(docs.has(item.url), false);
    docs.add(item.url);
    for (const uri of [item.url, item.final_url]) {
      assert.equal(sourceAllowed(uri), false);
      assert.equal(sourceAllowed(uri + "#requirements"), false);
    }
    for (const pathway_id of item.pathway_ids) {
      paths.add(pathway_id);
      const original = {
        pathway_id,
        sources: [
          {
            url: item.url + "#section",
            pathway_id,
            source_review_state: "reviewed",
          },
        ],
        primary_source: { url: item.url, label: "old" },
        triage: "preparation_needed",
      };
      const row = withPrimarySource(original);
      assert.equal(original.primary_source.url, item.url);
      assert.deepEqual(row.sources, original.sources);
      assert.equal(row.triage, original.triage);
      assert.ok(row.primary_source);
      assert.ok(sourceAllowed(row.primary_source.url));
      assert.equal(row.primary_source.review_state, "unreviewed");
    }
  }
  assert.equal(docs.size, 18);
  assert.equal(paths.size, 19);
  assert.equal(
    primarySource({
      pathway_id: "main:missing",
      sources: [
        {
          source_review_state: "reviewed",
          pathway_id: "main:missing",
          url: quarantine[0].url,
        },
      ],
    }),
    null,
  );
});

test("only a final HTTP 404 excludes an individual document and its redirects", () => {
  const origin = "https://example.org";
  const observations = [200, 403, 404, 429, null].map((status) => ({
    url: origin + "/old?doc=" + status,
    final_url: origin + "/new?doc=" + status,
    http_status: status,
  }));
  const allow = sourceFilter(quarantinedDocuments(observations));
  for (const { url, final_url, http_status } of observations) {
    assert.equal(allow(url + "#a"), http_status !== 404);
    assert.equal(allow(final_url + "#a"), http_status !== 404);
  }
  assert.equal(allow("https://EXAMPLE.org:443/new?doc=404"), false);
  assert.equal(allow(origin + "/New?doc=404"), true);
  assert.equal(allow(origin + "/new?doc=40"), true);
  assert.equal(allow(origin + "/new?lang=en"), true);
  assert.equal(sourceDocument("data:text/html,abc"), null);
  assert.equal(sourceDocument("https://user@example.org"), null);
});
