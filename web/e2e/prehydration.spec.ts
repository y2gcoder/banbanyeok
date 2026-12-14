import { expect, type Page, test } from "@playwright/test";
import { holdAppScripts } from "../e2e-real/hold-app-scripts";
import { RESULT_BUTTONS_WITHOUT_KEY } from "../src/lib/hydration/result-buttons-without-key";

/**
 * 수화 전 입력·탭을 화면마다 하나씩 고치던 일(#268, #275, #296, #309, #311)을 한 검사로 묶는다. 앱 스크립트를 붙잡아 두고 서버가 그린
 * 화면을 조작한 뒤 풀어 준다. 칸·버튼 목록은 서버 HTML에서 읽으므로 새 칸이나 새 키 버튼도 따로 검사를 쓰지 않아도 여기에 들어온다.
 * 감지 코드는 src/lib/hydration에 있다.
 */

/** 결과 화면에 들어오는 길과 모드마다 서버가 그리는 버튼이 다르다(배려 대상 줄, 받은 링크의 '나는 누구?'). */
const RESULT_PATHS = [
  "/result?v=2&o=k3a.ryf&m=f&t=weekday-day",
  "/result?v=2&o=k3a.ryf&m=q&t=weekday-day",
  "/result?v=2&o=k3a.ryf&m=p0&t=weekday-day",
  "/s?v=2&o=k3a.ryf&m=f&t=weekday-day",
  "/s?v=2&o=k3a.ryf&m=p1&t=weekday-day&me=0",
];

/** 서버 HTML을 끝까지 읽었다(앱 스크립트는 아직 붙잡혀 있다). 문서 파싱이 끝나면 readyState가 interactive가 된다. */
const htmlParsed = (page: Page) => page.waitForFunction(() => document.readyState !== "loading");

/** 서버 HTML에서 사람이 조작할 수 있는 칸. 이름 없는 칸(Base UI의 숨은 입력)과 보이지 않는 칸은 뺀다. */
type Control = { index: number; kind: "text" | "date" | "radio"; label: string };

async function serverControls(page: Page): Promise<Control[]> {
  return page.locator("input").evaluateAll((inputs) =>
    inputs.flatMap((element, index): Control[] => {
      const input = element as HTMLInputElement;
      const label = input.getAttribute("aria-label") ?? [...(input.labels ?? [])].map((l) => l.textContent).join(" ");
      if (!label.trim() || input.disabled || input.getClientRects().length === 0) return [];
      if (input.type === "radio") return input.checked ? [] : [{ index, kind: "radio", label }];
      if (input.type === "date") return [{ index, kind: "date", label }];
      if (input.type === "text" || input.type === "search") return [{ index, kind: "text", label }];
      return [];
    }),
  );
}

/** 첫 마운트가 서버를 미리 깨운다(warmUpServer). 이 요청이 나가면 폼이 수화된 것이다. */
const warmUpRequest = (page: Page) =>
  page.waitForRequest((request) => new URL(request.url()).pathname === "/api/healthz");

async function settle(page: Page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 50))));
}

async function enter(page: Page, control: Control): Promise<string> {
  const input = page.locator("input").nth(control.index);
  if (control.kind === "radio") {
    await input.check();
    return "checked";
  }
  if (control.kind === "date") {
    const value = (await input.getAttribute("min")) ?? "2027-01-15";
    await input.fill(value);
    return value;
  }
  const value = control.label.includes("역") ? "강남" : "민수";
  await input.fill(value);
  return value;
}

for (const path of ["/", "/r/new"]) {
  test(`${path}: 수화 전에 넣은 글자·날짜·라디오 선택이 수화 뒤에도 남는다`, async ({ page, baseURL }) => {
    if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
    test.setTimeout(180_000);
    const scripts = await holdAppScripts(page, baseURL);
    await page.goto(path, { waitUntil: "commit" });
    await scripts.held;
    await page.getByRole("button", { name: "방 만들기" }).waitFor({ state: "attached" });
    const controls = await serverControls(page);
    scripts.release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    expect(controls.map((c) => c.kind)).toEqual(expect.arrayContaining(["text", "date", "radio"]));

    // 칸마다 새로 연다: 한 번에 다 넣으면 서로 묶인 칸(요일 칩과 날짜)이 앱 규칙대로 바뀌어 무엇이 유실인지 가릴 수 없다.
    for (const control of controls) {
      await test.step(`${control.kind} ${control.label}`, async () => {
        const held = await holdAppScripts(page, baseURL);
        let value: string;
        const hydrated = warmUpRequest(page);
        try {
          await page.goto(path, { waitUntil: "commit" });
          await held.held;
          value = await enter(page, control);
        } finally {
          held.release();
        }
        await hydrated;
        await settle(page);
        // 첫 마운트 효과(오늘 날짜 등)가 폼을 다시 그려, 상태로 옮기지 않은 값은 이때 지워진다. 칸을 떠나는 처리(blur)까지 거친 뒤 본다.
        await page.locator("body").press("Tab");
        await settle(page);
        const input = page.locator("input").nth(control.index);
        if (value === "checked") await expect(input).toBeChecked({ timeout: 2_000 });
        else await expect(input).toHaveValue(value, { timeout: 2_000 });
        await page.unrouteAll({ behavior: "ignoreErrors" });
      });
    }
  });
}

