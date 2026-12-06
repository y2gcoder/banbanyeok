import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { holdAppScripts } from "../e2e-real/hold-app-scripts";

// UPDATE_SCREENSHOTS=1 이면 docs/setup/p4-screens/에 모바일 화면을 저장한다(PR·노트용).
const shotsDir = resolve(import.meta.dirname, "../../docs/setup/p4-screens");
async function shot(page: Page, name: string) {
  if (!process.env.UPDATE_SCREENSHOTS) return;
  mkdirSync(shotsDir, { recursive: true });
  await page.screenshot({ path: resolve(shotsDir, `${name}.png`), fullPage: true });
}

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("입력 4명이 차면 '한 명 더' 대신 눈에 덜 띄는 안내 버튼이 있고, 누르면 안내만 보인다", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "방장이 입력" }).click();
  await page.getByRole("button", { name: /한 명 더/ }).click();
  await page.getByRole("button", { name: /한 명 더/ }).click();
  await expect(page.getByRole("combobox")).toHaveCount(4);
  await expect(page.getByRole("button", { name: /한 명 더/ })).toHaveCount(0);

  const limit = page.getByRole("button", { name: "4명까지 돼요 · 더 필요해요?" });
  await expect(limit).toBeVisible();
  expect((await limit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await limit.click();
  await expect(
    page.getByRole("status").filter({ hasText: "지금은 4명까지예요. 더 필요하다는 의견을 모으고 있어요." }),
  ).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(4); // 줄은 늘지 않는다
  await expectAccessible(page);

  await page.getByRole("button", { name: "친구2 빼기" }).click();
  await expect(page.getByRole("button", { name: /한 명 더/ })).toBeVisible();
  await expect(limit).toHaveCount(0);
});

