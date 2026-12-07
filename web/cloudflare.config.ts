import { createRequire } from "node:module";
import { bindings, defineConfig, defineWorker } from "cf/config";

const config: typeof import("./wrangler.json") = createRequire(import.meta.url)("./wrangler.json");

export default defineConfig({
  worker: defineWorker({
    name: config.name,
    entrypoint: "./worker.ts",
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    workersDev: config.workers_dev,
    previewUrls: config.preview_urls,
    observability: config.observability,
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: config.assets.run_worker_first,
    },
    env: {
      ASSETS: bindings.assets(),
      API_ORIGIN: bindings.text(process.env.API_ORIGIN ?? ""),
      CANONICAL_HOST: bindings.text(process.env.SITE_DOMAIN ?? ""),
      CF_VERSION_METADATA: bindings.versionMetadata(),
      PROXY_SHARED_SECRET: bindings.secret(),
    },
  }),
});
