import { defineConfig } from "@playwright/test";
import fs from "node:fs";
const macChrome =
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
  (fs.existsSync(macChrome) ? macChrome : undefined);
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45000,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:3100",
    launchOptions: { executablePath },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run build && npm start",
        url: "http://127.0.0.1:3100/health/live",
        reuseExistingServer: false,
        env: {
          LLM_PROVIDER: "mock",
          LIVE_SMOKE_ENABLED: "false",
          APP_ENV: "test",
          DATA_MODE: "baseline_replay",
          ENABLE_BASELINE_REPLAY: "true",
          APP_ORIGIN: "http://127.0.0.1:3100",
          RUNTIME_DATA_DIR: ".runtime/e2e",
        },
        timeout: 60000,
      },
});
