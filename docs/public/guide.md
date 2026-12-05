# HuaRun public engineering guide

This guide describes the bounded product and its release requirements. It is not a policy approval, an independent test report, or a claim that a public deployment is already available. Use the repository README for installation commands and the delivered operations document for private configuration.

## Product and architecture

HuaRun supports overseas employment planning. Its User Agent collects facts through conversation, asks relevant follow-up questions, and requests deterministic pathway screening and comparison. Proposed facts remain pending until the user confirms them. Unknown, declined and not-applicable values stay distinct. The service has no general user-age admission cap; an age condition applies only to its own pathway. A modeled match is planning information, not an immigration decision or a promise of approval.

The TypeScript application uses Fastify for same-origin HTTP and Vite for the browser bundle. The Safari home leads directly to `/assistant`; `/workspace.html` retains the Foundation workbench. `/policy` is the protected Policy workspace, `/course-demo` is the isolated public synthetic scenario, and `/credits` exposes attribution. The Policy Agent uses a separate prompt and strict structured evidence validation through the same Provider boundary as the User Agent. The backend handles policy capture, review and publication. Neither model can approve a source, decide a human review, publish rules, execute arbitrary code, or supply policy truth through generated prose.

Fixed run-abroad input is pinned to commit `29ce96e5cbf0f702e697bf7381fd7d3244fd7194`, baseline manifest SHA-256 `23fcde5f2b60b49d5a9261034dd54d473f115b858f8f4bec7983a11b51887f83`. The original source and MIT notice remain immutable. Catalogue coverage and executable reviewed coverage are separate: importing a record or preserving its original label does not review it. Generated runtime assets are derived at build time; a deployed function must not run Git or require a developer's untracked cache.

## API, data and authority

The API is under `/api/v1`; liveness/readiness are under `/health`. Responses use `{data, meta}` or safe `{error, meta}` envelopes. Anonymous sessions use an HttpOnly owner cookie and separate CSRF protection. Profile writes create immutable revisions and use revision preconditions. Accepted turns return 202; authorized bounded advance requests checkpoint work, while polling reads status. Screening, details and comparison preserve exact profile revision, release and as-of identity. Stale or revoked inputs cannot silently become current results.

SQLite/libSQL stores profiles, turns, checkpoints, review records, snapshots, rule packages and minimal events. Shared transactions enforce ownership, idempotency, leases, publication compare-and-swap and attempt/spend reservations. A cold start must not interrupt another instance's valid work. Required execution cannot depend solely on memory, timers, post-response promises or function-local files. An ambiguous paid attempt is recorded conservatively rather than silently replayed.

The public Assistant uses `published_only` with the full reference catalogue enabled. It can screen the 190 fixed pathways for planning, including when there is no active reviewed release. Each reference row states that current eligibility is unverified. A valid genuine package can supply separately marked reviewed rules for individual pathways. Source registration, captured text, a model proposal, reviewer approval, successful backend validation and explicit publication are separate steps. Initial genuine publication needs evidence for every modeled noninformational assertion of at least two pathways across two destinations. Snapshot kind, original URL, capture time, hashes and exact citations retain their provenance. Unavailable policy dates remain unavailable. Unsupported expressions or incomplete mappings stay outside executable published scope. Valid old session pins retain their identity until the owner explicitly updates, unless the release is withdrawn.

Sweden's narrow employment prerequisite requires the user's confirmed statement that both parties signed the employment agreement for work in Sweden; a generic offer is insufficient. The system has not inspected that document, and passport, terms, salary, insurance and occupation-specific exceptions still require verification. Hong Kong TTPS Category A concerns qualifying employment/business income in the applicable period; available savings or personal investment income must not be presented as that income. Neither narrow modeled condition establishes complete legal eligibility. Genuine policy review belongs to an authorized human using the captured primary evidence.

## Reproducible demonstration and export

The README's keyless launcher creates an isolated loopback Mock runtime and fresh private reviewer credentials. It neither inherits genuine policy authority nor uses paid model access. A clean clone/fork must reproduce this workflow with the delivered Node version, lockfile, fixed inputs and scripts, without ignored developer files or workstation paths.

The short demonstration has three connected parts:

1. In the Assistant, load the explicit synthetic case, send the prepared information, inspect and confirm pending facts, answer the funding follow-up, and inspect recommendations, evidence and comparison. Explicitly mark the task complete after observing a current result or comparison. A successful zero-match result can be completed; an unscreened missing-information prompt or failed/stale turn cannot.
2. In Policy review, choose **Synthetic course scenario** and initialize it. On the public Course scenario page, screen the age-26 profile against the pinned 18–25 baseline. Back in Policy review, load **Singapore age threshold**, inspect the before/after evidence, analyze, start review, record a reasoned decision, validate and separately confirm publication to the synthetic scope.
3. Choose the latest demo version and recalculate the same profile. Compare its fictional 18–30 result with the pinned baseline, then repeat with the age-24 unchanged control. Restore the earlier synthetic version when repeating. These are stored backend operations in a demo namespace, not a genuine Singapore policy update or public-default rule approval.

