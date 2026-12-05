# Pathway links

The 5 December 2026 local build provides a primary HTTPS link for each of the 190 catalogue entries. Several records share a destination page across modules, giving 184 distinct addresses. The [audit](pathway-source-audit.json) records the HTTP results and dates. External sites can change or refuse automated requests.

## How a card gets its link

The [resolver](../../src/server/rules/primary-source.ts) looks for usable evidence from the pinned release that names the exact pathway. This link carries the review state of the cited check. When no reviewed link is available, the resolver uses a [selected page](../../src/server/rules/primary-source-links.json), the first source of the matching [research record](../../src/server/rules/reference-findings.json) or a [registered source](../../src/server/policy/sources.ts). These alternatives remain unreviewed. For example, both New Zealand working holiday cards lead to the [China Working Holiday Visa](https://www.immigration.govt.nz/visas/china-working-holiday-visa/). The [WWOOF](https://wwoof.net/) record is labelled as a platform. Source selection has no effect on the rule evaluation or human review history.

The [exclusion list](../../src/shared/source-quarantine.json) contains the original and final addresses for 18 documents that returned HTTP 404 in two checks. They affect 19 pathways. The source filter excludes both addresses from links, including variants with section fragments. All 19 paths have a candidate alternative. If a path loses its last usable link, the UI displays **Source under review**. The reviewer can examine the affected paths and original address in **Source repairs**. No repair is approved by the audit. Historical evidence retains the recorded address.

## Local check

From `src/`, run `npm run prepare:upstream` and `node --import tsx --test tests/unit/primary-source.test.ts` to check the mapping, exclusion list and fallback logic against the catalogue. These tests run offline. The app uses the recorded observations and makes no outbound requests to test source links while planning.
