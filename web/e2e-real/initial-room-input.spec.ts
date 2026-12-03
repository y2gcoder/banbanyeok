import { expect, test } from "@playwright/test";
import { holdAppScripts } from "./hold-app-scripts";

test("첫 역과 이름을 수화 전에 입력해도 방 만들기 요청에 둘 다 남는다", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("REAL_WEB_URL이 필요합니다.");
  const scripts = await holdAppScripts(page, baseURL);
  try {
    await page.addInitScript(() => {
      localStorage.setItem("banbanyeok:me", JSON.stringify({ code: "ryf", nickname: "기억이름" }));
    });
    // 요청 본문까지 확인하되 이 회귀가 확인하는 방을 서버에 만들지 않는다.
    await page.route("**/api/v1/rooms", (route) => route.abort());
    await page.goto("/r/new", { waitUntil: "commit" });
    const name = page.getByRole("textbox", { name: "내 이름 (선택)" });
    const station = page.getByRole("combobox", { name: "내 출발역" });
    await scripts.held;
    await name.fill("초기이름");
    await station.fill("강남");
    const ready = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/healthz");
    scripts.release();
    await ready;
    await page.getByRole("option", { name: /^강남\s?2호선/ }).click();
    await expect(name).toHaveValue("초기이름");
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/rooms",
    );
    await page.getByRole("button", { name: "방 만들기" }).click();
    expect((await sent).postDataJSON()).toMatchObject({ host: { nickname: "초기이름", originCode: "k3a" } });
  } finally {
    scripts.release();
  }
});
