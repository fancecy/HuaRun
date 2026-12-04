import { spawn } from "node:child_process";
const processes = ["dev:server", "dev:client"].map((task) =>
  spawn("npm", ["run", task], {
    stdio: "inherit",
    env: { ...process.env, LLM_PROVIDER: "mock", LIVE_SMOKE_ENABLED: "false" },
  }),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    for (const child of processes) child.kill(signal);
  });
for (const child of processes)
  child.on("exit", (code) => {
    if (code) for (const other of processes) other.kill("SIGTERM");
  });
