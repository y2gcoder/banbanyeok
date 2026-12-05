import { defineConfig, devices } from "@playwright/test";
import { PRODUCTION_ORIGIN } from "./e2e-analytics/analytics-fixture";
import { mockWebServers } from "./playwright.mock";

/**
 * 통계를 **켠** 빌드의 e2e: 동의(옵트인)·거부·철회·DNT/GPC와 실제 전송 내용. 카카오톡 공유 API도 켠다(kakao-share.spec.ts). 가짜 키·EU 호스트로 빌드하고, PostHog로 가는 요청은
 * 브라우저에서 가로채 검사한다(외부로 나가지 않는다). 키는 빌드 때 박히므로 기본 e2e(키 없는 빌드) 뒤에 이어서 다시 빌드한다:
 * `pnpm e2e`가 둘을 차례로 돌리고(CI 포함), 이것만 돌리려면 `pnpm e2e:analytics`. 같은 Worker 빌드 디렉터리를 쓰므로 동시에 돌리지 않는다.
 */
export default defineConfig({
  testDir: "e2e-analytics",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "playwright-report-analytics" }]]
    : "list",
  use: { baseURL: PRODUCTION_ORIGIN, locale: "ko-KR", trace: "retain-on-failure" },
  projects: [
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    {
      name: "desktop-chrome",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /enabled\.spec\.ts$/,
      grep: /@traffic-exclusion/,
    },
    // E2E_WEBKIT=1일 때만: 줄바꿈 spec 하나를 WebKit(Playwright 내장)에서도 돌린다. 기본 모의 E2E의 WebKit 프로젝트와 별도로 실행한다.
    ...(process.env.E2E_WEBKIT
      ? [{ name: "mobile-safari", testMatch: /open-paren\.spec\.ts/, use: { ...devices["iPhone 15"] } }]
      : []),
  ],
  // 가짜 공개 키로 빌드하고 PostHog 전송과 카카오 SDK 요청은 브라우저에서 가로챈다.
  webServer: mockWebServers(PRODUCTION_ORIGIN, {
    NEXT_PUBLIC_POSTHOG_KEY: "phc_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
    NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
    NEXT_PUBLIC_KAKAO_JS_KEY: "a".repeat(32),
  }),
});
