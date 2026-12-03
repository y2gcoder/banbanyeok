import { expect, test } from "@playwright/test";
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
