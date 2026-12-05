import { gotoHydrated, ogImagePath, ogMeta, pickStation, ROOM_PREVIEW_URL, ROOM_URL, roomIdOf } from "./lib.mjs";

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

  const SENT_STAYS = "이미 보낸 미리보기는 나중에 바뀌지 않아요.";
  await step("host-copies-invite-link", async () => {
    await expect.poll(() => previewRequested, { message: "방 화면이 미리보기를 요청한다", timeout: 10_000 }).toBe(true);
    // 응답 전에는 번호 없는 기본 링크를 내보내므로 안내도 방 내용이 없다고 말한다(#292).
    await expect(
      page.getByText(`카톡 미리보기에는 방 내용 없이 초대 문구만 보여요. ${SENT_STAYS}`, { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "링크 복사" }).click();
    await expect(page.getByRole("button", { name: "링크 복사됨" })).toBeVisible();
    await expect.poll(clipboard, { message: "미리보기 응답 전에는 기본 초대 링크" }).toBe(page.url());
  });
  note("invite-link", await clipboard());

  let link = "";
  let sharedVersion = 0;
  await step("host-copies-versioned-link", async () => {
    const ready = page.waitForResponse(
      (r) => r.ok() && r.request().method() === "GET" && ROOM_PREVIEW_URL.test(r.url()),
    );
    releasePreview.resolve();
    const version = (await (await ready).json()).room?.shareVersion;
    sharedVersion = version;
    expect(Number.isSafeInteger(version) && version >= 1, "미리보기 응답의 공유 번호").toBe(true);
    await expect
      .poll(async () => (link = await copyLink()), { message: "응답 뒤에는 버전 링크" })
      .toMatch(new RegExp(`\\?sv=${version}&pv=\\d+$`));
    const { search } = new URL(link);
    expect(link).toBe(`${page.url()}${search}`);
    // 약속 날짜가 없는 혼자인 방: 미리보기에 넣은 인원만 보인다고 안내한다.
    await expect(
      page.getByText(`카톡 미리보기에 출발역을 넣은 인원이 보여요. ${SENT_STAYS}`, { exact: false }),
    ).toBeVisible();
  });
  await page.unroute(ROOM_PREVIEW_URL, holdPreview);
  note("shared-link", link);

  // 크롤러처럼 링크 HTML을 받아 모으는 중의 미리보기(#292)를 본다: 설명에 넣은 인원, 그림은 초대 그림 주소.
  let inviteImage = "";
  const viewer = await newPerson();
  await step(
    "link-preview-invite",
    async () => {
      const html = await (await viewer.request.get(link)).text();
      const description = ogMeta(html, "og:description");
      note("preview-invite-description", description ?? "");
      expect(description).toMatch(/^1명이 출발역을 넣었어요\. /);
      inviteImage = ogImagePath(html) ?? "";
      expect(inviteImage, "모으는 중의 초대 그림").toContain("dv=invite");
      const image = await viewer.goto(inviteImage);
      expect(image?.headers()["cache-control"], "정규 그림 주소는 하루 캐시").toBe(
        "public, max-age=86400, s-maxage=86400",
      );
    },
    { page: viewer },
  );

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

  // 인원이 바뀌면 공유 번호가 올라 새 링크와 새 그림 주소가 된다(카카오가 옛 미리보기를 캐시에서 주지 않는다).
  // 같은 방의 더 큰 공유 번호가 붙은 링크여야 하고, 그 링크의 og:image가 그 번호로 그린 이 방의 그림이어야 한다.
  await step("link-after-join-is-new", async () => {
    const preview = await (
      await viewer.request.get(new URL(`/api/v1/rooms/${roomId}/preview`, page.url()).href)
    ).json();
    const version = preview.room?.shareVersion;
    expect(Number.isSafeInteger(version) && version > sharedVersion, "참여 뒤 공유 번호가 올랐다").toBe(true);
    const expected = new RegExp(`^${page.url().replace(/[.?]/g, "\\$&")}\\?sv=${version}&pv=\\d+$`);
    let next = "";
    await expect.poll(async () => (next = await copyLink()), { message: "참여 뒤 링크" }).toMatch(expected);
    note("shared-link-after-join", next);
    const html = await (await viewer.request.get(next)).text();
    const image = ogImagePath(html) ?? "";
    note("preview-after-join-image", image);
    const imageUrl = new URL(image, page.url());
    expect(imageUrl.pathname, "이 방의 그림").toBe(`/r/${roomId}/og`);
    expect(imageUrl.searchParams.get("sv"), "그 번호의 그림").toBe(String(version));
    expect(image).not.toBe(inviteImage);
    const drawn = await viewer.goto(imageUrl.href);
    expect(drawn?.status()).toBe(200);
    expect(drawn?.headers()["content-type"]).toBe("image/png");
    expect(drawn?.headers()["cache-control"], "지금 번호로 그린 방 그림만 하루 캐시").toBe(
      "public, max-age=86400, s-maxage=86400",
    );
  });

  const rows = db(
    "participants",
    `select nickname, origin_code from participants where room_id = '${roomId}' order by joined_at`,
  );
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
