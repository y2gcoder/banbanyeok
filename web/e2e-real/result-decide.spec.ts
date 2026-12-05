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

async function hydrationFinished(page: Page) {
  await page.waitForFunction(() => !("bbyFinishResultHydration" in window));
  // 재생은 탭마다 한 틱씩 걸려 수화 직후에는 아직 끝나지 않았을 수 있다.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
}

test("혼자 입력한 결과: 수화 전에 '자세히'를 두 번 누르면 수화 뒤 닫혀 있다", async ({ page, baseURL, isMobile }) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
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
    await expect(page).toHaveURL(/[?&]m=/);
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
    await expect(page).not.toHaveURL(/[?&]m=q/);
  } finally {
    scripts.release();
  }
});
