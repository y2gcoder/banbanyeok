import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { staticAssetsAdapter } from "@vinext/cloudflare/cache/static-assets-adapter";
import vinext from "vinext";
import { defineConfig } from "vite";
import { readSeoSources } from "./src/lib/seo/source-files.ts";

const { options: _options, ...cdn } = staticAssetsAdapter();
const seoModule = "virtual:banbanyeok-seo";

// /meet/<없는 조합>의 404도 같은 원본 SEO 목록을 쓴다. Worker는 빌드 머신의 파일을 읽지 않는다.
export default defineConfig({
  preview: { port: 8787 },
  publicDir: ".vinext/seo-public",
  resolve: {
    alias: {
      "@/lib/seo/load": fileURLToPath(new URL("./vinext/seo-load.ts", import.meta.url)),
      "@/lib/seo/worker-assets": fileURLToPath(new URL("./vinext/worker-assets.ts", import.meta.url)),
      // 기존 동적 OG와 픽셀을 맞추기 위해 ?v=가 사용하는 Next의 렌더러를 유지한다.
      "@vercel/og": fileURLToPath(
        new URL("./node_modules/next/dist/compiled/@vercel/og/index.edge.js", import.meta.url),
      ),
    },
  },
  plugins: [
    {
      name: "banbanyeok-seo-inputs",
      resolveId: (id) => (id === seoModule ? `\0${id}` : undefined),
      load(id) {
        if (id !== `\0${seoModule}`) return undefined;
        const { pairs, manifest } = readSeoSources();
        return (
          "export const pairs = " +
          JSON.stringify(pairs.toString("utf8")) +
          "; export const manifest = " +
          JSON.stringify(manifest) +
          ";"
        );
      },
    },
    vinext({ cache: { cdn }, prerender: { routes: "*" } }),
    cloudflare({ viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] } }),
  ],
});
