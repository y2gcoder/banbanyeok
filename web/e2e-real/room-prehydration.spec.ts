import { expect, type Page, type Route, test } from "@playwright/test";

/**
 * 방 만들기 폼이 수화 전에 받은 입력을 지킨다(#266, #267). JS 청크를 붙잡아 두고 서버가 그린 폼에 입력한 뒤 풀어 준다.
 * 수화가 이름·출발역 칸을 빈 값으로 되돌리면 실패한다.
 */
const SCRIPT_CHUNKS = "**/_next/static/**/*.js";

const nameField = (page: Page) => page.getByRole("textbox", { name: "내 이름 (선택)" });
const stationField = (page: Page) => page.getByRole("combobox", { name: "내 출발역" });

/** JS 청크를 붙잡은 채 `path`를 열어 방 만들기 폼에 입력하고, 풀어 준 뒤 화면이 수화될 때까지 기다린다. */
async function typeBeforeHydration(page: Page, path: string, nickname: string) {
  const release = Promise.withResolvers<void>();
  let heldChunks = 0;
  const holdChunk = async (route: Route) => {
    heldChunks += 1;
    await release.promise;
    await route.continue();
  };
  let hydrated = false;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/healthz") hydrated = true;
  });
  await page.route(SCRIPT_CHUNKS, holdChunk);
  try {
    await page.goto(path, { waitUntil: "commit" });
    await nameField(page).fill(nickname);
    await stationField(page).fill("강남");
    expect({ heldChunks: heldChunks > 0, hydrated }, "입력은 수화 전에 끝난다").toEqual({
      heldChunks: true,
      hydrated: false,
    });

    const warmUp = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/healthz");
    release.resolve();
    await warmUp;
  } finally {
    release.resolve();
    await page.unroute(SCRIPT_CHUNKS, holdChunk);
  }
}

for (const { path, nickname } of [
  { path: "/", nickname: "민수" },
  { path: "/r/new", nickname: "지우" },
]) {
  test(`방 만들기 ${path}: 수화 전에 넣은 이름과 출발역 검색어가 수화 뒤에도 남고 방에 저장된다`, async ({ page }) => {
    await typeBeforeHydration(page, path, nickname);
    await expect(stationField(page)).toHaveValue("강남");

    // 포커스가 남은 역 칸은 수화 뒤 목록을 연다. 목록이 열린 동안 나머지 칸은 접근성 트리에서 가려지므로 역을 고른 뒤 이름을 본다.
    await page.getByRole("option", { name: /^강남\s?2호선/ }).click();
    await expect(nameField(page)).toHaveValue(nickname);
    const creation = page.waitForRequest(
      (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/rooms",
    );
    await page.getByRole("button", { name: "방 만들기" }).click();
    expect((await creation).postDataJSON().host).toMatchObject({ nickname, originCode: "k3a" });
    await expect(page).toHaveURL(/\/r\/[0-9a-hjkmnp-tv-z]{10}$/);
  });
}

test("출발역이 담긴 링크(/?o=)는 수화 뒤 방장이 입력 탭으로 바뀌고, 숨은 방 만들기 폼의 역 목록은 열리지 않는다", async ({
  page,
}) => {
  await typeBeforeHydration(page, "/?o=k3a.ryf", "민수");
  await expect(page.getByRole("tab", { name: "방장이 입력" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "각자 입력" })).toHaveAttribute("aria-selected", "false");
});
