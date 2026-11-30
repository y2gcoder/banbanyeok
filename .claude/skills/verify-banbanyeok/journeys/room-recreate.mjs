import { gotoHydrated, pickStation, ROOM_URL, roomIdOf } from "./lib.mjs";

// features/room-recreate.md: 방 결과의 '이 모임 다시 만들기'가 주소에 역·이름 없이 홈 입력을 채운다. 방이 사라진 뒤에는 기기 설정으로 채운다.
export default async ({ page, step, expect, db, newPerson, note }) => {
  const press = async (locator) => {
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await locator.tap();
    else await locator.click();
  };
  const expectNoPeopleInUrl = (url) => {
    for (const leak of ["k3a", "ryf", "민수", "지영", encodeURIComponent("민수"), encodeURIComponent("지영")])
      expect(url, `주소에 ${leak}이 없다`).not.toContain(leak);
  };

  await step("filled-home", () => gotoHydrated(page, "/"));
  await page.getByRole("tab", { name: "방장이 입력" }).click();
  const all = page.getByRole("tabpanel", { name: "방장이 입력" });
  await step("filled-input", async () => {
    await all.getByRole("textbox", { name: "1번째 사람 이름(선택)" }).fill("민수");
    await pickStation(page, "민수의 출발역", "강남", /^강남\s?2호선/);
    await all.getByRole("textbox", { name: "2번째 사람 이름(선택)" }).fill("지영");
    await pickStation(page, "지영의 출발역", "ㅎㄷㅇㄱ", /^홍대입구\s?2호선/);
    await all.getByRole("radio", { name: /^저녁/ }).check();
  });
  await step("filled-room", async () => {
    await press(all.getByRole("button", { name: "방 만들기" }));
    await expect(page).toHaveURL(ROOM_URL);
    await expect(page.getByRole("heading", { name: "다음에도 이 사람들과 만나요?" })).toBeVisible();
  });
  const filledId = roomIdOf(page);
  const roomsBefore = db("rooms-before", "select count(*) from rooms");
  await step("filled-recreate", async () => {
    await press(page.getByRole("link", { name: "이 모임 다시 만들기" }));
    await expect(page).toHaveURL(new RegExp(`/\\?recreate=${filledId}$`));
    await expect(page.getByRole("tab", { name: "방장이 입력" })).toHaveAttribute("aria-selected", "true");
    await expect(all.getByRole("combobox", { name: "민수의 출발역" })).toHaveValue("강남");
    await expect(all.getByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
    await expect(all.getByRole("radio", { name: "1번 · 민수" })).toBeChecked();
    await expect(all.getByRole("radio", { name: /^저녁/ })).toBeChecked();
  });
  expectNoPeopleInUrl(page.url());
  note("filled-recreate-url", page.url());
  expect(db("rooms-after", "select count(*) from rooms"), "다시 만들기를 눌러도 방을 만들지 않는다").toEqual(roomsBefore);

  await step("own-home", () => gotoHydrated(page, "/"));
  const own = page.getByRole("tabpanel", { name: "각자 입력" });
  await step("own-input", async () => {
    // 앞의 방 만들기가 이 기기에 내 출발역(강남)을 기억해 두었다. 비우고 다시 골라 목록을 연다.
    await expect(own.getByRole("combobox", { name: "내 출발역" })).toHaveValue("강남");
    await own.getByRole("combobox", { name: "내 출발역" }).fill("");
    await own.getByRole("textbox", { name: "내 이름 (선택)" }).fill("민수");
    await pickStation(page, "내 출발역", "강남", /^강남\s?2호선/);
    await own.getByRole("radio", { name: /^빨리 만나기/ }).check();
    await own.getByRole("radio", { name: /^밤/ }).check();
    await own.getByText("인원 정하기 (선택)").click();
    await own.getByRole("button", { name: "3명" }).click();
  });
  await step("own-room", async () => {
    await press(own.getByRole("button", { name: "방 만들기" }));
    await expect(page).toHaveURL(ROOM_URL);
    await expect(page.getByRole("heading", { name: "내가 만든 방" })).toBeVisible();
  });
  const ownId = roomIdOf(page);
  const friend = await newPerson();
  await step(
    "friend-joined",
    async () => {
      await friend.goto(`/r/${ownId}`);
      await friend.getByRole("textbox", { name: "내 이름 (선택)" }).fill("지영");
      await pickStation(friend, "내 출발역", "ㅎㄷㅇㄱ", /^홍대입구\s?2호선/);
      await friend.getByRole("button", { name: "참여하기" }).click();
      await expect(friend.getByRole("region", { name: "만날 역 후보" }).getByRole("article").first()).toBeVisible();
    },
    { page: friend },
  );
  await step("own-result", async () => {
    await expect(page.getByRole("heading", { name: "다음에도 이 사람들과 만나요?" })).toBeVisible({ timeout: 30_000 });
  });
  await step("own-recreate", async () => {
    await press(page.getByRole("link", { name: "이 모임 다시 만들기" }));
    await expect(page).toHaveURL(new RegExp(`/\\?recreate=${ownId}$`));
    await expect(page.getByRole("tab", { name: "각자 입력" })).toHaveAttribute("aria-selected", "true");
    await expect(own.getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("민수");
    await expect(own.getByRole("combobox", { name: "내 출발역" })).toHaveValue("강남");
    await expect(own.getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked();
    await expect(own.getByRole("radio", { name: /^밤/ })).toBeChecked();
    await expect(own.getByRole("button", { name: "3명" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("지영")).toHaveCount(0);
  });
  expectNoPeopleInUrl(page.url());

  await step("own-room-again", () => page.goto(`/r/${ownId}`));
  await step("own-room-deleted", async () => {
    await page.getByRole("button", { name: "방 삭제" }).click();
    await page.getByRole("button", { name: "방 지우기" }).click();
    await expect(page).toHaveURL(/\/$/);
  });
  await step("gone-room", async () => {
    await page.goto(`/r/${ownId}`);
    await expect(page.getByRole("heading", { name: "찾을 수 없는 방이에요" })).toBeVisible();
    await expect(page.getByText("이 기기에서 만든 방이에요.", { exact: false })).toBeVisible();
  });
  await step("gone-recreate", async () => {
    await press(page.getByRole("link", { name: "이 모임 다시 만들기" }));
    await expect(page).toHaveURL(new RegExp(`/\\?recreate=${ownId}$`));
    await expect(own.getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked();
    await expect(own.getByRole("radio", { name: /^밤/ })).toBeChecked();
    await expect(own.getByRole("button", { name: "3명" })).toHaveAttribute("aria-pressed", "true");
  });
  const stored = await page.evaluate((id) => window.localStorage.getItem(`bby.recreate.${id}`), ownId);
  note("gone-settings", stored ?? "");
  expect(JSON.parse(stored ?? "{}"), "기기 설정에는 사람에 묶인 값이 없다").toEqual({
    v: 1,
    kind: "room",
    mode: "fast",
    band: "night",
    expectedCount: 3,
    usedAt: expect.any(String),
  });

  await step("friend-opens-filled-room", () => friend.goto(`/r/${filledId}`), { page: friend });
  await expect(friend.getByRole("link", { name: "이 모임 다시 만들기" }), "만든 기기가 아니면 버튼이 없다").toHaveCount(0);
};
