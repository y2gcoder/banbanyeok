import { test as base, type Route } from "@playwright/test";

export const PRODUCTION_ORIGIN = "https://banbanyeok.app";
export const LOCAL_ORIGIN = `http://127.0.0.1:${Number(process.env.E2E_WEB_PORT ?? 3100)}`;

export const test = base.extend({
  context: async ({ context, request }, use) => {
    let finishing = false;
    const inFlight = new Set<Promise<void>>();
    const forward = async (route: Route) => {
      const original = route.request();
      const { pathname, search } = new URL(original.url());
      const response = await request.fetch(`${LOCAL_ORIGIN}${pathname}${search}`, {
        method: original.method(),
        headers: original.headers(),
        data: original.postDataBuffer() ?? undefined,
        maxRedirects: 0,
      });
      try {
        await route.fulfill({ response });
      } finally {
        await response.dispose();
      }
    };
    // 브라우저에는 정식 출처를 보이고, 응답은 전부 이 실행의 로컬 빌드에서 받는다.
    await context.route(
      (url) => url.origin === PRODUCTION_ORIGIN,
      (route) => {
        if (finishing) return route.abort();
        const pending = forward(route);
        inFlight.add(pending);
        return pending.finally(() => inFlight.delete(pending));
      },
    );
    await context.route(
      (url) => url.hostname.endsWith(".posthog.com"),
      (route) => route.abort(),
    );
    await use(context);
    // Next의 백그라운드 prefetch가 끝나기 전에 요청 컨텍스트가 닫히면 응답을 잃는다.
    finishing = true;
    await Promise.allSettled(inFlight);
  },
});
