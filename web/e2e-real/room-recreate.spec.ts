import { expect, type Page, type Route, test } from "@playwright/test";

const ROOM_URL = /\/r\/([0-9a-hjkmnp-tv-z]{10})$/;
const roomIdOf = (page: Page) => new URL(page.url()).pathname.split("/").pop() ?? "";

async function gotoHome(page: Page) {
  const warm = page.waitForRequest((request) => request.url().endsWith("/api/healthz"));
  await page.goto("/");
  await warm;
}

async function pick(page: Page, field: string, query: string, option: RegExp) {
  await page.getByRole("combobox", { name: field }).fill(query);
  await page.getByRole("option", { name: option }).click();
}

/**
 * 다시 만들기의 방 조회만 붙잡는다. 홈의 '이 기기에서 만든 방' 목록(#274)도 같은 방을 토큰 없이 조회하므로, 방 토큰을 실은 요청만
 * [handler]로 넘기고 나머지는 그대로 보낸다. 돌려주는 함수는 여기서 등록한 핸들러만 지운다.
 */
async function routeRecreateFetch(page: Page, roomId: string, handler: (route: Route) => Promise<unknown> | unknown) {
  const url = `**/api/v1/rooms/${roomId}`;
  const recreateOnly = (route: Route) => (route.request().headers().authorization ? handler(route) : route.fallback());
  await page.route(url, recreateOnly);
  return () => page.unroute(url, recreateOnly);
}

/** 다시 만들기 주소에는 방 ID만 있다. 역 코드·이름이 실리면 호스팅 요청 기록에 남는다. */
async function expectOnlyRoomId(page: Page, roomId: string) {
  await expect(page).toHaveURL(new RegExp(`/\\?recreate=${roomId}$`));
  const url = new URL(page.url());
  expect(url.pathname).toBe("/");
  expect(url.search).toBe(`?recreate=${roomId}`);
}

async function createOwnRoom(page: Page) {
  await gotoHome(page);
  const own = page.getByRole("tabpanel", { name: "각자 입력" });
  await own.getByRole("textbox", { name: "내 이름 (선택)" }).fill("민수");
  await pick(page, "내 출발역", "강남", /^강남\s?2호선/);
  await own.getByRole("radio", { name: /^빨리 만나기/ }).check();
  await own.getByRole("radio", { name: /^밤/ }).check();
  await own.getByText("인원 정하기 (선택)").click();
  await own.getByRole("button", { name: "3명" }).click();
  await own.getByRole("button", { name: "방 만들기" }).click();
  await expect(page).toHaveURL(ROOM_URL);
  return { own, roomId: roomIdOf(page) };
}