The authorized Research export selects anonymous user tasks and policy proposals and downloads minimal JSON. It preserves actual incomplete/completed state, timings, counts, proposal/sample/provenance and version linkage. It excludes transcripts, full profiles, credentials and raw source text. Human review time remains separate from model latency. The export supplies observations for later analysis; it does not fabricate participants, historical changes or efficiency results.

## Release, deployment and public package

The release is one v0.3.0 with three implementation groups: hosting/persistence, Policy review, and product finish. Feature checks feed one consolidated fixed-commit release-candidate campaign. Its twenty acceptance outcomes cover (1–4) User Agent regression, real model, confirmed follow-up/screening and cross-destination comparison; (5–11) capture, suggestions, human review/validation, publication, actual rule reuse, isolation and access control; (12–14) real-route visual cleanup, copy/control simplification and desktop/390px/keyboard behavior; and (15–20) fresh build, hosted API, direct refresh, no exposed secrets, actual public HTTPS and distinct-instance durable state. An unexecuted item remains pending or blocked. Product walkthroughs and developer self-checks do not replace independent QA or the owner's exact-build acceptance.

Vercel uses repository root `.`, Node 24.x, `npm --prefix src ci`, `npm --prefix src run build`, static output `src/dist/client`, and same-origin API/health routing before page fallbacks. Managed libSQL must be separately configured and verified across distinct instances. Preview and Production need separate server-only configuration and credentials; no secret belongs in client variables, source, artifacts or logs. Actual Provider cases, prices, total budget/window and attempt/public quotas need explicit owner authorization. Mock success does not prove real API or cloud readiness.

Use the intended project's Preview before Production where supported by its deployment history. Vercel documents that the first deployment of a new project is always Production; resolve that conflict explicitly before deploying a virgin project. Final Production requires the applicable approval and actual unauthenticated HTTPS workflow, reviewer isolation and persistence evidence. See [Vercel environments](https://vercel.com/docs/deployments/environments) and [environment variables](https://vercel.com/docs/environment-variables).

The public distribution is an independent sanitized snapshot with clean public history. Private course originals are omitted because they contain personal identifiers; deleting them only from the latest internal tree would leave earlier copies reachable. Preserve the internal originals/history privately and publish a privacy-safe reference summary instead. The reference roles were: Product guidance for scope/specification; Multi-Agent guidance for Coordinator-led role separation and handoffs; UI guidance as a resource catalogue rather than automatic design approval; and Project Planning for course context, dual-Agent questions and proposed evaluation hypotheses. Subsequent owner-approved specifications control delivery.

The public package retains required source, tests, synthetic fixtures, baseline inputs, lockfiles, migration/build scripts, configuration templates, working documentation and notices. It excludes secrets, real environment files, private databases/snapshots/exports, paid traces, account linkage, worktrees, dependencies and generated local output. HuaRun-owned contributions use MIT with HuaRun contributors attribution; original upstream and third-party asset terms remain separately preserved. Forks do not inherit credentials, hosted infrastructure or genuine human policy decisions.

A final delivery receipt must record the accepted internal application SHA, public snapshot SHA, relevant tag, content mapping/manifest and actual deployed build identity/URL. A clean snapshot has a different SHA; do not claim identical commits. Scan every reachable public object and retained embedded archive for private material, then verify the exact public tree from a fresh clone. Upload only the selected destination/branch/tag non-destructively under the owner's completion-conditioned authorization. This draft records no completed upload or deployment.

## Specification identity

The following hashes identify the approved internal source documents used to prepare the public summary. They are provenance references, not promises that private internal documents are included verbatim or that a transformed public summary has the same hash.

| Source specification | SHA-256 |
| --- | --- |
| v0.3.0 final-feature release, draft-1 | `2ee5f68c8a2e536de229bacd9ee4a90cfa18f0614dfe97b2d88fe29ec4527949` |
| v0.3.0 age-scope clarification | `8d1856b23cffc18c81c4ad4fd2d11200df498aa8943fb4608e202f47856f05cd` |
| v0.3.0 final-delivery addendum, draft-1 | `92c2dc53958365becb685c9a3eb685d3940aa85a2456b41b068dc1ce8a475fdd` |
| v0.2.0 User Agent, English draft-2 | `6b5064e4098ae460b590ff54654bd02a13ec68b04a30f4518cb4d52cc1af3759` |

The Coordinator records decisions and gates; Product maintains scope and organizes human review; Developer implements and self-checks; an independent Tester verifies fixed commits; Git Manager preserves identity and performs authorized integration/publication. No role substitutes a fixture approval for genuine human policy review or accepts its own implementation as independent QA.
