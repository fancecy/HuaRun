import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import inject from "light-my-request";

// This smoke never listens on a port or connects to a managed service.
const dir = mkdtempSync(join(tmpdir(), "huarun-built-hosting-"));
const origin = "http://127.0.0.1:3100";
Object.assign(process.env, {
  VERCEL: "0",
  APP_ENV: "test",
  APP_ORIGIN: origin,
  LLM_PROVIDER: "mock",
  LIVE_SMOKE_ENABLED: "false",
  LIVE_API_USER_APPROVED: "false",
  PUBLIC_LIVE_ENABLED: "false",
  LLM_API_KEY: "",
  DATA_MODE: "published_only",
  ENABLE_BASELINE_REPLAY: "false",
  DATABASE_URL: pathToFileURL(join(dir, "artifact.db")).href,
  DATABASE_NAMESPACE: "built-artifact",
  DATABASE_AUTH_TOKEN: "",
  RULE_REGISTRY_DIR: "",
});
try {
  const { default: handler } = await import("../../api/handler.mjs");
  const vercel = JSON.parse(
    readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"),
  );
  assert.equal(vercel.outputDirectory, "src/dist/client");
  const [apiRewrite, healthRewrite] = vercel.rewrites;
  assert.deepEqual(apiRewrite, {
    source: "/api/v1/([^/]+(?:/[^/]+)*)?",
    destination: "/api/handler?__huarun_route=api/v1/$1",
  });
  assert.deepEqual(healthRewrite, {
    source: "/health/([^/]+(?:/[^/]+)*)?",
    destination: "/api/handler?__huarun_route=health/$1",
  });
  assert.ok(vercel.functions["api/handler.mjs"].maxDuration > 30);
  const health = await inject(handler, {
    url: healthRewrite.destination.replace("$1", "live"),
  });
  assert.equal(health.statusCode, 200, health.body);
  assert.equal(health.json().data.status, "live");
  assert.match(health.json().data.runtime_node_version, /^v24\./);
  assert.match(health.json().meta.code_sha, /^[a-f0-9]{40}$/);
  const config = await inject(handler, { url: "/api/v1/config" });
  assert.equal(config.statusCode, 200, config.body);
  assert.equal(config.json().data.durable_execution, true);
  const releaseUrl = apiRewrite.destination.replace("$1", "releases/active");
  const release = await inject(handler, { url: releaseUrl });
  assert.equal(release.statusCode, 409, release.body);
  assert.equal(release.json().error.code, "NO_PUBLISHED_RELEASE");
  assert.equal(release.headers["cache-control"], "no-store");
  for (const query of ["route=releases%2Factive", "unexpected=true"]) {
    const invalid = await inject(handler, { url: `${releaseUrl}&${query}` });
    assert.equal(invalid.statusCode, 422, invalid.body);
    assert.equal(invalid.json().error.code, "VALIDATION_ERROR");
  }
  const catalogue = await inject(handler, {
    url:
      apiRewrite.destination.replace("$1", "pathways") + "&module=hk&limit=1",
  });
  assert.equal(catalogue.statusCode, 200, catalogue.body);
  assert.equal(catalogue.json().data.items.length, 1);
  assert.equal(catalogue.json().data.items[0].module, "hk");
  const absent = await inject(handler, {
    url: "/api/handler?__huarun_route=api/v1/not-found",
  });
  assert.equal(absent.statusCode, 404);
  assert.match(absent.headers["content-type"], /application\/json/);
  const created = await inject(handler, {
    method: "POST",
    url: "/api/handler?__huarun_route=api/v1/sessions",
    headers: { origin },
    payload: { workflow: "user_agent" },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.headers["cache-control"], "no-store");
  const s = created.json().data;
  const cookie = (created.headers["set-cookie"] ?? "")
    .toString()
    .split(";", 1)[0];
  const got = await inject(handler, {
    url: `/api/handler?__huarun_route=api/v1/sessions/${s.session_id}`,
    headers: { cookie },
  });
  assert.equal(got.statusCode, 200, got.body);
  assert.equal(got.json().data.session_id, s.session_id);
  const assetManifest = JSON.parse(
    readFileSync(
      new URL("../dist/client/.vite/manifest.json", import.meta.url),
      "utf8",
    ),
  );
  for (const [page, entry] of [
    ["assistant", "assistant"],
    ["policy", "policy"],
    ["credits", "credits"],
  ]) {
    assert.ok(
      vercel.rewrites.some(
        (rewrite) =>
          rewrite.source === "/" + page &&
          rewrite.destination === "/" + page + ".html",
      ),
    );
    if (page !== "credits")
      assert.match(
        assetManifest[page + ".html"].file,
        new RegExp("^assets/" + entry + "-"),
      );
    const html = readFileSync(
      new URL("../dist/client/" + page + ".html", import.meta.url),
      "utf8",
    );
    assert.ok(!html.includes("llm_api_key"));
    if (page === "credits") assert.match(html, /\/assets\/.+\.css/);
  }
  const assetManifestUrl = new URL(
    "../dist/client/assets/source-manifest.json",
    import.meta.url,
  );
  const localAssets = JSON.parse(readFileSync(assetManifestUrl, "utf8"));
  assert.equal(localAssets.schema, "huarun-asset-provenance-1");
  assert.equal(localAssets.assets.length, 14);
  for (const asset of localAssets.assets) {
    assert.match(asset.path, /^\/assets\/(?:media|fonts)\/[a-z0-9.-]+$/);
    const binary = readFileSync(
      new URL("../dist/client" + asset.path, import.meta.url),
    );
    assert.equal(binary.length, asset.bytes);
    assert.equal(
      createHash("sha256").update(binary).digest("hex"),
      asset.sha256,
    );
    assert.ok(asset.distribution || asset.license_notice);
    assert.ok(
      !Object.hasOwn(asset, "original") && !Object.hasOwn(asset, "requested"),
    );
  }
  assert.equal(assetManifest["demo.html"], undefined);
  assert.equal(
    existsSync(new URL("../dist/client/course-demo.html", import.meta.url)),
    false,
  );
  assert.ok(
    !Object.keys(assetManifest).some((key) => key.startsWith("course-demo.")),
  );
  for (const source of ["/course-demo", "/course-demo/", "/course-demo.html"]) {
    assert.ok(
      vercel.redirects.some(
        (item) => item.source === source && item.destination === "/assistant",
      ),
    );
    assert.ok(!vercel.rewrites.some((item) => item.source === source));
  }
  const review = await inject(handler, {
    url: "/api/v1/internal/policy/experiment/selection",
  });
  assert.equal(review.statusCode, 401);
  const course = await inject(handler, { url: "/api/v1/course-demo" });
  assert.equal(course.json().data.ready, false);
  console.log(
    "Built Fastify served owned state, strict reviewer access and separate demo state; Vite routes and manifest verified.",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
