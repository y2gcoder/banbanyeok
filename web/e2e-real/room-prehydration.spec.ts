import { expect, type Route, test } from "@playwright/test";

/**
 * 방 만들기 폼이 수화 전에 받은 입력을 지킨다(#266, #267). JS 청크를 붙잡아 두고 서버가 그린 폼에 입력한 뒤 풀어 준다.
 * 수화가 이름·출발역 칸을 빈 값으로 되돌리면 실패한다.
 */
const SCRIPT_CHUNKS = "**/_next/static/**/*.js";

for (const { path, nickname } of [
  { path: "/", nickname: "민수" },
  { path: "/r/new", nickname: "지우" },
]) {
  test(`방 만들기 ${path}: 수화 전에 넣은 이름과 출발역 검색어가 수화 뒤에도 남고 방에 저장된다`, async ({ page }) => {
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
    const name = page.getByRole("textbox", { name: "내 이름 (선택)" });
    const station = page.getByRole("combobox", { name: "내 출발역" });
    await page.route(SCRIPT_CHUNKS, holdChunk);
    try {
      await page.goto(path, { waitUntil: "commit" });
      await name.fill(nickname);
      await station.fill("강남");
      expect({ heldChunks: heldChunks > 0, hydrated }, "입력은 수화 전에 끝난다").toEqual({
        heldChunks: true,
        hydrated: false,
      });

      const warmUp = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/healthz");
      release.resolve();
      await warmUp;
      await expect(station).toHaveValue("강남");
    } finally {
      release.resolve();
      await page.unroute(SCRIPT_CHUNKS, holdChunk);
    }

    // 포커스가 남은 역 칸은 수화 뒤 목록을 연다. 목록이 열린 동안 나머지 칸은 접근성 트리에서 가려지므로 역을 고른 뒤 이름을 본다.
    await page.getByRole("option", { name: /^강남\s?2호선/ }).click();
    await expect(name).toHaveValue(nickname);
    const creation = page.waitForRequest(
      (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/rooms",
    );
    await page.getByRole("button", { name: "방 만들기" }).click();
    expect((await creation).postDataJSON().host).toMatchObject({ nickname, originCode: "k3a" });
    await expect(page).toHaveURL(/\/r\/[0-9a-hjkmnp-tv-z]{10}$/);
  });
}
