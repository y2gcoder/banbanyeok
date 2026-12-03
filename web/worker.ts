import handler from "vinext/server/fetch-handler";
import { analyticsConfig } from "./src/lib/analytics/config";
import { canonicalRedirect } from "./src/lib/proxy/canonical";
import { proxyApiRequest } from "./src/lib/proxy/proxy";
import { securityHeaders } from "./src/lib/security/headers";
import { isHttpsCanonicalSite, isIndexableSite } from "./src/lib/seo/site";
import { publicKakaoJsKey } from "./src/lib/share/kakao";

const analytics = analyticsConfig({
  key: process.env.NEXT_PUBLIC_POSTHOG_KEY,
  host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
});

function stamp(response: Response, version: string | undefined, asset: boolean): Response {
  const headers = new Headers(response.headers);
  if (version) headers.set("X-Banbanyeok-Worker-Version", version);
  if (asset) {
    for (const { key, value } of securityHeaders({
      production: true,
      posthogHost: analytics?.host,
      kakaoShare: publicKakaoJsKey() !== null,
      hsts: isHttpsCanonicalSite(),
    }))
      headers.set(key, value);
    if (!isIndexableSite()) headers.set("X-Robots-Tag", "noindex");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const IMMUTABLE = "public, max-age=31536000, immutable";

// 해시가 든 프레임워크 파일은 있으면 1년 캐시하고, 없으면(전환·롤백 사이의 옛 탭) 브라우저가 404를 기억하지 않게 한다.
// 정적 자산 `_headers`는 상태를 가리지 않고 404에도 붙으므로 Worker가 응답 상태를 보고 정한다.
async function frameworkAsset(request: Request, env: Cloudflare.Env): Promise<Response> {
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", response.ok || response.status === 304 ? IMMUTABLE : "no-store");
  const version = env.CF_VERSION_METADATA?.id;
  if (version) headers.set("X-Banbanyeok-Worker-Version", version);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext): Promise<Response> {
    const asset = new URL(request.url);
    if (/^\/(?:[^/]+\/)?_next\/static\//.test(asset.pathname)) return frameworkAsset(request, env);
    const redirect = canonicalRedirect(request, env.CANONICAL_HOST);
    if (redirect) return redirect;
    if (
      asset.pathname === "/sitemap.xml" ||
      asset.pathname === "/opengraph-image" ||
      /^\/meet\/[^/]+\/opengraph-image$/.test(asset.pathname)
    ) {
      if (asset.pathname !== "/sitemap.xml") asset.pathname += ".png";
      // ASSETS는 요청을 받은 Worker 버전에 속한 파일을 쓴다.
      return stamp(await env.ASSETS.fetch(new Request(asset, request)), env.CF_VERSION_METADATA?.id, true);
    }
    const proxy = await proxyApiRequest(request, {
      origin: env.API_ORIGIN,
      secret: env.PROXY_SHARED_SECRET,
      fetchImpl: (upstream) => fetch(upstream),
    });
    if (proxy) return asset.pathname === "/api/healthz" ? stamp(proxy, env.CF_VERSION_METADATA?.id, false) : proxy;
    const response = await handler.fetch(request, env, ctx);
    const version = env.CF_VERSION_METADATA?.id;
    const contentType = response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
    return version && (contentType === "text/html" || contentType === "image/png")
      ? stamp(response, version, false)
      : response;
  },
};