test("입력 → 결과 → 모드 바꾸기 → 링크 복사 → 받은 링크 열기", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  // 이전 결과 링크로 들어와 기존 무상태 결과와 공유 흐름을 사용한다.
  await page.goto("/result?v=2&o=k3a.ryf&m=f&t=weekday-day&n=66-87IiY.");
  const top = page.getByRole("article").first();
  await expect(top.getByText("1위")).toBeVisible();
  await expect(top.getByText(/^\d+분$|^\d+시간( \d+분)?$/).first()).toBeVisible();
  await expect(page.getByRole("tab", { name: "공평하게", includeHidden: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expectAccessible(page);
  await shot(page, "2-result");

  await page.getByRole("tab", { name: "빨리 만나기" }).click();
  await expect(page).toHaveURL(/m=q/);
  // 빨리 만나기는 순위 기준인 합계를 1위 요약에 보인다(공평하게에는 없다, #122).
  await expect(top.getByRole("term").filter({ hasText: "합계" })).toBeVisible();

  await page.getByRole("tab", { name: "누구 쪽으로" }).click();
  await expect(page).toHaveURL(/m=p[01]/);
  await page.getByRole("button", { name: "민수" }).click();
  await expect(page).toHaveURL(/m=p0/);
  // 탭 이름은 고정이고(폰 폭에서 잘리지 않게), 고른 사람은 알약이 보여 준다.
  await expect(page.getByRole("tab", { name: "누구 쪽으로" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "민수" })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "2b-result-favor");

  // 화면 3: 공유(링크 복사)
  await page.getByRole("button", { name: "링크 복사" }).click();
  await expect(page.getByRole("button", { name: "링크 복사됨" })).toBeVisible();
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toMatch(
    /\/s\?v=2&o=[0-9a-z]{3}\.[0-9a-z]{3}&m=p0&t=(?:weekday|saturday|holiday)-(?:morning|day|evening|night)&n=66-87IiY\.$/,
  );

  // 화면 4: 받은 링크(새 기기처럼 새 페이지)
  const friend = await context.newPage();
  await friend.goto(shared);
  await expect(friend.getByRole("heading", { name: "민수가 고른 만날 역 후보" })).toBeVisible();
  // 이름은 서버 label이다(가짜 서버는 이름이 없으면 "참가자 N"). "(나)"는 고른 사람에게만 붙는다.
  const card = friend.getByRole("article").first();
  await expect(card.getByText("(나)")).toHaveCount(0);
  await friend.getByRole("group", { name: "나는 누구?" }).getByRole("button", { name: "참가자 2" }).click();
  await expect(friend).toHaveURL(/me=1/);
  // 1위 요약의 시간 줄, "자세히" 안의 시간 막대와 "집에 가는 막차" 칸 세 곳에 붙는다(처음 것이 요약이라 보인다).
  await expect(card.getByText("참가자 2(나)")).toHaveCount(3);
  await expect(card.getByText("참가자 2(나)").first()).toBeVisible();
  await expect(card.getByText("민수(나)")).toHaveCount(0);
  await expect(card.getByRole("link", { name: "내 길찾기" })).toHaveAttribute(
    "href",
    /^https:\/\/map\.kakao\.com\/link\/by\/traffic\//,
  );
  await expectAccessible(friend);
  await shot(friend, "4-received");
  await friend.getByRole("link", { name: "나도 다른 조합으로 찾아보기" }).click();
  await expect(friend).toHaveURL(/\/$/);
});

// 이 검사는 수화 뒤 공유 수단의 대체 경로를 확인한다. 수화 전 공유 탭은 아래 #310 검사가 본다.
async function shareResult(page: Page, path: string) {
  await page.goto(path);
  const share = page.getByRole("button", { name: "카톡으로 보내기" });
  await expect(share).toBeVisible();
  await page.waitForFunction(() => !window.bbyFinishResultHydration);
  await share.click();
}

test("카톡으로 보내기: 공유 시트가 없으면 링크 대화상자를 연다", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
  });
  await shareResult(page, "/result?v=2&o=k3a.ryf&m=f&t=weekday-day");
  const dialog = page.getByRole("dialog", { name: "링크를 보내 주세요" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "링크" })).toHaveValue(/\/s\?v=2&o=k3a\.ryf&m=f&t=weekday-day$/);
  await shot(page, "3-share-fallback");

  // 옛 링크(v=1)의 결과를 다시 보내면 링크도 v=1 그대로다: 구분을 고른 적이 없는 링크가 평일 낮을 고른 링크로 바뀌지 않는다.
  await shareResult(page, "/result?v=1&o=k3a.ryf&m=f");
  await expect(
    page.getByRole("dialog", { name: "링크를 보내 주세요" }).getByRole("textbox", { name: "링크" }),
  ).toHaveValue(/\/s\?v=1&o=k3a\.ryf&m=f$/);
});

test("#310 수화 전에 공유를 한 번 탭하면 공유 시트가 없는 기기에서 링크 대화상자가 열린다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
  });
  const scripts = await holdAppScripts(page, baseURL);
  try {
    await page.goto("/result?v=2&o=k3a.ryf&m=f&t=weekday-day", { waitUntil: "commit" });
    await scripts.held;
    await page.getByRole("button", { name: "카톡으로 보내기" }).tap();
  } finally {
    scripts.release();
  }
  await expect(
    page.getByRole("dialog", { name: "링크를 보내 주세요" }).getByRole("textbox", { name: "링크" }),
  ).toHaveValue(/\/s\?v=2&o=k3a\.ryf&m=f&t=weekday-day$/);
});

