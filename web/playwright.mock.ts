import type { PlaywrightTestConfig } from "@playwright/test";

const webPort = Number(process.env.E2E_WEB_PORT ?? 3100);
const mockPort = Number(process.env.E2E_MOCK_PORT ?? 4010);
const apiOrigin = `http://127.0.0.1:${mockPort}`;
export const LOCAL_ORIGIN = `http://127.0.0.1:${webPort}`;

export function mockWebServers(siteUrl: string, publicEnv: Record<string, string> = {}) {
  return [
    {
      command: "node mock/main.ts",
      env: { MOCK_PORT: String(mockPort) },
      url: `${apiOrigin}/healthz`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // 서버 렌더링과 Worker의 /api 프록시가 같은 모의 API를 사용한다.
      command: `pnpm cf:build && pnpm cf:preview --ip 127.0.0.1 --port ${webPort} --inspector-port 0 --var API_ORIGIN:${apiOrigin}`,
      env: {
        API_ORIGIN: apiOrigin,
        SITE_URL: siteUrl,
        // 키 없는 빌드에서 통계가 완전히 꺼지고 외부 스크립트를 금지하는 CSP가 적용되는지 analytics.spec과 security.spec에서 확인한다.
        NEXT_PUBLIC_POSTHOG_KEY: "",
        NEXT_PUBLIC_POSTHOG_HOST: "",
        NEXT_PUBLIC_KAKAO_JS_KEY: "",
        ...publicEnv,
      },
      url: `${LOCAL_ORIGIN}/`,
      timeout: 240_000,
      reuseExistingServer: false,
    },
  ] satisfies PlaywrightTestConfig["webServer"];
}
