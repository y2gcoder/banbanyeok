import { expect, type Locator, type Page, test } from "@playwright/test";
import { holdAppScripts } from "./hold-app-scripts";

test("혼자 입력한 결과: 수화 전에 '이 역으로 정했어요'를 한 번 누르면 수화 뒤 사람별 길찾기가 열린다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  try {
    await page.goto("/result?v=1&o=k3a.ryf&m=f", { waitUntil: "commit" });
    const decide = page.getByRole("article").first().getByRole("button", { name: "이 역으로 정했어요" });
    await scripts.held;
    await expect(decide).toBeVisible();
    await (isMobile ? decide.tap() : decide.click());
    scripts.release();
    const routes = page.getByRole("link", { name: /→/ });
    await expect(routes).toHaveCount(2);
    await expect(routes.first()).toHaveAttribute("href", /^https:\/\/map\.kakao\.com\/link\/by\/traffic\//);
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 수화 전에 2위 카드의 '이 역으로 정했어요'를 누르면 수화 뒤 2위 역 길찾기가 열린다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  try {
    await page.goto("/result?v=1&o=k3a.ryf&m=f", { waitUntil: "commit" });
    await scripts.held;
    const second = page.locator("details").filter({ has: page.locator("summary", { hasText: /^2/ }) });
    const summary = second.locator("summary");
    await expect(summary).toBeVisible();
    const station = (await summary.locator("span.truncate").innerText()).trim();
    const topStation = (await page.getByRole("article").first().getByRole("heading").first().innerText()).trim();
    expect(station).not.toBe("");
    await (isMobile ? summary.tap() : summary.click());
    const decide = second.getByRole("button", { name: "이 역으로 정했어요" });
    await expect(decide).toBeVisible();
    await (isMobile ? decide.tap() : decide.click());
    scripts.release();
    const routes = page.getByRole("link", { name: /→/ });
    await expect(routes).toHaveCount(2);
    const destination = `${station.endsWith("역") ? station : `${station}역`},`;
    for (const href of await routes.evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""))) {
      const [, to] = decodeURIComponent(href.replace("https://map.kakao.com/link/by/traffic/", "")).split("/");
      expect(to, `1위(${topStation})가 아닌 2위 역으로 가야 한다`).toMatch(new RegExp(`^${destination}`));
    }
  } finally {
    scripts.release();
  }
});

const RESULT_URL = "/result?v=1&o=k3a.ryf&m=f";

async function earlyTap(isMobile: boolean | undefined, target: Locator) {
  await (isMobile ? target.tap() : target.click());
}

declare global {
  interface Window {
    earlyReplayed?: boolean;
    earlyClicks?: string[];
    replayClickCalls?: number;
  }
}

/**
 * 재생 종료 신호(`bby:early-clicks-replayed`)와 클릭 순서를 페이지 스크립트보다 먼저 심는다.
 * stepMs를 주면 재생의 한 틱을 늘려, 재생 도중에 실제 클릭을 넣을 틈을 만든다.
 */
async function watchEarlyReplay(page: Page, stepMs?: number) {
  await page.addInitScript((step) => {
    window.earlyClicks = [];
    window.replayClickCalls = 0;
    const nativeClick = HTMLElement.prototype.click;
    HTMLElement.prototype.click = function click() {
      if (this.hasAttribute("data-early-result-click")) window.replayClickCalls = (window.replayClickCalls ?? 0) + 1;
      nativeClick.call(this);
    };
    window.addEventListener("bby:early-clicks-replayed", () => {
      window.earlyReplayed = true;
    });
    window.addEventListener(
      "click",
      (event) => {
        const key = event.target instanceof Element ? event.target.closest("[data-early-result-click]") : null;
        if (key) window.earlyClicks?.push(`${key.getAttribute("data-early-result-click")}:${event.isTrusted}`);
      },
      true,
    );
    if (step) {
      const setTimeoutNow = window.setTimeout.bind(window);
      window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) =>
        setTimeoutNow(handler, delay === undefined ? step : delay, ...args)) as typeof window.setTimeout;
    }
  }, stepMs);
}

async function hydrationFinished(page: Page) {
  await page.waitForFunction(() => window.earlyReplayed === true);
}