test("'방장이 입력' 방을 다시 만들면 방장과 방장이 넣은 칸, 시간대가 채워진다", async ({ page }) => {
  await gotoHome(page);
  await page.getByRole("tab", { name: "방장이 입력" }).click();
  const all = page.getByRole("tabpanel", { name: "방장이 입력" });
  await all.getByRole("textbox", { name: "1번째 사람 이름(선택)" }).fill("민수");
  await pick(page, "민수의 출발역", "강남", /^강남\s?2호선/);
  await all.getByRole("textbox", { name: "2번째 사람 이름(선택)" }).fill("지영");
  await pick(page, "지영의 출발역", "홍대입구", /^홍대입구\s?2호선/);
  await all.getByRole("radio", { name: /^저녁/ }).check();
  await all.getByRole("button", { name: "방 만들기" }).click();
  await expect(page).toHaveURL(ROOM_URL);
  const roomId = roomIdOf(page);

  await page.getByRole("link", { name: "이 모임 다시 만들기" }).click();
  await expect(page.getByRole("tab", { name: "방장이 입력" })).toHaveAttribute("aria-selected", "true");
  await expectOnlyRoomId(page, roomId);
  await expect(all.getByRole("combobox", { name: "민수의 출발역" })).toHaveValue("강남");
  await expect(all.getByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
  await expect(all.getByRole("radio", { name: "1번 · 민수" })).toBeChecked();
  await expect(all.getByRole("radio", { name: /^저녁/ })).toBeChecked();

  // 같은 탭의 응답이 없어도(새로고침) 방 ID로 다시 조회해 채운다.
  await page.reload();
  await expect(all.getByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
});

test("'각자 입력' 방을 다시 만들면 내 칸·추천 기준·시간대·예상 인원만 채우고 친구 칸은 채우지 않는다", async ({
  page,
  browser,
}) => {
  const { own, roomId } = await createOwnRoom(page);
  const friendContext = await browser.newContext();
  const friend = await friendContext.newPage();
  await friend.goto(`/r/${roomId}`);
  await friend.getByRole("textbox", { name: "내 이름 (선택)" }).fill("지영");
  await pick(friend, "내 출발역", "홍대입구", /^홍대입구\s?2호선/);
  await friend.getByRole("button", { name: "참여하기" }).click();
  await expect(friend.getByRole("link", { name: "이 모임 다시 만들기" })).toHaveCount(0);
  await friendContext.close();

  await page.getByRole("link", { name: "이 모임 다시 만들기" }).click({ timeout: 30_000 });
  await expect(page.getByRole("tab", { name: "각자 입력" })).toHaveAttribute("aria-selected", "true");
  await expectOnlyRoomId(page, roomId);
  await expect(own.getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("민수");
  await expect(own.getByRole("combobox", { name: "내 출발역" })).toHaveValue("강남");
  await expect(own.getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked();
  await expect(own.getByRole("radio", { name: /^밤/ })).toBeChecked();
  await expect(own.getByRole("button", { name: "3명" })).toHaveAttribute("aria-pressed", "true");
  await expect(own.getByRole("radio", { name: /^오늘/ })).not.toBeChecked();
  await expect(page.getByText("지영")).toHaveCount(0);
});

test("사라진 방은 이 기기에 남긴 설정으로 다시 만든다", async ({ page }) => {
  const { own, roomId } = await createOwnRoom(page);
  await page.getByRole("button", { name: "방 삭제" }).click();
  await page.getByRole("button", { name: "방 지우기" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto(`/r/${roomId}`);
  await expect(page.getByRole("heading", { name: "찾을 수 없는 방이에요" })).toBeVisible();
  await page.getByRole("link", { name: "이 모임 다시 만들기" }).click();
  await expectOnlyRoomId(page, roomId);
  await expect(own.getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked();
  await expect(own.getByRole("radio", { name: /^밤/ })).toBeChecked();
  await expect(own.getByRole("button", { name: "3명" })).toHaveAttribute("aria-pressed", "true");
});

test("수화 전에 입력했으면 방 조회가 늦어도 검색어를 지우지 않고, 응답이 와도 자동으로 채우지 않고 버튼으로 제안한다(#268)", async ({
  page,
  browser,
}) => {
  const { roomId } = await createOwnRoom(page);
  // 같은 컨텍스트는 JS 청크를 캐시에서 읽어 붙잡을 수 없다. 방장 기기의 저장소만 옮긴 새 컨텍스트(새 탭과 같다)로 연다.
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  const host = await context.newPage();
  const own = host.getByRole("tabpanel", { name: "각자 입력" });
  const station = own.getByRole("combobox", { name: "내 출발역" });
  const releaseChunks = Promise.withResolvers<void>();
  const holdChunk = async (route: Route) => {
    await releaseChunks.promise;
    await route.continue();
  };
  const roomRequested = Promise.withResolvers<void>();
  const releaseRoom = Promise.withResolvers<void>();
  const holdRoom = async (route: Route) => {
    roomRequested.resolve();
    await releaseRoom.promise;
    await route.continue();
  };
  await host.route("**/_next/static/**/*.js", holdChunk);
  const unrouteRoom = await routeRecreateFetch(host, roomId, holdRoom);
  try {
    await host.goto(`/?recreate=${roomId}`, { waitUntil: "commit" });
    // 수화 전에는 탭 패널의 이름이 아직 없다. 방 만들기 폼만 그려져 있으므로 화면 전체에서 찾는다.
    await host.getByRole("textbox", { name: "내 이름 (선택)" }).fill("지우");
    await host.getByRole("combobox", { name: "내 출발역" }).fill("홍대입구");
    releaseChunks.resolve();
    await roomRequested.promise;
    await expect(host.getByText(/지난 모임의 입력을 불러오는 중이에요/)).toBeVisible();
    await host.waitForTimeout(600);
    expect(await host.locator("input[role=combobox]").first().inputValue(), "불러오는 동안 검색어가 남는다").toBe(
      "홍대입구",
    );
    expect(
      await host.locator("button", { hasText: "지난 모임을 불러오는 중…" }).first().isDisabled(),
      "응답 전에는 방을 만들 수 없다",
    ).toBe(true);
    releaseRoom.resolve();
  } finally {
    releaseChunks.resolve();
    releaseRoom.resolve();
    await host.unroute("**/_next/static/**/*.js", holdChunk);
    await unrouteRoom();
  }
  await expect(host.getByText(/먼저 입력하신 내용을 지키려고/)).toBeVisible();
  await expect(station).toHaveValue("홍대입구");
  await station.click();
  await host.getByRole("option", { name: /^홍대입구\s?2호선/ }).click();
  await expect(own.getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("지우");
  await expect(
    own.getByRole("radio", { name: /^공평하게/ }),
    "입력했으면 지난 방의 추천 기준을 섞지 않는다",
  ).toBeChecked();

  await host.getByRole("button", { name: "지난 모임 설정으로 채우기" }).click();
  await expect(host.getByText("지난 모임의 입력으로 채웠어요.", { exact: false })).toBeVisible();
  await expect(own.getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked();
  await expect(own.getByRole("radio", { name: /^밤/ })).toBeChecked();
  await expect(own.getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("민수");
  await expect(station).toHaveValue("강남");
  await context.close();
});

test("같은 홈에서 워드마크로 / 에 가면 복원 상태와 안내를 지운다", async ({ page }) => {
  const { own } = await createOwnRoom(page);
  await page.getByRole("button", { name: "방 삭제" }).click();
  await page.getByRole("button", { name: "방 지우기" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await page.getByRole("link", { name: "이 모임 다시 만들기" }).click();
  await expect(own.getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked();
  await page.getByRole("link", { name: "반반역" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(/지난 모임의 입력/)).toHaveCount(0);
  await expect(own.getByRole("radio", { name: /^공평하게/ })).toBeChecked();
  await expect(own.getByRole("radio", { name: /^밤/ })).not.toBeChecked();
});

test("방장 기록이 없는 기기는 다시 만들기 주소를 열어도 방장의 이름·출발역을 채우지 않는다", async ({
  page,
  browser,
}) => {
  const { roomId } = await createOwnRoom(page);
  const other = await browser.newContext();
  const stranger = await other.newPage();
  const roomReads: string[] = [];
  stranger.on("request", (request) => {
    if (new URL(request.url()).pathname === `/api/v1/rooms/${roomId}`) roomReads.push(request.url());
  });
  const warm = stranger.waitForRequest((request) => request.url().endsWith("/api/healthz"));
  await stranger.goto(`/?recreate=${roomId}`);
  await warm;
  await expect(stranger.getByRole("status").filter({ hasText: "지난 모임" })).toHaveCount(0);
  expect(roomReads, "방장 기록이 없으면 방을 조회하지 않는다").toEqual([]);
  const own = stranger.getByRole("tabpanel", { name: "각자 입력" });
  await expect(own.getByRole("combobox", { name: "내 출발역" })).toHaveValue("");
  await expect(own.getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("");
  await other.close();
});

/** 방장 기기의 저장소를 옮긴 새 컨텍스트(새 탭과 같다). JS 청크를 캐시에서 읽지 않아 붙잡을 수 있다. */
async function hostTab(page: Page, browser: import("@playwright/test").Browser) {
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  return { context, host: await context.newPage() };
}

test("수화 전에 고른 추천 기준도 입력으로 세어, 응답이 와도 덮지 않는다", async ({ page, browser }) => {
  const { roomId } = await createOwnRoom(page);
  const { context, host } = await hostTab(page, browser);
  const own = host.getByRole("tabpanel", { name: "각자 입력" });
  const releaseChunks = Promise.withResolvers<void>();
  const holdChunk = async (route: Route) => {
    await releaseChunks.promise;
    await route.continue();
  };
  await host.route("**/_next/static/**/*.js", holdChunk);
  try {
    await host.goto(`/?recreate=${roomId}`, { waitUntil: "commit" });
    await host.getByRole("radio", { name: /^누구 쪽으로/ }).check();
    const warm = host.waitForRequest((request) => request.url().endsWith("/api/healthz"));
    releaseChunks.resolve();
    await warm;
  } finally {
    releaseChunks.resolve();
    await host.unroute("**/_next/static/**/*.js", holdChunk);
  }
  await expect(host.getByText(/먼저 입력하신 내용을 지키려고/)).toBeVisible();
  await expect(own.getByRole("radio", { name: /^누구 쪽으로/ })).toBeChecked();
  await expect(own.getByRole("radio", { name: /^빨리 만나기/ })).not.toBeChecked();
  await context.close();
});

test("다시 만든 뒤 원래 방이 지워졌으면, 뒤로가기로 돌아와도 지운 방의 이름·출발역을 채우지 않고 기기 설정을 쓴다", async ({
  page,
}) => {
  await gotoHome(page);
  await page.getByRole("tab", { name: "방장이 입력" }).click();
  const all = page.getByRole("tabpanel", { name: "방장이 입력" });
  await all.getByRole("textbox", { name: "1번째 사람 이름(선택)" }).fill("민수");
  await pick(page, "민수의 출발역", "강남", /^강남\s?2호선/);
  await all.getByRole("textbox", { name: "2번째 사람 이름(선택)" }).fill("지영");
  await pick(page, "지영의 출발역", "홍대입구", /^홍대입구\s?2호선/);
  await all.getByRole("radio", { name: /^저녁/ }).check();
  await all.getByRole("button", { name: "방 만들기" }).click();
  await expect(page).toHaveURL(ROOM_URL);
  const roomId = roomIdOf(page);
  await page.getByRole("link", { name: "이 모임 다시 만들기" }).click();
  await expect(all.getByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
  await page.getByRole("link", { name: "반반역" }).click();
  await expect(page).toHaveURL(/\/$/);

  const hostToken = await page.evaluate(
    (id) => (JSON.parse(window.localStorage.getItem(`bby.room.${id}`) ?? "{}") as { hostToken?: string }).hostToken,
    roomId,
  );
  const deleted = await page.request.delete(`/api/v1/rooms/${roomId}`, {
    headers: { authorization: `Bearer ${hostToken}` },
  });
  expect(deleted.ok(), "방장 권한으로 원래 방을 지운다").toBe(true);

  const gone = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1/rooms/${roomId}`);
  await page.goBack();
  expect((await gone).status(), "뒤로가기도 실제 방 응답을 확인한다").toBe(404);
  await expect(page.getByText("지난 모임의 입력으로 채웠어요.", { exact: false })).toBeVisible();
  await expect(all.getByRole("radio", { name: /^저녁/ })).toBeChecked();
  await expect(all.getByRole("combobox", { name: "지영의 출발역" })).toHaveCount(0);
  await expect(page.getByText("지영")).toHaveCount(0);
});

test("방 조회가 응답이 끝나지 않으면 실패를 알리고 방 만들기 잠금을 푼다", async ({ page, browser }) => {
  test.setTimeout(45_000);
  const { roomId } = await createOwnRoom(page);
  const { context, host } = await hostTab(page, browser);
  await routeRecreateFetch(host, roomId, async () => {});
  const own = host.getByRole("tabpanel", { name: "각자 입력" });
  await host.goto(`/?recreate=${roomId}`);
  await expect(own.getByRole("button", { name: "지난 모임을 불러오는 중…" })).toBeDisabled();
  await expect(host.getByText("지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(own.getByRole("button", { name: "방 만들기" })).toBeEnabled();
  await context.close();
});

test("방 조회 도중 연결이 끊기면 다시 연결될 때까지 기다리지 않고 실패를 알리며 잠금을 푼다", async ({
  page,
  browser,
}) => {
  test.setTimeout(45_000);
  const { roomId } = await createOwnRoom(page);
  const { context, host } = await hostTab(page, browser);
  const requested = Promise.withResolvers<Route>();
  await routeRecreateFetch(host, roomId, (route) => requested.resolve(route));
  const own = host.getByRole("tabpanel", { name: "각자 입력" });
  await host.goto(`/?recreate=${roomId}`);
  const route = await requested.promise;
  await context.setOffline(true);
  await route.abort("internetdisconnected");
  await expect(host.getByText("지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(own.getByRole("button", { name: "방 만들기" })).toBeEnabled();
  await context.close();
});

test("첫 방 조회가 9.65초에 503이면 다시 시도하지 않고 10초 안에 실패를 알리며 잠금을 푼다", async ({
  page,
  browser,
}) => {
  test.setTimeout(45_000);
  const { roomId } = await createOwnRoom(page);
  const { context, host } = await hostTab(page, browser);
  let requests = 0;
  let firstAt = 0;
  await routeRecreateFetch(host, roomId, async (route) => {
    requests += 1;
    if (requests === 1) firstAt = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 9_650));
    await route.fulfill({ status: 503, contentType: "application/json", body: '{"code":"UNAVAILABLE"}' });
  });
  const own = host.getByRole("tabpanel", { name: "각자 입력" });
  await host.goto(`/?recreate=${roomId}`);
  await expect(own.getByRole("button", { name: "방 만들기" })).toBeEnabled({ timeout: 15_000 });
  const lockedMs = Date.now() - firstAt;
  await expect(host.getByText("지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요.")).toBeVisible();
  expect(lockedMs, "첫 요청부터 잠금이 풀릴 때까지 10초를 넘지 않는다(관측 여유 포함)").toBeLessThan(10_300);
  expect(requests, "남은 시간이 부족하면 다시 시도하지 않는다").toBe(1);
  await context.close();
});

test("지운 방을 다시 조회해 기기 설정으로 '채우기'하면 이전 방의 친구 칸을 남기지 않고, 제출에도 싣지 않는다", async ({
  page,
}) => {
  await gotoHome(page);
  await page.getByRole("tab", { name: "방장이 입력" }).click();
  const all = page.getByRole("tabpanel", { name: "방장이 입력" });
  await all.getByRole("textbox", { name: "1번째 사람 이름(선택)" }).fill("민수");
  await pick(page, "민수의 출발역", "강남", /^강남\s?2호선/);
  await all.getByRole("textbox", { name: "2번째 사람 이름(선택)" }).fill("지영");
  await pick(page, "지영의 출발역", "홍대입구", /^홍대입구\s?2호선/);
  await all.getByRole("button", { name: "방 만들기" }).click();
  await expect(page).toHaveURL(ROOM_URL);
  const roomId = roomIdOf(page);
  await page.getByRole("link", { name: "이 모임 다시 만들기" }).click();
  await expect(all.getByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
  await all.getByRole("textbox", { name: "1번째 사람 이름(선택)" }).fill("민수2");

  const hostToken = await page.evaluate(
    (id) => (JSON.parse(window.localStorage.getItem(`bby.room.${id}`) ?? "{}") as { hostToken?: string }).hostToken,
    roomId,
  );
  const deleted = await page.request.delete(`/api/v1/rooms/${roomId}`, {
    headers: { authorization: `Bearer ${hostToken}` },
  });
  expect(deleted.ok(), "방장 권한으로 원래 방을 지운다").toBe(true);

  // 뒤로가기 캐시에서 되살아난 화면(헤드리스에서는 bfcache를 띄울 수 없어 같은 이벤트를 보낸다).
  const gone = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1/rooms/${roomId}`);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  expect((await gone).status()).toBe(404);
  await page.getByRole("button", { name: /^지난 모임 설정으로 채우기/ }).click();
  await expect(page.getByText("지난 모임의 입력으로 채웠어요.", { exact: false })).toBeVisible();
  await expect(all.getByRole("combobox", { name: "지영의 출발역" })).toHaveCount(0);
  await expect(page.getByText("지영")).toHaveCount(0);

  await pick(page, "친구1의 출발역", "신촌", /^신촌\s?2호선/);
  const creation = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/filled-rooms",
  );
  await all.getByRole("button", { name: "방 만들기" }).click();
  const body = (await creation).postDataJSON() as { host: { nickname?: string }; others: { originCode: string }[] };
  expect(JSON.stringify(body), "지운 방의 친구 이름·출발역을 다시 보내지 않는다").not.toMatch(/지영|ryf/);
  expect(body.others).toHaveLength(1);
});
