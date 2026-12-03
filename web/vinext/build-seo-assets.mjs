import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const web = fileURLToPath(new URL("../", import.meta.url));
const output = join(web, ".vinext/seo-public");
const require = createRequire(import.meta.url);
const { resolveSitemap } = require("next/dist/build/webpack/loaders/metadata/resolve-route-data");
const server = await createServer({
  root: web,
  configFile: false,
  appType: "custom",
  server: { middlewareMode: true, hmr: false, ws: false },
  resolve: { alias: { "@": join(web, "src") } },
  oxc: { jsx: { runtime: "automatic" } },
});

try {
  const { default: sitemap } = await server.ssrLoadModule("/src/app/sitemap.ts");
  const { GET: siteImage } = await server.ssrLoadModule("/src/app/opengraph-image/route.tsx");
  const { GET: pairImage, generateStaticParams } = await server.ssrLoadModule(
    "/src/app/(seo)/meet/[pair]/opengraph-image/route.tsx",
  );
  const { siteUrl } = await server.ssrLoadModule("/src/lib/seo/site.ts");
  const pairs = generateStaticParams();
  await rm(output, { recursive: true, force: true });
  await cp(join(web, "public"), output, { recursive: true });
  await writeFile(join(output, "sitemap.xml"), resolveSitemap(await sitemap()));

  async function writeImage(path, response) {
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png")) {
      throw new Error(`OG 렌더 실패: ${path}`);
    }
    const file = join(output, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, new Uint8Array(await response.arrayBuffer()));
  }

  await writeImage("opengraph-image.png", await siteImage());
  const request = new Request(siteUrl());
  for (const params of pairs) {
    await writeImage(
      `meet/${params.pair}/opengraph-image.png`,
      await pairImage(request, { params: Promise.resolve(params) }),
    );
  }
  await writeFile(join(output, "_headers"), "/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n");
  process.stdout.write(`사이트맵과 정적 OG ${pairs.length + 1}장 생성\n`);
} finally {
  await server.close();
}
