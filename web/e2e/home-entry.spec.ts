import { expect, test } from "@playwright/test";
import { horizontalOverflow } from "./support/layout";
import { REGIONAL } from "./support/regions";
import { VIEWPORTS } from "./support/viewports";

test("홈 탭: 각자 입력으로 열리고 방향키로 탭을 오갈 수 있다", async ({ page }) => {
  await page.goto("/");
  const list = page.getByRole("tablist", { name: "방 만드는 방식" });
  const all = list.getByRole("tab", { name: "방장이 입력" });
  const room = list.getByRole("tab", { name: "각자 입력" });
  await expect(list.getByRole("tab")).toHaveText(["각자 입력", "방장이 입력", "후보 비교"]);
  await expect(room).toHaveAttribute("aria-selected", "true");
  await expect(all).toHaveAttribute("aria-selected", "false");
  const panel = page.getByRole("tabpanel", { name: "각자 입력" });
  await expect(panel.getByRole("button", { name: "방 만들기" })).toBeVisible();
  const supportedLines = /수도권 전철 \d+개 노선을 계산해요/;
  const allPanel = page.getByRole("tabpanel", { name: "방장이 입력" });
  await room.focus();
  await page.keyboard.press("ArrowRight");
  await expect(all).toBeFocused();
  await expect(all).toHaveAttribute("aria-selected", "true");
  await expect(allPanel).toBeVisible();
  await expect(allPanel.getByRole("button", { name: supportedLines })).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowLeft");
  await expect(room).toBeFocused();
  await expect(room).toHaveAttribute("aria-selected", "true");
  await expect(all).toHaveAttribute("aria-selected", "false");
  await expect(room).toHaveCSS("outline-width", "2px");
  await page.keyboard.press("Tab");
  await expect(panel).toBeFocused();
  await expect(panel).toContainText("초대 링크로 각자 출발역을 넣어요.");
  await page.keyboard.press("Tab");
  const roomLines = panel.getByRole("button", { name: supportedLines });
  await expect(roomLines).toBeFocused();
  await expect(roomLines).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(roomLines).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByText(/인천자기부상은 아직 계산하지 않아요/)).toBeVisible();
  const busan = panel.getByRole("button", { name: "부산권", exact: true });
  if (REGIONAL) {
    for (const region of ["수도권", "부산권"]) {
      await page.keyboard.press("Tab");
      await expect(panel.getByRole("button", { name: region, exact: true })).toBeFocused();
    }
  }
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("textbox", { name: "내 이름 (선택)" })).toBeFocused();
  await expect(page.getByRole("combobox")).toHaveCount(1);
  await expect(page).toHaveURL(/\/$/);

  if (REGIONAL) {
    await busan.click();
    await expect(panel.getByRole("button", { name: /부산권 전철 \d+개 노선을 계산해요/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(panel.getByText("동해선", { exact: true }).first()).toBeVisible();
  }
  await all.click();
  await expect(allPanel.getByRole("button", { name: supportedLines })).toHaveAttribute("aria-expanded", "false");
});

test("홈 탭: 최대 4명과 두 폼의 서로 다른 초안이 유지된다", async ({ page }) => {
  await page.goto("/");
  const allTab = page.getByRole("tab", { name: "방장이 입력" });
  const roomTab = page.getByRole("tab", { name: "각자 입력" });
  const all = page.getByRole("tabpanel", { name: "방장이 입력" });
  const room = page.getByRole("tabpanel", { name: "각자 입력" });
  await allTab.click();
  await all.getByRole("textbox", { name: "1번째 사람 이름(선택)" }).fill("민수");
  await all.getByRole("combobox", { name: "민수의 출발역" }).fill("강남");
  await page.getByRole("option", { name: /^강남\s?2호선/ }).click();
  const add = all.getByRole("button", { name: /한 명 더 \(최대 4명\)/ });
  await add.click();
  await add.click();
  await expect(add).toHaveCount(0);
  await expect(all.getByRole("combobox")).toHaveCount(4);
  await all.getByRole("textbox", { name: "4번째 사람 이름(선택)" }).fill("서연");

  await roomTab.click();
  const roomName = room.getByRole("textbox", { name: "내 이름 (선택)" });
  const roomStation = room.getByRole("combobox", { name: "내 출발역" });
  await roomName.fill("지연");
  await roomStation.fill("홍대입구");
  await page.getByRole("option", { name: /^홍대입구\s?2호선/ }).click();
  const mode = room.getByRole("radio", { name: /빨리 만나기/ });
  await mode.check();
  await room.getByText("인원 정하기 (선택)").click();
  const count = room.getByRole("button", { name: "3명", exact: true });
  await count.click();

  await allTab.click();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await expect(all).toContainText("내 출발역과 친구의 출발역을 함께 넣어요.");
  await expect(all.getByRole("combobox", { name: "민수의 출발역" })).toHaveValue("강남");
  await expect(all.getByRole("textbox", { name: "4번째 사람 이름(선택)" })).toHaveValue("서연");
  await roomTab.click();
  await expect(roomName).toHaveValue("지연");
  await expect(roomStation).toHaveValue("홍대입구");
  await expect(mode).toBeChecked();
  await expect(count).toHaveAttribute("aria-pressed", "true");
});

test("기존 기기 폭에서 홈 탭 셋은 같은 폭이고 이름은 한 줄, 360px부터는 아이콘과 이름도 한 줄이다", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const tabs = page.getByRole("tablist", { name: "방 만드는 방식" }).getByRole("tab");
  for (const { width, height } of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    const positions = await tabs.evaluateAll((elements) =>
      elements.map((tab) => {
        const { left, right, width, top } = tab.getBoundingClientRect();
        const icon = tab.querySelector("svg")?.getBoundingClientRect();
        const label = tab.querySelector("span");
        if (!label) throw new Error("탭 이름을 찾지 못했어요");
        const labelBounds = label.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(label);
        return {
          top,
          width,
          labelLines: new Set(Array.from(text.getClientRects(), (line) => line.top)).size,
          inline: !!icon && left <= icon.left && icon.right <= labelBounds.left && labelBounds.right <= right,
        };
      }),
    );
    expect(positions).toHaveLength(3);
    for (const position of positions.slice(1)) {
      expect(position.width).toBeCloseTo(positions[0]?.width ?? 0, 1);
      expect(position.top).toBe(positions[0]?.top);
    }
    expect(
      positions.map(({ labelLines }) => labelLines),
      `${width}×${height} 탭 이름 줄 수`,
    ).toEqual([1, 1, 1]);
    // 320px에서는 탭 셋이 한 줄에 다 들어가지 않는 탭만 아이콘을 이름 위에 둔다(탭 안의 줄바꿈 규칙).
    if (width >= 360) {
      expect(
        positions.every(({ inline }) => inline),
        `${width}×${height}`,
      ).toBe(true);
    }
  }
  const selected = tabs.filter({ hasText: "각자 입력" });
  await expect(selected).toHaveAttribute("aria-selected", "true");
  await expect(selected).toHaveCSS("background-color", "rgb(255, 243, 198)");
  await expect(selected).toHaveCSS("color", "rgb(22, 32, 27)");
  await expect(selected.locator("svg")).toHaveCSS("fill", "rgb(245, 197, 24)");
});

