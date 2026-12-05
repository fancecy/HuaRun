# Malta destination-bound offer developer handoff

This feature follows the confirmed [Malta specification](../../spec/policy-coverage-malta-offer.md) (`4d3474ed75a7acc86ad2bcbcfd9fb9715a0fd3d12d253ea09cf167949ea5f519`) and [approval](../../spec/policy-coverage-malta-offer-approval.md). The immediate parent on `feature/0.3.0-policy-coverage` is `e5ca3d714f31fe3f939b47e0582b53ee23d0b9e9`. The Coordinator records the combined candidate SHA for independent testing.

- The optional confirmed profile fields are `employmentOfferJurisdiction`, `employmentOfferFromLocalCompany`, `maltaSinglePermitApplicantCategory` and `maltaEmployerJobsplusRegistered`. The profile PATCH also accepts `reset_employment_offer: true` for an explicit new offer, including an offer change within Malta. Candidate acceptance tracks a same-message offer transition across per-field confirmation and refresh. Pending replacements cannot reuse the previous employer's local-company or Jobsplus confirmation.
- The scope-specific adapter checks self-reported Malta employment and the same company's registration and operation there. Generic offers, a different employment jurisdiction and unsupported applicant branches cannot satisfy it. Jobsplus is a separately visible necessary condition, with unknown, reported unmet and reported met states. The offer branch remains conditional even when both scoped checks are met.
- Reviewed behavior depends on an immutable rule-package `pathway_contracts` marker for `malta-local-employer-offer-1` and `main:mt-singlepermit/req.jobOffer`. It requires the complete exact opening eligibility paragraph from the registered Identità source, including the Jobsplus assertion, and records the source-registration and unchanged baseline descriptor hashes. The added optional marker preserves older `huarun-rule-bundle-1` and `huarun-rule-bundle-2` reads, original adapter behavior for old packages and the existing 190-record/473-condition inventory.
- Conversation extraction uses precise original-message quotations. Deterministic Mock and provider-side guards separate incomplete and competing offers, general plans, employer addresses and applicant scope. Accepted language patterns are deliberately bounded. A fact outside the recognized form can remain unknown or be entered in the confirmed form. The release marks the narrow modeled condition and never verifies residency, the company or permission to work.

## Self-check evidence

Node 24.22.3 and offline locked dependencies. Typecheck, all 120 automated tests, production build, and the two hosted artifact checks passed. The normal HTTP workflow published isolated snapshots only, rejected wrong-country and incomplete citations, preserved a prior pin, carried evidence to details/comparison, and tested English and Chinese extraction, explicit confirmation, a Malta-to-Malta employer replacement, missing facts, explicit Jobsplus failure and an out-of-scope category. The tests also exercise the manual reset path.

The recorded [Identità capture](../../reports/policy-review-next-proposals.md) passed offline through the actual extractor, snapshot builder and scoped proof assessment. Raw SHA-256 `4c679ddabce9b9f02020159d73e8093bbacff0146a82091f7a8ed0bf72c68a09`, extracted text SHA-256 `df0dbe0e38bf7550f85b60702f2411f99cb2470ae63268e88210d149abb938c1`, 42 paragraphs, zero Malta proof blockers. The source dates remain unknown. No production registry, policy pointer or API budget was changed.

## Browser reproduction

In `src`, run `npm run demo -- --published-only --port 3336` on an unused loopback port. This starts an isolated Mock database with no initial genuine release and prints the path to its private generated reviewer passphrase. Then run:

```text
E2E_BASE_URL=http://127.0.0.1:3336 E2E_POLICY_PASSWORD_FILE=<private-passphrase-path> E2E_MALTA_REVIEWED_FIXTURE=true npm run test:e2e -- tests/e2e/malta-offer.spec.ts
```

The test seeds two existing pathways and the candidate Malta review via authenticated requests inside that isolated runtime, then drives the actual Assistant at 390px and desktop. The browser test is discoverable. Its complete browser execution remains pending after the local launch permission interruption during the earlier coverage check. Start a new database for each run.

## Display and source form follow-up

The follow-up displays the existing backend scope and unverified conditions on the recommendation card, details, evidence and comparison. A met Jobsplus condition still identifies its input as self-reported and presents the remaining verification requirements. The additional-source form changes untouched default values when switching mapped pathways and keeps manually entered values. Typecheck, all 120 automated tests, production build and both hosted artifact checks passed. Browser regression includes default switching, self-reported Jobsplus with a comparison, and the actual evidence link. Fixed-commit browser acceptance remains with the Tester.

The fixed candidate and evidence go to the Coordinator for the separate Tester context. Any genuine source approval and publication remain with the human reviewer after acceptance.
