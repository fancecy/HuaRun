# User Agent pathway triage development handoff

- Assigned acceptance: UT-1 through UT-7 in [User Agent background-to-pathway triage](../../spec/user-agent-pathway-triage.md), SHA-256 `ed267f9c284f1331ff8d365b3c4e7d7e2cedc52975c3f72a5f6f7c1a25c12442`. Coordinator confirmed the scope and worktree before implementation.
- Baseline `e906c757c8de2213a256a6d7e9200278272c1396`, branch `feature/0.3.0-pathway-triage`, worktree `.worktrees/production-pathway-triage`. The Coordinator receives the exact fixed candidate SHA separately.

## Normal flow

The public Assistant organizes English or Chinese background into typed, evidence-grounded suggestions. Confirming the visible proposals and continuing uses the existing owned APIs. Screening uses the saved revision. An unknown or declined value stays unresolved. A recognized destination preference can narrow scope, while location from residence, history, nationality or employment remains background. An explicit all-destination request restores the catalogue. When background is sufficient the first screen includes three groups and may include up to two pertinent questions. Provider errors retain the ordinary retry state. Recorded language scores are kept at their original precision. The planner avoids a generic second question in the same recorded language without converting a test score into a legacy category.

Three groups classify all selected rows from actual native conditions with source-aware checks. The fixed baseline contains 190 canonical rows: Main 171, Student 14 and Hong Kong 5. Main's Nomad view does not add a separate row count. The original qualification state, reviewed or reference authority, rule identity, profile revision, evidence and unmodeled conditions stay separate from the triage reason. Positive baseline assessments remain provisional. Cash alone cannot prove a qualifying investment, business or income. The known report conflicts remain verification needs. Both non-evaluable Georgia rows and platform leads remain exploratory. Ranking brings known, actionable preparation ahead of unexplained verification gaps when relevant and preserves stable order within ties.

The precise proof cases are Singapore MOM's Work Holiday Programme age at application, the Denmark Establishment Card discontinuation for first applications, and Hong Kong TTPS initial-stay and Category C rules. An age against a native heuristic alone never yields a decisive blocker. Denmark extensions and TTPS extensions are separate. A confirmed previous initial TTPS grant affects only the three initial category routes. Category C expiry requires the confirmed qualifying undergraduate context, its over-five-year classification and an exact award date outside the window. An ambiguous date cannot establish the blocker. Temporary or applicant-specific intake notices carry scope and observed dates. The allowed typed genuine overlay path can supply a bound age assertion. No generic legal language parser was added.

## API projection

- Enabled `/api/v1/config` has `pathway_triage.schema_version = pathway-triage-1`.
- A successful triaged status has `result.triage` with scope, three totals, total, and `pagination_identity`. Use `/api/v1/sessions/:id/turns/:tid?group=ready_now|preparation_needed|not_feasible&limit=8&cursor=...` for group pages. The optional `pagination_identity` guards against mixing pages. Existing ungrouped status access remains available. The response retains the pinned catalogue identity and genuine release/hash, when present.
- Each result, owned detail, evidence projection and comparison column can carry the same bilingual triage reason and next action with associated rule IDs, profile field references, and proof URL/section/dates where applicable. Independent genuine evidence review, publication and synthetic access gates are unchanged.

## Reproduce locally

Use Node 24.22.3 and the locked `src` dependencies. A keyless local setup and demonstration command are:

```bash
npm --prefix src ci --offline --cache /tmp/huarun-v010-npm-cache --no-audit --fund=false
npm --prefix src run demo -- --published-only --catalogue-references --port 3197
```

Open the printed Assistant URL. A concise synthetic example is `我今年28岁，有本科学历和5年工作经验。我目前住在加拿大，有30000美元可用储蓄，想出国工作。` Confirm background to screen the full catalogue. The residence remains a background fact. A separate direct preference example is `I am 28 years old and have a bachelor's degree. I want to work in New Zealand.` Use **All destinations** to widen again. Compare a ready result with a preparation or historical result, and inspect its proof when available.

```bash
cd src
npm run typecheck
npm test
npm run build
npm run test:hosting-artifact
npm run verify:baseline
E2E_BASE_URL=http://127.0.0.1:3197 npm run test:e2e -- catalogue-recommendations.spec.ts
```

The browser spec creates its own isolated, keyless local server and blocks external requests. The environment variable disables the unrelated default replay bootstrap.

Developer self-checks passed typecheck, all 134 unit and Mock API tests, production build, both hosted and local artifact checks, and sealed baseline verification for all 24 original input files. Targeted coverage includes the fixed catalogue, owner-scoped pagination and comparison, exact branch safeguards, public bilingual profile confirmation and widening, and existing genuine-review and local provider regressions. Independent Chromium testing and human acceptance are routed to their separate roles. No paid request, deployment, remote push or production policy write occurred in this development task.

## Employment relevance repair

The Coordinator reproduced an ordering defect on `c98342a` in Chromium. With a confirmed international work goal, the first preparation cards were unrelated investor and long-stay options. The repair ranks topical employment, skilled, talent and job-seeking routes first within each existing group, then accounts for confirmed factor overlap and gaps. It preserves the same classifications, evidence and candidate membership. English and Chinese normal Mock tests confirm the same background into the 190-row scope and query the first two preparation cards. A local probe with the existing genuine package verified 2 ready, 186 preparation, and 2 not feasible. The first preparation cards were Canada Express Entry pathways, followed by Australian and New Zealand skilled routes. The two ready rows remained education references with their existing limitations.
