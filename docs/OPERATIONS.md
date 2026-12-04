# HuaRun operations

## Local development and review

The [keyless demo](../README.md#run-the-keyless-local-demo) runs an isolated loopback Mock instance with private credentials generated for that run. It uses no application secrets, managed storage or external AI service. Build output goes to `src/dist/`; local demo state is under `src/.runtime/`. The demo reviewer may initialize the course namespace and use the explicit synthetic sample. The genuine namespace starts without published authority.

A configured instance reads variables supplied by the process. Use a protected `node --env-file=/path/to/private/huarun.env` invocation or server-host environment configuration. A template with names and safe defaults is in [`src/.env.example`](../src/.env.example). Keep secret files outside client/public/dist, set restrictive permissions, and supply reviewer and DeepSeek credentials only to the backend. The user must authorize any spending window and quotas separately.

## Owner-authorized local model verification

The F03-C verification budget is for one synthetic User Agent screening and one synthetic Policy Agent analysis. The isolated checks have disjoint ceilings of CNY 0.75 and seven HTTP attempts for User Agent, and CNY 0.25 and one HTTP attempt for Policy Agent. Failed, uncertain and interrupted requests count under those ceilings. Use one stable authorized run ID and one persistent private database directory for each check; keep both on retry. Do not start a fresh run to replace consumed capacity. Pause after this exact run pair and preserve the returned status, used reservations, model, fixture and candidate SHA as separate evidence.

Both checks require an actual DeepSeek Key, approved server-side input/output unit prices in CNY per million tokens, `LIVE_PRICING_VERSION`, and explicit `LIVE_SMOKE_ENABLED=true` plus `LIVE_API_USER_APPROVED=true`. Set `LLM_PROVIDER=deepseek` and the approved `LLM_MODEL`. Rate limits or insufficient credit can prevent successful verification. Keep model logs minimal and preserve unknown usage independently from conservative reservations. Neither command starts an HTTP listener.

- User Agent: use the existing UA04 environment keys (`UA04_REAL_ENABLED`, `UA04_REAL_USER_APPROVED`, `UA04_REAL_RUN_ID`, `UA04_REAL_RUNTIME_DIR`, `UA04_REAL_CURRENCY`, `UA04_REAL_BUDGET_AMOUNT`, `UA04_REAL_MAX_ATTEMPTS`, `UA04_REAL_FIXTURES_SHA256`). Use CNY and the above sublimits. Obtain the fixture hash offline with `node --import tsx scripts/user-agent-live-smoke.ts --manifest` from `src/`. With that directory current, run `node --env-file=/path/to/private/user-check.env --import tsx scripts/user-agent-live-smoke.ts --screen-only`. The command confirms the checked-in final synthetic fixture and approved text, exercises real model tool calling, screening/evidence and comparison without sending unrelated conversation content, and reports stored results and the attempt ledger. Keep `PUBLIC_LIVE_ENABLED=false`, managed database variables empty, and reviewed/public traffic separate.
- Policy Agent: supply `F03_POLICY_REAL_ENABLED=true`, `F03_POLICY_REAL_RUN_ID`, `F03_POLICY_REAL_RUNTIME_DIR`, and the approved UTC period via `PUBLIC_LIVE_WINDOW_START` and `PUBLIC_LIVE_WINDOW_END`. From `src/`, run `node --env-file=/path/to/private/policy-check.env --import tsx scripts/policy-live-smoke.ts`. This injection-only runner uses its own durable local libSQL file and a one-attempt reservation. It prepares the labeled synthetic before-context, submits the approved synthetic change through the authenticated route, and validates the returned proposal. It leaves the proposal pending human review. The only seed publication is the original synthetic demo baseline.

The checks do not approve genuine policy changes or establish cloud readiness. Run them under separate execution logs, with actual spend and attempt totals confined to the approved plan. A server using development/mock defaults performs zero paid requests.

## Genuine reviewed authority

The public Assistant runs with `DATA_MODE=published_only` and requires a genuine reviewed active package. Candidate-source registration does not establish authority. A reviewer must capture or import original evidence with its provenance, bind every modeled rule for at least two destinations, and record a human decision, successful backend validation and a separate publication. Choose **Prepare first genuine publication** in Policy review after evidence is present. Use the existing exact-version and snapshot checks.

Sweden's candidate source is the [Swedish Migration Agency](https://www.migrationsverket.se/en/you-want-to-apply/work/employee-or-self-employed/employees.html). In reviewed scope, the modeled rule consumes the user's confirmed statement that both parties signed the employment agreement for work in Sweden. A generic offer is insufficient. Verify the signed original, passport, salary, terms, insurance and occupations independently. Selecting the rule for an initial proposal does not assert those remaining requirements or guarantee approval.

## Vercel artifact and external setup

Use the repository root as the Vercel Root Directory, Node 24, `npm --prefix src ci`, `npm --prefix src run build`, and `src/dist/client` as the static output. The checked-in Vercel routing passes `/api/v1/*` and `/health/*` to the compiled Fastify handler before static pages. Static routes are same-origin and can refresh directly.

Provision the intended managed libSQL database separately for each environment and set server-only `DATABASE_URL`, `DATABASE_AUTH_TOKEN` and `DATABASE_NAMESPACE` (use a `preview-` or `production-` prefix according to the host environment). Also set the exact public HTTPS `APP_ORIGIN` and independent reviewer verifier and signing secret. Store identity migrations can be exercised with `node --env-file=/path/to/private/hosting.env --import tsx scripts/migrate.ts` from `src/`. Profiles, snapshots, rule packages and shared budgets use durable storage; function-local files are not the authority.

The Vercel Turso integration can supply `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. HuaRun uses that pair when the explicit `DATABASE_URL` and `DATABASE_AUTH_TOKEN` are both empty or unset. The same namespace and connection requirements apply.

For funded public User Agent operation, set the separately approved ID, budget amount/currency, UTC open/close window, total attempts and per-owner attempts via the `PUBLIC_LIVE_*` environment settings. `POLICY_LIVE_ENABLED` and the explicit allowed `POLICY_LIVE_NAMESPACES` are additional Policy permissions. Leave all spending controls off until authorized and configured. No public live mode is necessary for the local demo.

Use the intended project's Preview first, then confirm normal browser auth, concurrent requests across distinct instances, durable persisted jobs, API behavior, public access scope and version identity. A virgin Vercel project may require a separate owner decision about first deployment. Production still has a separate authorization. A passing local artifact check never establishes managed database, Preview or Production behavior.
