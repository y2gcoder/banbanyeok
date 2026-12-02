import { gotoHydrated, pickStation, ROOM_PREVIEW_URL, ROOM_URL, roomIdOf } from "./lib.mjs";

// features/room-join.md: 방장이 방을 만들고, 친구가 받은 링크로 참여한다. 방장 화면은 새로고침 없이 갱신된다.
export default async ({ page, step, expect, db, newPerson, note }) => {
  await step("home", () => gotoHydrated(page, "/"));
  const panel = page.getByRole("tabpanel", { name: "각자 입력" });
  await step("home-room-form", async () => {
    await expect(page.getByRole("tab", { name: "각자 입력" })).toHaveAttribute("aria-selected", "true");
    await expect(panel).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await panel.getByRole("textbox", { name: "내 이름 (선택)" }).fill("민수");
    await pickStation(page, "내 출발역", "강남", /^강남\s?2호선/);
  });
  // 공유 번호는 방 미리보기 응답으로 온다. 응답을 붙잡아 두면 응답 전 복사(기본 링크)와 응답 뒤 복사(버전 링크)를 차례로 본다.
  let previewRequested = false;
  const releasePreview = Promise.withResolvers();
  const holdPreview = async (route) => {
    previewRequested = true;
    await releasePreview.promise;
    await route.continue();
  };
  await page.route(ROOM_PREVIEW_URL, holdPreview);
  await step("host-waiting", async () => {
    const create = panel.getByRole("button", { name: "방 만들기" });
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await create.tap();
    else await create.click();
    await expect(page).toHaveURL(ROOM_URL);
    await expect(page.getByRole("heading", { name: "내가 만든 방" })).toBeVisible();
    await expect(page.getByText("두 명 이상 들어오면 결과를 볼 수 있어요.")).toBeVisible();
  });
  const roomId = roomIdOf(page);
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const copyLink = async () => {
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: /^링크 복사/ }).click();
    return clipboard();
  };

  await step("host-copies-invite-link", async () => {
    await expect.poll(() => previewRequested, { message: "방 화면이 미리보기를 요청한다", timeout: 10_000 }).toBe(true);
    await page.getByRole("button", { name: "링크 복사" }).click();
    await expect(page.getByRole("button", { name: "링크 복사됨" })).toBeVisible();
    await expect.poll(clipboard, { message: "미리보기 응답 전에는 기본 초대 링크" }).toBe(page.url());
  });
  note("invite-link", await clipboard());

  let link = "";
  await step("host-copies-versioned-link", async () => {
    const ready = page.waitForResponse((r) => r.ok() && r.request().method() === "GET" && ROOM_PREVIEW_URL.test(r.url()));
    releasePreview.resolve();
    const version = (await (await ready).json()).room?.shareVersion;
    expect(Number.isSafeInteger(version) && version >= 1, "미리보기 응답의 공유 번호").toBe(true);
    await expect
      .poll(async () => (link = await copyLink()), { message: "응답 뒤에는 버전 링크" })
      .toMatch(new RegExp(`\\?sv=${version}&pv=\\d+$`));
    const { search } = new URL(link);
    expect(link).toBe(`${page.url()}${search}`);
  });
  await page.unroute(ROOM_PREVIEW_URL, holdPreview);
  note("shared-link", link);

  const friend = await newPerson();
  await step("friend-opens-link", () => friend.goto(link), { page: friend });
  await expect(friend.getByRole("heading", { name: "나도 출발역 넣기" })).toBeVisible();
  await step(
    "friend-joined",
    async () => {
      await pickStation(friend, "내 출발역", "ㅎㄷㅇㄱ", /^홍대입구\s?2호선/);
      await friend.getByRole("button", { name: "참여하기" }).click();
      await expect(friend.getByRole("region", { name: "만날 역 후보" }).getByRole("article").first()).toBeVisible();
    },
    { page: friend },
  );

  await step("host-sees-friend", async () => {
    const people = page.getByRole("region", { name: "들어온 사람" });
    await expect(people.getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
    await expect(page.getByRole("region", { name: "만날 역 후보" }).getByRole("article").first()).toBeVisible();
  });

  const rows = db("participants", `select nickname, origin_code from participants where room_id = '${roomId}' order by joined_at`);
  expect(rows).toEqual([
    ["민수", "k3a"],
    ["", "ryf"],
  ]);
  await step("same-room-draw-and-decide", async () => {
    await page.getByRole("button", { name: "사다리로 정하기" }).click();
    await page.getByRole("button", { name: "사다리 타기" }).first().click();
    await page.getByRole("button", { name: "건너뛰고 결과 보기" }).click();
    await expect(page.getByRole("heading", { name: /쪽으로!$/ })).toBeVisible();
    await page.getByRole("button", { name: "이 역으로 정했어요" }).first().click();
    await expect(page.getByRole("region", { name: /에서 만나요$/ })).toBeVisible();
    expect(roomIdOf(page)).toBe(roomId);
  });
};
