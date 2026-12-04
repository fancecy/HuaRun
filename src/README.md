# HuaRun application

The [repository README](../README.md) contains the supported clean-clone startup and walkthrough. Use Node.js 24.22.3. With this directory current:

```sh
npm ci
npm run verify:baseline
npm run demo
```

The demo builds and starts the bundled client and backend with local Mock, an isolated SQLite store and supplied synthetic cases. The generated reviewer passphrase lives in a private ignored file whose location the demo prints. The app serves `/assistant`, `/workspace.html`, `/policy`, `/course-demo` and `/credits` directly. Live credentials and a genuine reviewed release are separate prerequisites for public real mode.

Run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:hosting-artifact` to check the application. Browser tests use a running isolated demo when `E2E_BASE_URL` is set. Provide `E2E_POLICY_PASSWORD_FILE` for the protected Policy browser case.

- `client/` is the Vite UI and local Safari assets.
- `server/` contains Fastify, the Provider and agent orchestration, deterministic adapters, durable storage and policy services.
- `shared/` contains structured request, profile and fixture contracts.
- `scripts/` contains upstream preparation, migration, dev/demo startup and the opt-in model checks.
- `tests/` exercises native parity, privacy, user and policy flows, persistence and the real browser interface.

See [operations](../docs/OPERATIONS.md) for private environment configuration, offline verification and hosted prerequisites. Use an explicit `node --env-file=/path/to/private/huarun.env dist/server/server/index.js` for a configured local server. Default startup does not load environment files implicitly.

See also the [public engineering guide](../docs/public/guide.md) for workflow, data and acceptance boundaries.