test("혼자 입력한 결과: 수화 전에 '자세히'를 두 번 누르면 수화 뒤 닫혀 있다", async ({ page, baseURL, isMobile }) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page);
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(details).toBeVisible();
    await earlyTap(isMobile, details);
    await earlyTap(isMobile, details);
    scripts.release();
    await hydrationFinished(page);
    await expect(details).toHaveAttribute("aria-expanded", "false");
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 수화 전에 '자세히'를 세 번 누르면 수화 뒤 열려 있다", async ({ page, baseURL, isMobile }) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page);
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(details).toBeVisible();
    for (let i = 0; i < 3; i++) await earlyTap(isMobile, details);
    scripts.release();
    await hydrationFinished(page);
    await expect(details).toHaveAttribute("aria-expanded", "true");
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 수화 전에 '빨리 만나기'를 고른 뒤 '자세히'를 누르면 수화 뒤 둘 다 유지된다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page);
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const fast = page.getByRole("tab", { name: "빨리 만나기" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(fast).toBeVisible();
    await earlyTap(isMobile, fast);
    await earlyTap(isMobile, details);
    scripts.release();
    await hydrationFinished(page);
    await expect(fast).toHaveAttribute("aria-selected", "true");
    await expect(
      page
        .getByRole("article")
        .first()
        .getByRole("button", { name: /^자세히/ }),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(page).toHaveURL(/[?&]m=q(&|$)/);
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 수화 전에 '사다리로 정하기'를 누른 뒤 누른 탭은 대화상자 뒤에서 재생되지 않는다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page);
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const draw = page.getByRole("button", { name: /사다리로 정하고 보내기/ });
    const fast = page.getByRole("tab", { name: "빨리 만나기" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(draw).toBeVisible();
    await earlyTap(isMobile, draw);
    await earlyTap(isMobile, fast);
    await earlyTap(isMobile, details);
    scripts.release();
    await hydrationFinished(page);
    await expect(page.getByRole("dialog", { name: "사다리로 누구 쪽일지 뽑을까요?" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "공평하게", includeHidden: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page).toHaveURL(/[?&]m=f(&|$)/);
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 재생 도중 실제로 누른 탭은 남은 재생 뒤에 처리돼 마지막 선택이 덮이지 않는다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page, 600);
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const fast = page.getByRole("tab", { name: "빨리 만나기" });
    const favor = page.getByRole("tab", { name: "누구 쪽으로" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(fast).toBeVisible();
    await earlyTap(isMobile, details);
    await earlyTap(isMobile, fast);
    scripts.release();
    await page.waitForFunction(() => window.earlyClicks?.includes("details:false"));
    await earlyTap(isMobile, favor);
    await hydrationFinished(page);
    expect(await page.evaluate(() => window.earlyClicks)).toEqual([
      "details:true",
      "mode-fast:true",
      "details:false",
      "mode-favor:true",
      "mode-fast:false",
      "mode-favor:false",
    ]);
    await expect(favor).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/[?&]m=p\d(&|$)/);
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 재생 도중 다른 화면으로 가면 남은 탭을 재생하지 않는다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page, 600);
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(details).toBeVisible();
    for (let i = 0; i < 8; i++) await earlyTap(isMobile, details);
    scripts.release();
    await page.waitForFunction(() => window.earlyClicks?.includes("details:false"));
    await earlyTap(isMobile, page.getByRole("link", { name: "다시 입력" }));
    await expect(page).not.toHaveURL(/\/result/);
    await hydrationFinished(page);
    // 분리된 노드의 click()은 window까지 올라오지 않으므로 호출 자체를 센다.
    const replayed = await page.evaluate(() => window.replayClickCalls);
    expect(replayed).toBeLessThan(8);
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 재생 도중 Space 키로 고른 탭도 남은 재생 뒤에 처리돼 마지막 선택이 덮이지 않는다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page, 600);
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const fast = page.getByRole("tab", { name: "빨리 만나기" });
    const favor = page.getByRole("tab", { name: "누구 쪽으로" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(fast).toBeVisible();
    await earlyTap(isMobile, details);
    await earlyTap(isMobile, fast);
    scripts.release();
    await page.waitForFunction(() => window.earlyClicks?.includes("details:false"));
    await favor.focus();
    await page.keyboard.press("Space");
    await hydrationFinished(page);
    await expect(favor).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/[?&]m=p\d(&|$)/);
  } finally {
    scripts.release();
  }
});

test("혼자 입력한 결과: 재생 도중 '다시 입력'을 누르면 느린 이동이 남은 모드 탭 재생에 덮이지 않는다", async ({
  page,
  baseURL,
  isMobile,
}) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  await watchEarlyReplay(page, 600);
  // 이동 응답이 재생 틱보다 늦게 와야 이동이 끝나기 전에 남은 탭이 재생될 틈이 생긴다.
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "fetch") await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.fallback();
  });
  try {
    await page.goto(RESULT_URL, { waitUntil: "commit" });
    const fast = page.getByRole("tab", { name: "빨리 만나기" });
    const details = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /^자세히/ });
    await scripts.held;
    await expect(fast).toBeVisible();
    await earlyTap(isMobile, details);
    await earlyTap(isMobile, fast);
    scripts.release();
    await page.waitForFunction(() => window.earlyClicks?.includes("details:false"));
    await earlyTap(isMobile, page.getByRole("link", { name: "다시 입력" }));
    await hydrationFinished(page);
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe("/");
    expect(await page.evaluate(() => window.earlyClicks)).not.toContain("mode-fast:false");
  } finally {
    scripts.release();
  }
});
