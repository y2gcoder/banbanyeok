import { gunzipSync } from "node:zlib";
import { expect, type Request, test } from "@playwright/test";

// 배포된 앱의 동의 전후 요청을 본다. 수집 서버 요청은 브라우저에서 모두 가로챈다.
test.skip(process.env.DEPLOYED_ANALYTICS_SMOKE !== "1", "정식 웹 주소에서 배포된 통계를 확인할 때만 실행한다");

const COLLECT = "https://us.i.posthog.com/e/";
const isPosthog = (url: URL) => url.hostname.endsWith(".posthog.com");

function eventNames(request: Request): string[] {
  const body = request.postDataBuffer();
  if (!body) return [];
  let text: string;
  try {
    text = gunzipSync(body).toString("utf8");
  } catch {
    text = body.toString("utf8");
  }
  const parsed = JSON.parse(text) as { event?: string } | { event?: string }[] | { batch?: { event?: string }[] };
  const list = Array.isArray(parsed)
    ? parsed
    : "batch" in parsed && parsed.batch
      ? parsed.batch
      : [parsed as { event?: string }];
  return list.map((item) => item.event ?? "?");
}

test("배포된 앱에서 동의 뒤에만 PostHog 수집 요청을 만든다", async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
  });
  await context.route(isPosthog, (route) => route.fulfill({ status: 200, json: {} }));
  const toPostHog: Request[] = [];
  page.on("request", (request) => {
    if (isPosthog(new URL(request.url()))) toPostHog.push(request);
  });

  await page.goto("/");
  const banner = page.getByRole("region", { name: /이용 통계를 모아도 될까요/ });
  await expect(banner).toBeVisible();
  await page.getByRole("link", { name: "개인정보 처리방침" }).first().waitFor({ state: "attached" });
  await page.waitForTimeout(5000);
  expect(toPostHog.map((request) => request.url())).toEqual([]);
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((key) => /^ph_|^__ph_|bby\.analytics\.seen/.test(key))),
  ).toEqual([]);

  await banner.getByRole("checkbox", { name: /이용 통계 수집·이용에 동의/ }).check();
  await banner.getByRole("checkbox", { name: /통계의 국외 이전에 동의/ }).check();
  await banner.getByRole("button", { name: "동의하고 닫기" }).click();

  await expect.poll(() => toPostHog.length, { timeout: 20_000 }).toBeGreaterThan(0);
  const urls = [...new Set(toPostHog.map((request) => `${request.method()} ${request.url().split("?")[0]}`))];
  const names = toPostHog.flatMap(eventNames);
  test.info().annotations.push({ type: "posthog-requests", description: urls.join(", ") });
  test.info().annotations.push({ type: "posthog-events", description: names.join(", ") });
  expect(urls).toEqual([`POST ${COLLECT}`]);
  expect(names).toContain("analytics_consent_changed");
});