// 시스템 공유(navigator.share)는 탭 뒤 일시적 사용자 활성화(Chromium 약 5초)가 있을 때만 열리고, 아니면 NotAllowedError로 거절된다(실제 Chrome에서 확인).
// Playwright의 page.evaluate와 로케이터 조회는 활성화를 새로 만들어 만료를 가리고 실제 시간에 기대면 CI 부하에 흔들리므로,
// 대역은 신뢰된 탭이 있었는지만 보고 만료는 테스트가 `expireShareActivation()`으로 정한다. 거절은 브라우저처럼 한 박자 늦게 온다.
async function stubSystemShare(page: Page) {
  await page.addInitScript(() => {
    let tapped = false;
    let expired = false;
    window.addEventListener(
      "click",
      (event) => {
        if (event.isTrusted) tapped = true;
      },
      true,
    );
    const calls: { active: boolean; url: string | undefined; title: string | undefined }[] = [];
    Object.defineProperty(window, "shareCalls", { value: calls });
    Object.defineProperty(window, "expireShareActivation", {
      value: () => {
        expired = true;
      },
    });
    Object.defineProperty(window, "earlyReplayed", { value: { done: false } });
    window.addEventListener("bby:early-clicks-replayed", () => {
      (window as unknown as { earlyReplayed: { done: boolean } }).earlyReplayed.done = true;
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        const active = tapped && !expired;
        calls.push({ active, url: data.url, title: data.title });
        if (active) return;
        await new Promise((resolve) => setTimeout(resolve, 80));
        throw new DOMException("Must be handling a user gesture to perform a share request.", "NotAllowedError");
      },
    });
  });
}

type ShareWindow = {
  shareCalls: { active: boolean; url: string | undefined; title: string | undefined }[];
  expireShareActivation: () => void;
  earlyReplayed: { done: boolean };
};

const SHARE_LINK = /\/s\?v=2&o=k3a\.ryf&m=f&t=weekday-day$/;

/** 새 추천 응답을 테스트가 풀 때까지 붙잡는다. `requested`는 요청이 실제로 나가 붙잡힌 시점을 알린다. */
type RecommendGate = { requested: Promise<void>; release: () => void };

async function holdRecommend(page: Page): Promise<RecommendGate> {
  let release = () => {};
  let requested = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const seen = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await page.route("**/api/v1/recommend?*", async (route) => {
    requested();
    await gate;
    await route.fallback();
  });
  return { requested: seen, release };
}

/**
 * 앱 스크립트를 보류한 채 `earlyTaps`를 누르고, `expired`면 활성화를 만료시킨 뒤 수화를 푼다. 재생이 끝날 때까지 기다린다.
 * `holdRecommend`면 새 추천 응답을 붙잡아 두고 게이트를 돌려준다. 호출한 테스트가 `release()`로 풀어야 한다.
 */
async function tapBeforeHydration(
  page: Page,
  baseURL: string,
  options: {
    expired: boolean;
    earlyTaps: (page: Page) => Promise<void>;
    holdRecommend?: boolean;
  },
): Promise<RecommendGate | undefined> {
  await stubSystemShare(page);
  const scripts = await holdAppScripts(page, baseURL);
  const gate = options.holdRecommend ? await holdRecommend(page) : undefined;
  try {
    await page.goto("/result?v=2&o=k3a.ryf&m=f&t=weekday-day", { waitUntil: "commit" });
    await scripts.held;
    await options.earlyTaps(page);
    if (options.expired) await page.evaluate(() => (window as unknown as ShareWindow).expireShareActivation());
  } finally {
    scripts.release();
  }
  try {
    await page.waitForFunction(() => (window as unknown as ShareWindow).earlyReplayed.done);
  } catch (error) {
    gate?.release();
    throw error;
  }
  return gate;
}

const tapShare = (page: Page) => page.getByRole("button", { name: "카톡으로 보내기" }).tap();