/** 서울 기준 오늘에서 `days`일 뒤(`YYYY-MM-DD`). */
const seoulDate = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

// 날짜 칩과 달력은 같은 '약속일'을 정한다. 수화 전에 둘 다 건드렸으면 마지막에 고른 쪽이 남아야 한다(DOM 순서가 아니라).
// 이미 골라진 칩을 다시 누르면 input·change가 나지 않으므로 '칩 → 달력 → 칩'도 본다. 칩은 실제 누름(click)으로 고른다.
type DayStep = "칩" | "달력";
const DAY_ORDERS: readonly DayStep[][] = [
  ["달력", "칩"],
  ["칩", "달력"],
  ["칩", "달력", "칩"],
  ["달력", "칩", "달력"],
];
for (const path of ["/", "/r/new"]) {
  for (const steps of DAY_ORDERS) {
    test(`${path}: 수화 전에 약속일을 ${steps.join(" → ")} 순서로 고르면 수화 뒤 상태에 마지막 선택이 남는다`, async ({
      page,
      baseURL,
    }) => {
      if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
      const calendar = page.getByLabel("날짜 선택", { exact: true }).first();
      const tomorrow = page.getByRole("radio", { name: /^내일/ }).first();
      let picked = "";
      const scripts = await holdAppScripts(page, baseURL);
      const hydrated = warmUpRequest(page);
      try {
        await page.goto(path, { waitUntil: "commit" });
        await scripts.held;
        await htmlParsed(page);
        for (const [i, step] of steps.entries()) {
          if (step === "칩") {
            await tomorrow.click();
          } else {
            picked = seoulDate(5 + i);
            await calendar.fill(picked);
          }
        }
      } finally {
        scripts.release();
      }
      await hydrated;
      await settle(page);
      // 칩의 checked와 달력 값은 둘 다 상태(day)에서 그려지므로, 화면이 곧 상태다.
      if (steps.at(-1) === "칩") {
        await expect(tomorrow).toBeChecked();
        await expect(calendar).toHaveValue("");
      } else {
        await expect(calendar).toHaveValue(picked);
        await expect(tomorrow).not.toBeChecked();
      }
    });
  }
}

for (const resultPath of RESULT_PATHS) {
  test(`${resultPath}: 서버 HTML의 누를 수 있는 버튼은 모두 수화 전 탭 키를 갖거나 허용 목록에 있고, 키는 겹치지 않는다`, async ({
    page,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
    const scripts = await holdAppScripts(page, baseURL);
    try {
      await page.goto(resultPath, { waitUntil: "commit" });
      await scripts.held;
      await htmlParsed(page);
      const buttons = await page.locator("button").evaluateAll((elements) =>
        elements.map((element) => {
          const button = element as HTMLButtonElement;
          return {
            key: button.dataset.earlyResultClick ?? null,
            name: (button.getAttribute("aria-label") ?? button.textContent ?? "").trim(),
            pressable: !button.disabled && button.closest("[hidden],[inert]") === null,
          };
        }),
      );
      const withoutKey = buttons.filter((b) => b.pressable && b.key === null).map((b) => b.name);
      expect(withoutKey.filter((name) => !(name in RESULT_BUTTONS_WITHOUT_KEY))).toEqual([]);
      const keys = buttons.flatMap((b) => (b.key === null ? [] : [b.key]));
      expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
    } finally {
      scripts.release();
    }
  });
}

/** 탭 결과로 비교할 화면 상태: 주소, 눌림·펼침 상태, 열린 대화상자와 그 안의 값. */
type ResultState = { url: string; states: string[]; dialogs: string[] };

async function resultState(page: Page): Promise<ResultState> {
  return page.evaluate(() => {
    const label = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40);
    return {
      url: location.pathname + location.search,
      states: [
        ...[...document.querySelectorAll("main details")].map(
          (d, i) => `details ${i} ${(d as HTMLDetailsElement).open}`,
        ),
        ...[
          ...document.querySelectorAll(
            "main [aria-pressed], main [aria-selected], main [aria-expanded], main [aria-checked]",
          ),
        ].map(
          (el) =>
            `${label(el)} ${["aria-pressed", "aria-selected", "aria-expanded", "aria-checked"]
              .map((name) => el.getAttribute(name) ?? "")
              .join("/")}`,
        ),
      ],
      dialogs: [...document.querySelectorAll("[role=dialog], [role=alertdialog]")].map(
        (dialog) =>
          `${label(dialog.querySelector("h2, [id$=title]") ?? dialog)} ${[...dialog.querySelectorAll("input, textarea")]
            .map((input) => (input as HTMLInputElement).value)
            .join("|")}`,
      ),
    };
  });
}

