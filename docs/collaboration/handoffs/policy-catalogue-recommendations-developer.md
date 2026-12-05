# Full-catalogue recommendations development handoff

- Task and receiving roles: full-catalogue recommendations (CR-1–CR-6), Coordinator and independent Tester.
- Owner scope and requirements: [Full-catalogue reference recommendations](../../spec/policy-catalogue-recommendations.md), SHA-256 `585a7275644dbd0dc2aa670258735d795b4f1222b83f63733723b22a67cc0022`.
- Branch: `feature/0.3.0-policy-coverage`, worktree `.worktrees/production-policy-coverage`. Feature parent `186f93a47d258fe22adec7fdcf66cb83966ba4ff`, after incremental review and Malta work.
- The candidate commit is identified in the Coordinator handoff. This record and its implementation are committed together.

## Runtime and authority

The public User Agent uses the fixed run-abroad catalogue of 190 original records: Main 171, Student 14 and Hong Kong 5. The sealed baseline is `29ce96e5cbf0f702e697bf7381fd7d3244fd7194`, baseline manifest SHA-256 `23fcde5f2b60b49d5a9261034dd54d473f115b858f8f4bec7983a11b51887f83`, and rule descriptor manifest SHA-256 `84f3b57f5d57624f73b8216237848cfa1385847449d129b0e381d96140fb5361`.

`owner-catalogue-reference-1` has SHA-256 `9d5fd3e9af674160a8f3c49e8a349bd0fc5382f64853d53edab519061c3709f0`. Its identity covers the fixed IDs, baseline identity, descriptor manifest, availability notices, research projection and public guidance. The projection preserves individual source limitations from the 188 unreviewed research records in the [review register](../../reports/policy-review-register.json) and its report packets. The register file hash is `50105606c1190638ba3aeeeee752df0ba9804dca6f0dcb4e7b03242d6912a5dd`. Visitors see practical next checks appropriate to the opportunity type, alongside the recorded research findings and links. Those links and dates remain separate from genuine evidence and from policy-effective or approval timestamps. The two targets already present in the existing genuine package retain their actual approved bindings when that package is active. Without it, their reference rows use available baseline provenance and general source-check guidance.

The default ordinary path surfaces the highest ranked relevant results within the selected destination, module and type scope. A cold session first asks about destinations or goals. Exact confirmed profile factors rank above solely unresolved or conflicting factors. A generic offer cannot satisfy a destination-specific reference condition. Platforms and programmes preserve their original type. Both non-evaluable Georgia rows are exploratory. Scoped closure notices preserve the original source, application branch and observation dates. Historical rows appear below usable candidates and link to source checks. Reference rows remain unverified even when native predicates align.

Reference recommendation and reviewed publication each have a separate identity. `/api/v1/config` and `/api/v1/releases/active` expose the recommendation identity. With references enabled, the latter can have `release_id` and `release_hash` null and still show `catalogue_candidate_count: 190`. Normal results, details, evidence and comparison identify authority for each pathway. Pinned legacy sessions preserve prior publication-only behavior until explicit Latest. A new reference-only pin stays reference-only after genuine publication until explicit Latest. Reviewer permissions, proof validation, package publication and synthetic replay stay separate.

## Reproduce locally

Use the locked Node 24.22.3 toolchain. In the feature worktree, install the locked package tree (`npm --prefix src ci`, or the existing offline tarball cache). Launch an isolated private Mock runtime:

```bash
npm --prefix src run demo -- --published-only --catalogue-references --port 3197
```

Open the printed User Agent URL. Submit `I would like to compare Japan and Germany.` or `我住在加拿大，希望比较日本和德国。`. Confirm the suggested destinations, continue, and use **Show conditional results** if more profile facts are requested. Browse actual result cards and their policy evidence. Select two paths to compare and inspect the recommendation version. For a scoped historical example, select New Zealand and inspect China Working Holiday Visa. To exercise public catalogue automation with the built files in `src/dist`, run:

```bash
cd src
E2E_BASE_URL=http://127.0.0.1:3197 npm run test:e2e -- catalogue-recommendations.spec.ts
```

The browser spec creates its own isolated published-only Mock server with no genuine package and blocks external requests. `E2E_BASE_URL` disables Playwright's unrelated default replay bootstrap.

## Developer checks

Typecheck, full unit/API suite (125 passed), Vite production build, hosted entry and local artifact checks, sealed baseline verification, and `git diff --check` completed locally. New API checks cover an anonymous confirmed bilingual profile, real Function Calling, 190 exact IDs across paginated results, ranking, precise availability scopes, source/detail/comparison consistency, legacy pin migration via explicit Latest, separate publication roles and exact reviewed-package compatibility. The existing reviewer, Malta, Hong Kong, Sweden, Foundation, age, Mock, and paid-dispatch gate regressions remained in the full suite. Real-provider transport used injectable stubs for these checks.

The repair following `9cf76f3` reproduced the tester's affirmative Jobsplus statement with “My Malta employer.” Ordinary Mock HTTP turns now propose the stated value for explicit Malta or Maltese employer registration statements, require confirmation and preserve the original excerpt. The regression exercises explicit false, uncertain English and confirmed Chinese answers. Additional checks preserve the no-value outcome for questions and conflicting employers, and recognize a replacement described as a new Maltese employer. The qualification remains a self-report linked to the active offer. The public next-step adjustment also verifies that a historical route points to reopening or alternatives and a training route points to the applicable contract and permission checks.

Playwright discovered two browser workflows. The backend developer's sandboxed launch stopped before the first page action because Chrome exited with `SIGABRT` and a subsequent `EPERM`. The Coordinator and independent Tester can rerun the documented command with an approved local browser.

An isolated read-only check recognized the existing published Sweden and Hong Kong package with SHA-256 `6e2fdb5622842b470ac971cbccdb1ac62e108ca25041e0aff1a985d69781383a` and older adapter fingerprint `721474af3bba7538fa1e5555aa22b0af7e1030d844a0015f74fd3d18c125a8dc`. A temporary local registry exposed the exact package through `/releases/active` and the normal owned details routes. Hong Kong TTPS-A and Sweden retained three and one reviewed sources respectively, while ASMTP and Student Georgia retained zero reviewed sources and their reference or exploratory states. All four shared the same pinned genuine hash and separate recommendation-policy identity. The package file was never added to the repository. Automated tests also reject a substituted unknown adapter hash.

The Coordinator receives the fixed development candidate and this handoff. Independent testing, live model verification on the new candidate, cloud verification, genuine policy publication and deployment are separate gates.
