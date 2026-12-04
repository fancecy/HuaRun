import { randomUUID } from "node:crypto";
import { createApp } from "../src/dist/server/server/app.js";
import { loadConfig } from "../src/dist/server/server/config.js";

let ready;
function instance() {
  ready ??= createApp(loadConfig(), undefined, { serveStatic: false })
    .then(async ({ app }) => {
      await app.ready();
      return app;
    })
    .catch((error) => {
      ready = undefined;
      throw error;
    });
  return ready;
}

export default async function handle(request, response) {
  const url = new URL(request.url, "http://huarun.internal");
  if (url.pathname === "/api/handler" || url.pathname === "/api/handler.mjs") {
    const route = url.searchParams.get("__huarun_route");
    if (
      !route ||
      !/^(?:api\/v1|health)(?:\/[a-zA-Z0-9._:-]*)*$/.test(route) ||
      route.split("/").some((part) => part === "." || part === "..")
    ) {
      response.writeHead(404, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      response.end(JSON.stringify({ error: { code: "NOT_FOUND" } }));
      return;
    }
    url.pathname = "/" + route;
  }
  url.searchParams.delete("__huarun_route");
  request.url = url.pathname + url.search;
  try {
    const app = await instance();
    await new Promise((resolve) => {
      const finished = () => {
        response.off("finish", finished);
        response.off("close", finished);
        resolve();
      };
      response.once("finish", finished);
      response.once("close", finished);
      app.server.emit("request", request, response);
    });
  } catch {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    const requestId = randomUUID();
    response.writeHead(503, {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-request-id": requestId,
    });
    response.end(
      JSON.stringify({
        error: { code: "APPLICATION_NOT_READY", retryable: true },
        meta: { request_id: requestId },
      }),
    );
  }
}
