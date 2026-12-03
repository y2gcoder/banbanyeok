import { defineConfig, devices } from "@playwright/test";

/**
 * 실제 서버 대상 e2e. 가짜 서버 없이 이미 떠 있는 웹(→ 로컬 Ktor)에 붙는다. 서버·웹을 띄우는 것은 이 설정의 몫이 아니다.
 * 로컬: `mise run dev`를 띄운 뒤 `REAL_WEB_URL=http://127.0.0.1:$WEB_PORT pnpm e2e:real`(포트는 `bash scripts/dev.sh config`).
 */
export default defineConfig({
  testDir: "e2e-real",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.REAL_WEB_URL ?? "http://127.0.0.1:3000",
    locale: "ko-KR",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    {
      name: "desktop-webkit",
      testMatch: ["**/room-explicit-submit.spec.ts", "**/initial-room-input.spec.ts"],
      use: { ...devices["Desktop Safari"] },
    },
    // 앱 스크립트를 모두 보류하면 WebKit은 스트리밍된 결과를 그리지 않아 결과 화면의 수화 전 탭은 데스크톱 Chromium에서 본다.
    { name: "desktop-chrome", testMatch: ["**/result-decide.spec.ts"], use: { ...devices["Desktop Chrome"] } },
  ],
});
