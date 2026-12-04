import { loadConfig } from "./config.js";
import { createApp } from "./app.js";
const config = loadConfig();
const { app } = await createApp(config);
await app.listen({ host: "127.0.0.1", port: config.port });
console.log(
  `HuaRun local server ready on http://127.0.0.1:${config.port} (${config.provider}, ${config.dataMode})`,
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
