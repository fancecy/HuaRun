import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { userAgentLiveCase } from "../shared/user-agent-live-fixtures.js";

const destination = process.argv[2];
if (!destination)
  throw new Error(
    "Provide an ignored local path for the synthetic replay fixture file.",
  );
const target = resolve(destination);
mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
writeFileSync(
  target,
  JSON.stringify({
    schema_version: "huarun-replay-fixtures-1",
    fixtures: userAgentLiveCase.profiles.map((profile, index) => ({
      fixture_id: `assistant-demo-state-${index + 1}`,
      profile,
    })),
  }),
  { mode: 0o600 },
);
console.log(target);
