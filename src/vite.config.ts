import { quarantinedDocuments } from "./shared/source-document.js";
import quarantine from "./shared/source-quarantine.json";
import { defineConfig } from "vite";
import path from "node:path";
import { readFileSync } from "node:fs";

const navigation = readFileSync(
  new URL("./templates/workspace-navigation.html", import.meta.url),
  "utf8",
);

export default defineConfig({
  define: {
    __QUARANTINED_SOURCE_URLS__: JSON.stringify(
      quarantinedDocuments(quarantine),
    ),
  },
  appType: "mpa",
  root: "client",
  plugins: [
    {
      name: "huarun-workspace-entries",
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          return html.replace(
            /<!-- workspace-navigation (assistant|policy|credits|foundation) -->/,
            (_marker, page: string) => {
              const context =
                page === "foundation"
                  ? '<script>document.documentElement.toggleAttribute("data-workspace-embedded", window.parent !== window);</script>'
                  : "";
              const links = navigation.replace(
                `data-page="${page}"`,
                `aria-current="page"`,
              );
              return context + links;
            },
          );
        },
      },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url) {
            if (/^\/course-demo(?:\/|\.html)?(?=\?|$)/.test(request.url)) {
              response.writeHead(307, { Location: "/assistant" });
              response.end();
              return;
            }
            request.url = request.url.replace(
              /^\/(assistant|policy|credits)\/?(?=\?|$)/,
              "/$1.html",
            );
          }
          next();
        });
      },
    },
  ],
  build: {
    outDir: "../dist/client",
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      input: {
        home: path.resolve("client/index.html"),
        assistant: path.resolve("client/assistant.html"),
        workspace: path.resolve("client/workspace.html"),
        policy: path.resolve("client/policy.html"),
        credits: path.resolve("client/credits.html"),
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:3100",
      "/health": "http://127.0.0.1:3100",
    },
  },
});
