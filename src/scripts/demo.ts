import { spawn, spawnSync } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    port: { type: "string", default: "3100" },
    "published-only": { type: "boolean", default: false },
    "catalogue-references": { type: "boolean", default: false },
  },
});
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("Choose a local port between 1024 and 65535.");
if (values["catalogue-references"] && !values["published-only"])
  throw new Error("Catalogue references require --published-only.");

const privateRoot = path.resolve(".runtime");
mkdirSync(privateRoot, { recursive: true, mode: 0o700 });
const runDir = mkdtempSync(path.join(privateRoot, "demo-"));
const replay = path.join(runDir, "replay.json");
if (!values["published-only"]) {
  const prepared = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/prepare-assistant-demo.ts", replay],
    { stdio: "ignore" },
  );
  if (prepared.status !== 0)
    throw new Error("Could not prepare the synthetic profile fixtures.");
}

const password = randomBytes(24).toString("base64url");
const salt = randomBytes(16);
const passphraseFile = path.join(runDir, "reviewer-passphrase.txt");
writeFileSync(passphraseFile, password + "\n", { mode: 0o600, flag: "wx" });
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["dist/server/server/index.js"], {
  stdio: "inherit",
  env: {
    NODE_ENV: "development",
    APP_ENV: "test",
    APP_ORIGIN: origin,
    PORT: String(port),
    RUNTIME_DATA_DIR: path.join(runDir, "data"),
    DATA_MODE: values["published-only"] ? "published_only" : "baseline_replay",
    PUBLIC_CATALOGUE_RECOMMENDATIONS: String(values["catalogue-references"]),
    ENABLE_BASELINE_REPLAY: values["published-only"] ? "false" : "true",
    ...(values["published-only"] ? {} : { RULE_REPLAY_FIXTURES_FILE: replay }),
    LLM_PROVIDER: "mock",
    LLM_API_KEY: "",
    LIVE_SMOKE_ENABLED: "false",
    LIVE_API_USER_APPROVED: "false",
    PUBLIC_LIVE_ENABLED: "false",
    POLICY_LIVE_ENABLED: "false",
    REVIEWER_PASSWORD_VERIFIER: `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 64).toString("hex")}`,
    REVIEWER_SESSION_SIGNING_SECRET: randomBytes(32).toString("hex"),
  },
});
console.log(
  `User Agent: ${origin}/assistant\nPolicy review: ${origin}/policy\nCourse scenario: ${origin}/course-demo`,
);
console.log(
  `Open this private local file for the generated reviewer passphrase: ${passphraseFile}`,
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