test("320 CSS px에서 기본 글자를 두 배로 키워도 홈 탭 이름과 터치 영역이 들어간다", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
  await page.goto("/");
  await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  await page.evaluate(() => document.fonts.ready);

  const list = page.getByRole("tablist", { name: "방 만드는 방식" });
  const all = list.getByRole("tab", { name: "방장이 입력" });
  const room = list.getByRole("tab", { name: "각자 입력" });
  const expectTabsFit = async () => {
    expect(await horizontalOverflow(page)).toEqual([]);
    const positions = await list.getByRole("tab").evaluateAll((tabs) =>
      tabs.map((tab) => {
        const { left, right, top, bottom, width, height } = tab.getBoundingClientRect();
        const icon = tab.querySelector("svg");
        const label = tab.querySelector("span");
        if (!icon || !label) throw new Error("탭 아이콘과 이름을 찾지 못했어요");
        const text = document.createRange();
        text.selectNodeContents(label);
        const content = [icon.getBoundingClientRect(), ...text.getClientRects()];
        return {
          left,
          right,
          width,
          height,
          contentFits: content.every((r) => r.left >= left && r.right <= right && r.top >= top && r.bottom <= bottom),
        };
      }),
    );
    expect(positions).toHaveLength(3);
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i - 1]?.right).toBeLessThanOrEqual(positions[i]?.left ?? 0);
    }
    for (const position of positions) {
      expect(position.width).toBeGreaterThanOrEqual(44);
      expect(position.height).toBeGreaterThanOrEqual(44);
      expect(position.contentFits).toBe(true);
    }
    await all.click({ trial: true });
    await room.click({ trial: true });
  };

  await expectTabsFit();
  await room.focus();
  await expect(room).toBeFocused();
  await expect(room).toHaveAttribute("aria-selected", "true");
  await expect(room).toHaveCSS("outline-style", "solid");
  await expectTabsFit();
  await page.keyboard.press("ArrowRight");
  await expect(all).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tabpanel", { name: "방장이 입력" })).toBeFocused();
});
