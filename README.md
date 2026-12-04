# HuaRun

HuaRun is an FTEC5660 project for overseas employment planning and policy review. The User Agent turns confirmed profile facts into pathway recommendations and comparisons using deterministic rules. The Policy workbench keeps source captures, proposal evidence, human decisions, validation, and publication separate. A public course scenario demonstrates a fictional rule change in its own namespace.

## Run the keyless local demo

Use Node.js 24.22.3 and npm. From the repository root:

```sh
npm --prefix src ci
npm --prefix src run verify:baseline
npm --prefix src run demo
```

Open [the local home](http://127.0.0.1:3100/). Use `npm --prefix src run demo -- --port 3297` if port 3100 is in use. The command builds the app and runs it on loopback with Mock, a private SQLite store, and the checked-in synthetic profile cases. It prints a path to the freshly generated reviewer passphrase, which is stored in a private ignored file. Read that file locally when signing in. Restarting the demo command creates a new isolated runtime. Stop the foreground server with Ctrl+C.

1. Choose **Start planning**, then **Load synthetic example**. Send the prepared age message, accept the proposed fact, and continue. Answer the funding follow-up with `I have saved USD 30,000 as my available funds.`, accept the suggestion, and continue to two recommendations. Select both pathways and compare the modeled conditions and evidence. Mark the task complete after viewing the results or comparison.
2. Open **Policy review** and sign in. Select **Synthetic course scenario** in Review scope, then **Initialize course scenario**. In the **Course scenario** page, screen the age-26 profile against the pinned baseline. Its modeled Singapore age range is 18–25.
3. In Policy review, load **Singapore age threshold**. Inspect the stored diff, analyze the change, review the exact evidence and record an approval with a reason. Run validation, inspect its result, then confirm **Publish validated version**.
4. Back in the course scenario, choose the latest demo version and recalculate the same profile. Compare the pinned results. The fictional upper bound changes from 25 to 30. Age 26 changes outcome and the age-24 control does not. Restore the first synthetic version via Policy review to repeat the demo.
5. Under **Research export**, select the recorded anonymous task and policy proposal and download JSON. The export contains recorded activity and review decisions without transcripts, profiles or source text.

Mock proposals and screens are labeled. This demo uses synthetic inputs and unreviewed baseline replay and does not create genuine policy authority. Rule checks are planning information, and modeled matches do not guarantee eligibility or approval. A User Agent session can continue with an unknown age. When a particular policy has an age condition, that condition applies only to its own pathway.

## Application and data

- **Fastify + TypeScript** serve same-origin API endpoints and the bundled **Vite** client. The Safari home leads to the Assistant, which retains the original Foundation workbench and direct refreshable pages.
- **DeepSeek or Mock** handles language interpretation through one provider interface. The backend validates tool calls, confirms facts, and applies the fixed adapters. The typed Policy workflow uses the same provider boundary and a separate prompt.
- **SQLite/libSQL** stores profiles, work claims, scenario versions, review records, and experiment events. Published rules pin exact evidence and a version; the Assistant can explicitly switch to latest reviewed rules and rerun. Policy access requires a separate reviewer session.
- The [run-abroad source](https://github.com/RadishXN/run-abroad) under [the baseline directory](baselines/run-abroad/) is pinned to commit `29ce96e5cbf0f702e697bf7381fd7d3244fd7194`. Its 24 source files, source archive and Git bundle remain immutable. The local adapter keeps the original module distinctions. The upstream MIT notice and Safari asset credits are linked from `/credits`. See [asset inventory](docs/asset-credits.md).

## Configured server and real verification

The default configuration uses published-only rules and fails closed when there is no compatible reviewed release. Use [the server-only environment template](src/.env.example) to configure an explicit private environment file, then run from the project root:

```sh
npm --prefix src run build
cd src
node --env-file=/path/to/private/huarun.env dist/server/server/index.js
```

Set `APP_ORIGIN` to the exact browser origin, and set `PORT` to the local listener port. To create a reviewer identity for a configured server, generate a unique passphrase and keep it in a password manager. From `src/`, run `node --import tsx scripts/reviewer-verifier.ts` in a private terminal and provide that passphrase when asked. Set its verifier as `REVIEWER_PASSWORD_VERIFIER` and independently generate a long random `REVIEWER_SESSION_SIGNING_SECRET`. Keep both in the private server environment. Reviewer login at `/policy` registers the five candidate sources, captures or imports original policy text, and binds definite evidence for at least two destinations before the first genuine publication. Approval, validation and publication are explicit actions with separate records. Without evidence for all modeled rules, leave the pathway at catalogue scope.

For owner-authorized local provider verification, see [Real model and hosting verification](docs/OPERATIONS.md). The when-authorized local procedure runs one locked synthetic screening and one synthetic policy analysis under disjoint, durable budget reservations. The procedure requires configured DeepSeek credentials, approved price settings, a unique approved budget ID, and an approved time and attempt boundary. Production/Preview secrets and public traffic budgets are a separate operation. Keys or reviewer credentials must never be embedded in client code or passed via command-line values.

## Checks and documents

```sh
npm --prefix src run typecheck
npm --prefix src test
npm --prefix src run build
npm --prefix src run test:hosting-artifact
```

For browser checks, start a fresh local demo and use an isolated runner with `E2E_BASE_URL` set to its origin and `E2E_POLICY_PASSWORD_FILE` set to the generated passphrase file path. Run `npm --prefix src run test:e2e`. Playwright must have access to Chromium or Chrome. The protected Policy browser flow runs when the fixture passphrase file is available.

- [Public engineering guide](docs/public/guide.md) for architecture, workflow, data and release boundaries.
- [Interface design](docs/DESIGN.md), [Operations](docs/OPERATIONS.md), and [Asset credits](docs/asset-credits.md).

## Import into Vercel

Import this repository and use the repository root (`.`) as **Root Directory**, with **Other** as the framework preset. The checked-in `vercel.json` supplies these settings:

| Setting | Value |
| --- | --- |
| Node.js | 24.x |
| Install Command | `npm --prefix src ci` |
| Build Command | `npm --prefix src run build` |
| Output Directory | `src/dist/client` |

The same configuration routes `/api/v1/*` and `/health/*` to the compiled Fastify handler before the static pages. Set the exact HTTPS `APP_ORIGIN` and server-only managed libSQL/reviewer configuration described in [Operations](docs/OPERATIONS.md). Preview and Production need their own database namespaces and secrets. Keep paid-provider controls disabled until their operating budget is authorized. The keyless local demo above remains available without those services.

This repository upload prepares source for import; it does not certify a deployed instance, managed persistence or genuine reviewed policy authority.

## License

HuaRun-owned source code is available under the [MIT License](LICENSE), copyright © 2026 HuaRun contributors. The fixed run-abroad materials retain [their original notice](src/THIRD_PARTY_LICENSES.txt). Fonts, third-party libraries and the supplied photographs and films have the separate terms documented in [asset credits](docs/asset-credits.md).
