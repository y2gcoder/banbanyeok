import { defineConfig, devices } from "@playwright/test";
import { LOCAL_ORIGIN, mockWebServers } from "./playwright.mock";

/**
 * 모바일 뷰포트 e2e. 가짜 서버(mock/)와 배포용 vinext Worker 미리보기를 띄워 입력 → 결과 → 공유 링크 열기를 확인한다.
 * 포트는 E2E_WEB_PORT/E2E_MOCK_PORT로 바꿀 수 있다(다른 worktree와 동시 실행).
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: LOCAL_ORIGIN,
    locale: "ko-KR",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    // #177 역 목록 위 두 번째 누름은 입력 방식마다 이벤트가 달라(iOS WebKit 터치는 두 번째 탭도 click detail이 1) 마우스(Chromium·WebKit)와 iOS 터치에서도 본다.
    { name: "desktop-chrome", use: { ...devices["Desktop Chrome"] }, testMatch: /w177-station-pick\.spec\.ts$/ },
    { name: "desktop-webkit", use: { ...devices["Desktop Safari"] }, testMatch: /w177-station-pick\.spec\.ts$/ },
    { name: "iphone-webkit", use: { ...devices["iPhone 13"] }, testMatch: /w177-station-pick\.spec\.ts$/ },
  ],
  webServer: mockWebServers(LOCAL_ORIGIN),
});