test("#310 공유 시트가 있는 기기에서 수화 전 탭이 활성화 안에 재생되면 링크 대화상자 없이 시스템 공유가 열린다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  await tapBeforeHydration(page, baseURL, { expired: false, earlyTaps: tapShare });
  expect(await page.evaluate(() => (window as unknown as ShareWindow).shareCalls)).toEqual([
    { active: true, url: expect.stringMatching(SHARE_LINK), title: expect.any(String) },
  ]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("#310 공유 시트가 있는 기기에서 수화가 활성화 창을 넘기면 조용히 끝나지 않고 링크 대화상자가 열린다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  await tapBeforeHydration(page, baseURL, { expired: true, earlyTaps: tapShare });
  await expect(
    page.getByRole("dialog", { name: "링크를 보내 주세요" }).getByRole("textbox", { name: "링크" }),
  ).toHaveValue(SHARE_LINK);
  expect(await page.evaluate(() => (window as unknown as ShareWindow).shareCalls)).toMatchObject([{ active: false }]);
});

const hydrated = (page: Page) => page.waitForFunction(() => !window.bbyFinishResultHydration);
const shareCalls = (page: Page) => page.evaluate(() => (window as unknown as ShareWindow).shareCalls);

const tapModeThenShare = async (p: Page) => {
  await p.getByRole("tab", { name: "빨리 만나기" }).tap();
  await tapShare(p);
};

const staleMain = (page: Page) => page.locator("main[data-early-result-stale]");

test("#312 수화 후 모드를 바꾸면 새 추천을 받기 전까지 공유할 수 없다", async ({ page }) => {
  await stubSystemShare(page);
  await page.goto("/result?v=2&o=k3a.ryf&m=f&t=weekday-day");
  await hydrated(page);
  const share = page.getByRole("button", { name: "카톡으로 보내기" });
  const copy = page.getByRole("button", { name: "링크 복사" });
  const top = page.getByRole("article").first().getByRole("heading").first();
  await expect(share).toBeEnabled();
  const topStation = async () => ((await top.textContent()) ?? "").trim();
  const previousStation = await topStation();
  const gate = await holdRecommend(page);
  try {
    await page.getByRole("tab", { name: "빨리 만나기" }).tap();
    await gate.requested;
    await share.tap({ force: true });
    expect(await shareCalls(page), "새 링크에 이전 결과의 문구가 나가면 안 된다").toEqual([]);
    await expect(share).toBeDisabled();
    await expect(copy).toBeDisabled();
    await expect(top).toHaveText(previousStation);
  } finally {
    gate.release();
  }

  await expect(top).not.toHaveText(previousStation);
  await expect(copy).toBeEnabled();
  expect(await shareCalls(page)).toEqual([]);
  await tapShare(page);
  expect(await shareCalls(page)).toEqual([
    {
      active: true,
      url: expect.stringMatching(/[?&]m=q&/),
      title: expect.stringContaining((await topStation()).replace(/역$/, "")),
    },
  ]);
});

test("#310 수화 전에 모드를 바꾼 뒤의 공유는 새 결과를 기다려야 하므로 버리고, 다시 누르면 새 결과 문구로 공유한다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  const topStation = async () =>
    ((await page.getByRole("article").first().getByRole("heading").first().textContent()) ?? "").trim();
  let before = "";
  const gate = await tapBeforeHydration(page, baseURL, {
    expired: false,
    holdRecommend: true,
    earlyTaps: async (p) => {
      before = await topStation();
      await tapModeThenShare(p);
    },
  });
  if (!gate) throw new Error("추천 응답을 붙잡지 못했습니다.");
  try {
    await gate.requested;
    await expect(staleMain(page)).toHaveCount(1);
    expect(await shareCalls(page)).toEqual([]);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    gate.release();
  }
  await expect(staleMain(page)).toHaveCount(0);
  await expect.poll(topStation).not.toBe(before);
  expect(await shareCalls(page)).toEqual([]);
  await tapShare(page);
  const [call] = await shareCalls(page);
  expect(call?.url).toMatch(/[?&]m=q&/);
  expect(call?.title, "공유 문구는 새 결과의 1위 역이어야 한다").toContain((await topStation()).replace(/역$/, ""));
  expect(call?.title).not.toContain(before.replace(/역$/, ""));
});

