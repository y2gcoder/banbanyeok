import { gotoHydrated, pickStation, ROOM_URL, roomIdOf } from "./lib.mjs";

// 방을 두 개 만든 기기에서 홈으로 돌아와 각 방을 열고, 하나를 지운다.
export default async ({ page, step, expect, db }) => {
  const list = page.getByRole("region", { name: "이 기기에서 만든 방" });
  const panel = page.getByRole("tabpanel", { name: "각자 입력" });
  const goHome = async () => {
    await page.getByRole("link", { name: "반반역", exact: true }).click();
    await expect(panel).toBeVisible();
  };
  const create = async (name, station, option) => {
    await panel.getByRole("textbox", { name: "내 이름 (선택)" }).fill(name);
    await pickStation(page, "내 출발역", station, option);
    await panel.getByRole("button", { name: "방 만들기" }).click();
    await expect(page).toHaveURL(ROOM_URL);
    await expect(page.getByRole("heading", { name: "내가 만든 방" })).toBeVisible();
    return roomIdOf(page);
  };

  await step("home-without-room-records", async () => {
    await gotoHydrated(page, "/");
    await expect(panel).toBeVisible();
    await expect(list).toHaveCount(0);
  });

  let firstId;
  let secondId;
  await step("create-first-room", async () => {
    firstId = await create("민수", "강남", /^강남\s?2호선/);
  });
  await step("create-second-room", async () => {
    await goHome();
    await expect(list.getByRole("link")).toHaveCount(1);
    secondId = await create("지수", "홍대입구", /^홍대입구\s?2호선/);
  });
  const roomsInDb = (name) =>
    db(name, `select id from rooms where id in ('${firstId}', '${secondId}') order by id`);
  expect(roomsInDb("rooms-before-reopening")).toEqual([firstId, secondId].sort().map((id) => [id]));

  await step("home-with-two-rooms", async () => {
    await goHome();
    await expect(list.getByRole("link")).toHaveCount(2);
    await expect(list.getByRole("link").first()).toHaveAttribute("href", `/r/${secondId}`);
    await expect(list.getByRole("link").first()).toContainText("출발역 모으는 중");
    await expect(list.getByRole("link").first()).toContainText("만료");
  });

  const open = async (id) => {
    await list.getByRole("link", { name: new RegExp(id) }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${id}$`));
    await expect(page.getByRole("heading", { name: "내가 만든 방" })).toBeVisible();
  };
  await step("reopen-first-room", () => open(firstId));
  await step("reopen-second-room", async () => {
    await goHome();
    await open(secondId);
  });
  expect(roomsInDb("rooms-after-reopening")).toEqual([firstId, secondId].sort().map((id) => [id]));

  await step("home-after-deleting-one-room", async () => {
    await page.getByRole("button", { name: "방 삭제 방 전체" }).click();
    await page.getByRole("button", { name: "방 지우기" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(list.getByRole("link")).toHaveCount(1);
    await expect(list.getByRole("link")).toHaveAttribute("href", `/r/${firstId}`);
  });
  expect(roomsInDb("rooms-after-deleting")).toEqual([[firstId]]);
};