/** 재생 종료(`bby:early-clicks-replayed`)와 재생된 키를 기록한다. 공유 시트가 없는 기기로 둔다(링크 대화상자). */
async function recordReplay(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    const record = { done: false, keys: [] as string[] };
    Object.defineProperty(window, "earlyReplay", { value: record });
    window.addEventListener("bby:early-clicks-replayed", () => {
      record.done = true;
    });
    window.addEventListener(
      "click",
      (event) => {
        const target = event.target instanceof Element ? event.target.closest("[data-early-result-click]") : null;
        if (!event.isTrusted && target instanceof HTMLElement) record.keys.push(target.dataset.earlyResultClick ?? "");
      },
      true,
    );
  });
}

type ReplayWindow = { earlyReplay: { done: boolean; keys: string[] } };
const replayDone = (page: Page) => page.waitForFunction(() => (window as unknown as ReplayWindow).earlyReplay.done);

/** 화면이 더 바뀌지 않을 때의 상태(모드 탭은 새 추천을 받아 다시 그린다). */
async function settledState(page: Page): Promise<ResultState> {
  let previous = await resultState(page);
  for (let i = 0; i < 20; i += 1) {
    await page.waitForLoadState("networkidle");
    await settle(page);
    const next = await resultState(page);
    if (JSON.stringify(next) === JSON.stringify(previous)) return next;
    previous = next;
  }
  return previous;
}

for (const resultPath of RESULT_PATHS) {
  test(`${resultPath}: 키가 붙은 버튼을 수화 전에 한 번 탭하면 수화 뒤 탭과 같은 화면이 된다`, async ({
    page,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("모의 웹 서버 주소가 필요합니다.");
    test.setTimeout(180_000);
    await recordReplay(page);
    const held = await holdAppScripts(page, baseURL);
    await page.goto(resultPath, { waitUntil: "commit" });
    await held.held;
    await htmlParsed(page);
    const keys = await page.locator("button[data-early-result-click]").evaluateAll((buttons) =>
      buttons
        // 접힌 2·3위 줄(<details>)은 JS 없이도 펴지므로 그 안의 버튼도 센다.
        .filter((b) => b.closest("[hidden],[inert]") === null && !(b as HTMLButtonElement).disabled)
        .map((b) => (b as HTMLElement).dataset.earlyResultClick ?? ""),
    );
    held.release();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    expect(keys).toEqual(expect.arrayContaining(["mode-fast", "details"]));

    for (const key of keys) {
      await test.step(key, async () => {
        const button = page.locator(`button[data-early-result-click="${key}"]`);
        /** 접힌 줄 안의 버튼이면 줄을 먼저 편다. 수화 전에도 <details>는 브라우저가 연다. */
        const tap = async () => {
          // 서버 HTML은 나눠 온다. 버튼이 붙기 전에 줄을 찾으면 접힌 줄을 놓친다.
          await button.waitFor({ state: "attached" });
          const row = page.locator("main details").filter({ has: button });
          if ((await row.count()) > 0 && !(await row.evaluate((d) => (d as HTMLDetailsElement).open))) {
            await row.locator("summary").tap();
          }
          await button.tap();
        };

        await page.goto(resultPath);
        await replayDone(page);
        await tap();
        const expected = await settledState(page);

        await page.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        });
        const scripts = await holdAppScripts(page, baseURL);
        try {
          await page.goto(resultPath, { waitUntil: "commit" });
          await scripts.held;
          await tap();
        } finally {
          scripts.release();
        }
        await replayDone(page);
        expect(await page.evaluate(() => (window as unknown as ReplayWindow).earlyReplay.keys)).toEqual([key]);
        await expect.poll(() => resultState(page)).toEqual(expected);
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await page.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        });
      });
    }
  });
}
