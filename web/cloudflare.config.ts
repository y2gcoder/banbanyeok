import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "banbanyeok-web",
    entrypoint: "./worker.ts",
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    workersDev: true,
    previewUrls: false,
    observability: { enabled: true },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*"],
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