test("#310 버려진 공유는 응답이 늦게 와도 실행되지 않고 링크 복사는 새 응답 뒤에 동작한다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const gate = await tapBeforeHydration(page, baseURL, {
    expired: false,
    holdRecommend: true,
    earlyTaps: tapModeThenShare,
  });
  if (!gate) throw new Error("추천 응답을 붙잡지 못했습니다.");
  try {
    await gate.requested;
    await hydrated(page);
    await expect(staleMain(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "링크 복사" })).toBeDisabled();
    expect(await shareCalls(page)).toEqual([]);
    await expect(staleMain(page), "응답은 아직 붙잡혀 있어야 한다").toHaveCount(1);
  } finally {
    gate.release();
  }
  await expect(staleMain(page)).toHaveCount(0);
  expect(await shareCalls(page)).toEqual([]);
  await page.getByRole("button", { name: "링크 복사" }).tap();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/[?&]m=q&/);
  expect(await shareCalls(page)).toEqual([]);
});

test("#310 버려진 공유는 큐도 캡처도 남기지 않는다: 응답이 오기 전에 직접 누른 '자세히'가 동작한다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  const details = page.getByRole("button", { name: /^자세히/ }).first();
  const gate = await tapBeforeHydration(page, baseURL, {
    expired: false,
    holdRecommend: true,
    earlyTaps: tapModeThenShare,
  });
  if (!gate) throw new Error("추천 응답을 붙잡지 못했습니다.");
  try {
    await gate.requested;
    await hydrated(page);
    await expect(staleMain(page)).toHaveCount(1);
    await details.tap();
    await expect(details).toHaveAttribute("aria-expanded", "true");
    expect(await shareCalls(page)).toEqual([]);
    await details.tap();
    await expect(details).toHaveAttribute("aria-expanded", "false");
    await expect(staleMain(page), "응답은 아직 붙잡혀 있어야 한다").toHaveCount(1);
  } finally {
    gate.release();
  }
  await expect(staleMain(page)).toHaveCount(0);
  expect(await shareCalls(page)).toEqual([]);
  await expect(details).toHaveAttribute("aria-expanded", "false");
});

test("#310 활성화 만료로 링크 대화상자가 열릴 때 그 뒤에 눌러 둔 모드 탭은 재생되지 않아 대화상자의 주소가 화면과 같다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  await tapBeforeHydration(page, baseURL, {
    expired: true,
    earlyTaps: async (p) => {
      await tapShare(p);
      await p.getByRole("tab", { name: "빨리 만나기" }).tap();
    },
  });
  await expect(
    page.getByRole("dialog", { name: "링크를 보내 주세요" }).getByRole("textbox", { name: "링크" }),
  ).toHaveValue(SHARE_LINK);
  await expect(page).toHaveURL(/m=f/);
  await expect(page.getByRole("tab", { name: "공평하게", includeHidden: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("#310 활성화 만료로 링크 대화상자가 열릴 때 그 뒤에 눌러 둔 사다리는 열리지 않아 대화상자가 하나만 뜬다", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
  await tapBeforeHydration(page, baseURL, {
    expired: true,
    earlyTaps: async (p) => {
      await tapShare(p);
      await p.getByRole("button", { name: /사다리로 정하고 보내기/ }).tap();
    },
  });
  await expect(page.getByRole("dialog", { name: "링크를 보내 주세요" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
});

test("받은 링크가 깨졌으면 무엇이 틀렸는지 말하고 새로 찾기로 보낸다", async ({ page }) => {
  await page.goto("/s?v=1&o=03V.130&m=f");
  await expect(page.getByRole("heading", { name: "링크를 열 수 없어요" })).toBeVisible();
  await expect(page.getByText(/역 정보를 읽지 못했어요/)).toBeVisible();
});

test("극단 상황: 같은 역에서 출발하면 같은 동네 안내", async ({ page }) => {
  await page.goto("/result?v=1&o=k3a.k3a&m=f");
  await expect(page.getByRole("list", { name: "안내" })).toHaveText(/이미 같은 동네예요. 강남역에서 만나세요./);
});
