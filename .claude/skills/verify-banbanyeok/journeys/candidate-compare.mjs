import { readFileSync } from "node:fs";
import { gotoHydrated, ogMeta, pickStation, ROOM_URL, roomIdOf } from "./lib.mjs";

// features/candidate-compare.md: 방장이 고른 후보 2~5곳 중 어디가 공평한지 견주는 방(#286).
// 수도권 방은 5장 카드·후보 밖 한 줄·정하기·미리보기·내 방 목록·다시 만들기를, 부산권 방은 토요일로 바꿀 때 빠지는 후보를 묻는 화면과
// 토요일에 계산되지 않아 흐리게 보이는 후보를 본다.
const CANDIDATES = ["왕십리", "종로3가", "잠실", "합정", "신도림"];

export default async ({ page, step, expect, db, newPerson, note }) => {
  const press = async (locator) => {
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await locator.tap();
    else await locator.click();
  };
  const compare = page.getByRole("tabpanel", { name: "후보 비교" });
  // 자동완성 목록은 탭 패널 밖(포털)에 그려지므로 그 화면(page)에서 찾는다.
  const addCandidate = async (target, name) => {
    await target.getByRole("combobox", { name: /^(첫 후보|\d번째 후보)/ }).fill(name);
    const page = target.page();
    await page
      .getByRole("option")
      .filter({ has: page.getByText(name, { exact: true }) })
      .first()
      .click();
  };
  const join = async (person, roomId, nickname, query, option) => {
    await person.goto(`/r/${roomId}`);
    await person.getByRole("textbox", { name: "내 이름 (선택)" }).fill(nickname);
    await pickStation(person, "내 출발역", query, option);
    await person.getByRole("button", { name: "참여하기" }).click();
  };
  // 메타 태그의 그림 주소는 사이트 주소(설정의 origin)를 쓰므로 경로만 꺼내 이 실행의 웹에서 연다.
  const ogImage = async (html) => {
    const raw = /property="og:image" content="([^"]+)"/.exec(html)?.[1];
    if (!raw) return null;
    const url = new URL(raw.replaceAll("&amp;", "&"));
    return `${url.pathname}${url.search}`;
  };
  const ogTitle = async (html) => /property="og:title" content="([^"]+)"/.exec(html)?.[1] ?? null;

  await step("home-three-tabs", async () => {
    await gotoHydrated(page, "/");
    const tabs = page.getByRole("tablist", { name: "방 만드는 방식" });
    await expect(tabs.getByRole("tab")).toHaveText(["각자 입력", "방장이 입력", "후보 비교"]);
    for (const tab of await tabs.getByRole("tab").all()) {
      const box = await tab.boundingBox();
      expect(box?.height ?? 0, "탭은 44px 이상").toBeGreaterThanOrEqual(44);
    }
  });

  await step("candidate-tab", async () => {
    await press(page.getByRole("tab", { name: "후보 비교" }));
    await expect(compare.getByRole("group", { name: "비교할 후보 역" })).toBeVisible();
    await expect(compare.getByRole("group", { name: "추천 기준" })).toHaveCount(0);
  });

  await step("candidate-pick", async () => {
    await compare.getByRole("textbox", { name: "내 이름 (선택)" }).fill("민수");
    await pickStation(page, "내 출발역", "강남", /^강남\s?2호선/);
    for (const name of CANDIDATES) await addCandidate(compare, name);
    await expect(compare.getByRole("list", { name: "고른 후보" }).getByRole("listitem")).toHaveCount(5);
    await expect(compare.getByText("후보는 5곳까지 고를 수 있어요.")).toBeVisible();
  });

  await step("host-room", async () => {
    await press(compare.getByRole("button", { name: "방 만들기" }));
    await expect(page).toHaveURL(ROOM_URL);
    await expect(page.getByRole("list", { name: "비교하는 후보" })).toContainText(CANDIDATES.join(""));
    await expect(page.getByText("후보 5곳 중 공평하게")).toBeVisible();
    // 공유 칸 안내는 실제로 보낼 미리보기에 실리는 것만 말한다(#292).
    await expect(
      page.getByText(
        "카톡 미리보기에 고른 후보 역 이름, 출발역을 넣은 인원이 보여요. 이미 보낸 미리보기는 나중에 바뀌지 않아요.",
        {
          exact: false,
        },
      ),
    ).toBeVisible();
  });
  const roomId = roomIdOf(page);
  note("room-id", roomId);
  db("room-row", `select mode, favor_draw, region, candidate_station_codes from rooms where id = '${roomId}'`);

  // 모으는 중의 링크 미리보기(결정 8): 후보 이름이 담긴 초대 문구와 그림.
  const viewer = await newPerson();
  const shareVersion = async () => (await (await page.request.get(`/api/v1/rooms/${roomId}`)).json()).shareVersion;
  await step(
    "preview-invite",
    async () => {
      const html = await (await viewer.request.get(`/r/${roomId}?sv=${await shareVersion()}`)).text();
      const title = await ogTitle(html);
      note("preview-invite-title", title ?? "");
      expect(title).toContain("왕십리·종로3가·잠실·합정·신도림 중 어디가 공평할까요?");
      const description = ogMeta(html, "og:description");
      note("preview-invite-description", description ?? "");
      expect(description).toBe(
        "1명이 출발역을 넣었어요. 내 출발역도 넣으면 후보 5곳 중 공평한 역을 지하철 시간으로 찾아요.",
      );
      const image = await ogImage(html);
      expect(image, "모으는 중에도 후보 초대 그림").toContain("dv=invite");
      await viewer.goto(image ?? "");
    },
    { page: viewer },
  );

  const friend = await newPerson();
  await step(
    "friend-join-screen",
    async () => {
      await friend.goto(`/r/${roomId}`);
      await expect(friend.getByRole("list", { name: "비교하는 후보" })).toBeVisible();
      await expect(friend.getByRole("heading", { name: "나도 출발역 넣기" })).toBeVisible();
    },
    { page: friend },
  );
  await step(
    "friend-joined",
    async () => {
      await join(friend, roomId, "지영", "ㅎㄷㅇㄱ", /^홍대입구\s?2호선/);
      await expect(friend.getByRole("heading", { name: "후보 5곳 비교" })).toBeVisible();
    },
    { page: friend },
  );
  const third = await newPerson();
  await step(
    "third-joined",
    async () => {
      await join(third, roomId, "하늘", "노원", /^노원\s?4호선/);
      await expect(third.getByRole("article")).toBeVisible();
    },
    { page: third },
  );

  await step("result-five-cards", async () => {
    await page.reload();
    const result = page.getByRole("region", { name: "후보 5곳 비교" });
    await expect(result.getByRole("article")).toBeVisible({ timeout: 30_000 });
    await expect(result.getByRole("region", { name: "다른 후보" }).locator("details")).toHaveCount(4);
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "사다리로 정하기" })).toHaveCount(0);
  });
  await step("outside-line", async () => {
    const outside = page.getByRole("complementary", { name: "후보 밖 비교" });
    await expect(outside).toContainText("후보 밖이라면");
    await expect(outside.getByRole("button")).toHaveCount(0);
    await outside.scrollIntoViewIfNeeded();
    note("outside-line", (await outside.textContent()) ?? "");
  });

  await step("decided", async () => {
    await press(page.getByRole("article").getByRole("button", { name: "이 역으로 정했어요" }));
    await expect(page.getByRole("heading", { name: "왕십리에서 만나요" })).toBeVisible();
    await expect(page.getByRole("region", { name: "실제로 어디서 만났어요?" })).toHaveCount(0);
  });
  db("decision", `select decided_station from rooms where id = '${roomId}'`);

  await step(
    "preview-decided",
    async () => {
      const html = await (await viewer.request.get(`/r/${roomId}?sv=${await shareVersion()}`)).text();
      note("preview-decided-title", (await ogTitle(html)) ?? "");
      const image = await ogImage(html);
      expect(image).toContain(`/r/${roomId}/og?`);
      await viewer.goto(image ?? "");
    },
    { page: viewer },
  );

  // 처리방침 시행일(REVISION_DATE)부터 7일 안내. 화면 날짜는 브라우저가 정하므로 시행일 낮으로 시계를 맞춘다.
  const notice = await newPerson();
  await notice.clock.setFixedTime(new Date("2026-12-05T12:00:00+09:00"));
  await step(
    "privacy-notice-home",
    async () => {
      await notice.goto("/");
      await expect(notice.getByText(/개인정보 처리방침이 .*부터 바뀌었습니다/)).toBeVisible();
    },
    { page: notice },
  );
  await step(
    "privacy-notice-page",
    async () => {
      // /privacy의 안내 상자는 서버 시각으로 정한다(브라우저 시계로 앞당길 수 없다). 시행일 전에는 본문 15항의 새 이력만 본다.
      await notice.goto("/privacy");
      const history = notice.getByText("'후보 비교' 방을 더했습니다", { exact: false });
      await expect(history).toBeVisible();
      await history.scrollIntoViewIfNeeded();
    },
    { page: notice },
  );

  await step("my-rooms", async () => {
    await page.getByRole("link", { name: "반반역", exact: true }).click();
    const list = page.getByRole("region", { name: "이 기기에서 만든 방" });
    await expect(list.getByRole("link", { name: /후보 5곳 비교 · 만날 역/ })).toBeVisible();
    await list.scrollIntoViewIfNeeded();
  });

  // 다시 만들기는 방을 만들지 않는다. 다른 여정이 같은 DB에 방을 만들 수 있으므로 전체 방 수가 아니라 이 화면의 만들기 요청을 센다.
  const createRequests = [];
  const countCreate = (request) => {
    if (
      request.method() === "POST" &&
      /\/api\/v1\/(candidate-|filled-|draw-)?rooms$/.test(new URL(request.url()).pathname)
    )
      createRequests.push(request.url());
  };
  page.on("request", countCreate);
  await step("recreate", async () => {
    await page.goto(`/r/${roomId}`);
    await press(page.getByRole("link", { name: "이 모임 다시 만들기" }));
    await expect(page).toHaveURL(new RegExp(`/\\?recreate=${roomId}$`));
    await expect(page.getByRole("tab", { name: "후보 비교" })).toHaveAttribute("aria-selected", "true");
    const picked = compare.getByRole("list", { name: "고른 후보" }).getByRole("listitem");
    await expect(picked).toHaveCount(5);
    for (const [i, name] of CANDIDATES.entries()) await expect(picked.nth(i)).toContainText(`${i + 1}${name}`);
    await expect(compare.getByRole("combobox", { name: "내 출발역" })).toHaveValue("강남");
  });
  page.off("request", countCreate);
  expect(createRequests, "다시 만들기는 방을 만들지 않는다").toEqual([]);
  const stored = await page.evaluate((id) => window.localStorage.getItem(`bby.recreate.${id}`), roomId);
  note("recreate-settings", stored ?? "");
  expect(JSON.parse(stored ?? "{}")).toMatchObject({ kind: "candidate", mode: "fair" });

  // 부산권 토요일: 배차를 확인하지 못한 계통(지금은 동해선·부산김해경전철)만 지나는 만날 역은 그 구분에 계산되지 않아 고를 수 없다.
  // 역 목록은 웹 색인의 regionCoverage(토요일 낮, 지원하지 않는 출발역)와 만날 역에서 구한다(데이터가 바뀌면 따라간다).
  const blockedOnSaturday = saturdayBlockedNames();
  note("busan-saturday-blocked", blockedOnSaturday.join(", "));
  // 여정은 계산되지 않는 역 셋을 쓴다(처음 고르는 둘, 묻는 동안 더 고르는 하나). 데이터가 바뀌어 셋보다 적으면 여기서 이유와 함께 멈춘다.
  expect(
    blockedOnSaturday.length,
    `전제: 부산권 토요일 낮에 계산되지 않는 만날 역이 세 곳 이상이어야 한다(지금 ${blockedOnSaturday.length}곳: ${blockedOnSaturday.join(", ")})`,
  ).toBeGreaterThanOrEqual(3);
  const [firstBlocked, secondBlocked, thirdBlocked] = blockedOnSaturday;
  const busan = await newPerson();
  const busanCompare = busan.getByRole("tabpanel", { name: "후보 비교" });
  const saturdayChip = busanCompare.getByRole("radio", { name: /^이번 토요일/ });
  const focusedName = () =>
    busan.evaluate(() => {
      const el = document.activeElement;
      return `${el?.tagName} ${el?.getAttribute("aria-label") ?? el?.closest("label")?.textContent ?? el?.textContent ?? ""}`.trim();
    });
  await step(
    "busan-pick-weekday",
    async () => {
      await gotoHydrated(busan, "/");
      await busan.getByRole("tab", { name: "후보 비교" }).click();
      await busanCompare.getByRole("button", { name: "부산권" }).click();
      await busanCompare.getByRole("textbox", { name: "내 이름 (선택)" }).fill("수진");
      await pickStation(busan, "내 출발역", "서면", /^서면/);
      for (const name of [firstBlocked, secondBlocked, "부산", "해운대"]) await addCandidate(busanCompare, name);
    },
    { page: busan },
  );
  const question = busanCompare.getByText(/시간표 준비 중이라 후보에서 빠져요\. 바꿀까요\?/);
  await step(
    "busan-saturday-question",
    async () => {
      await saturdayChip.click();
      await expect(question).toBeVisible();
      await expect(question).toContainText(`${firstBlocked}·${secondBlocked}`);
      await expect(question).toBeFocused();
      await expect(saturdayChip).not.toBeChecked();
      note("busan-saturday-question", (await question.textContent()) ?? "");
    },
    { page: busan },
  );
  // 취소하면 날짜와 후보가 그대로이고 초점이 누른 날짜 칩으로 돌아온다(문서 맨 앞으로 떨어지지 않는다).
  await step(
    "busan-question-cancelled",
    async () => {
      await busanCompare.getByRole("button", { name: "취소" }).click();
      await expect(question).toHaveCount(0);
      await expect(saturdayChip).not.toBeChecked();
      await expect(saturdayChip).toBeFocused();
      await expect(busanCompare.getByRole("list", { name: "고른 후보" }).getByRole("listitem")).toHaveCount(4);
      note("busan-focus-after-cancel", await focusedName());
    },
    { page: busan },
  );
  // 묻는 동안 계산되지 않는 후보를 더 고르면 질문이 그 후보까지 센다.
  await step(
    "busan-question-updated",
    async () => {
      await saturdayChip.click();
      await expect(question).toBeVisible();
      await addCandidate(busanCompare, thirdBlocked);
      await expect(question).toContainText(`${firstBlocked}·${secondBlocked}·${thirdBlocked}`);
      note("busan-question-updated", (await question.textContent()) ?? "");
    },
    { page: busan },
  );
  await step(
    "busan-saturday-confirmed",
    async () => {
      await busanCompare.getByRole("button", { name: "바꾸기" }).click();
      await expect(saturdayChip).toBeChecked();
      await expect(saturdayChip).toBeFocused();
      const picked = busanCompare.getByRole("list", { name: "고른 후보" }).getByRole("listitem");
      await expect(picked).toHaveCount(2);
      await expect(picked.nth(0)).toContainText("부산");
      await expect(picked.nth(1)).toContainText("해운대");
      note("busan-focus-after-confirm", await focusedName());
    },
    { page: busan },
  );
  for (const [index, name] of blockedOnSaturday.entries()) {
    await step(
      `busan-saturday-dimmed-${index + 1}`,
      async () => {
        const field = busanCompare.getByRole("combobox", { name: "3번째 후보 (선택)" });
        await field.fill(name);
        const option = busan
          .getByRole("option")
          .filter({ has: busan.getByText(name, { exact: true }) })
          .first();
        await expect(option).toHaveAttribute("aria-disabled", "true");
        await expect(option).toHaveAccessibleName(new RegExp(`${name}.*시간표 준비 중이라 비교할 수 없어요`));
        note(`busan-saturday-dimmed-${index + 1}`, (await option.textContent()) ?? "");
      },
      { page: busan },
    );
    await busan.keyboard.press("Escape");
  }
  // 토요일 01:00은 금요일 운행일의 밤이라 토요일에 계산되지 않는 역도 고를 수 있다. 시각을 빼면 토요일 밤이 되어 묻는다.
  await step(
    "busan-time-question",
    async () => {
      await busanCompare.getByRole("combobox", { name: "3번째 후보 (선택)" }).fill("");
      await busanCompare.getByRole("button", { name: "+ 정확한 시각 넣기" }).click();
      await busanCompare.getByLabel("시각").fill("01:00");
      await addCandidate(busanCompare, firstBlocked);
      await busanCompare.getByRole("button", { name: "정확한 시각 빼기" }).click();
      await expect(question).toContainText(firstBlocked);
      note("busan-time-question", (await question.textContent()) ?? "");
    },
    { page: busan },
  );
  // 취소하면 시각 칸과 값이 그대로다(칸만 닫히고 값이 숨은 채 남지 않는다).
  await step(
    "busan-time-cancelled",
    async () => {
      await busanCompare.getByRole("button", { name: "취소" }).click();
      const toggle = busanCompare.getByRole("button", { name: "정확한 시각 빼기" });
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(toggle).toBeFocused();
      await expect(busanCompare.getByLabel("시각")).toBeVisible();
      await expect(busanCompare.getByLabel("시각")).toHaveValue("01:00");
    },
    { page: busan },
  );
  const createdBody = busan.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname.endsWith("/candidate-rooms"),
  );
  await step(
    "busan-room",
    async () => {
      await busanCompare.getByRole("button", { name: "방 만들기" }).click();
      await expect(busan).toHaveURL(ROOM_URL);
    },
    { page: busan },
  );
  const submitted = JSON.parse((await createdBody).postData() ?? "{}");
  note("busan-submitted", JSON.stringify({ meetingDate: submitted.meetingDate, meetingTime: submitted.meetingTime }));
  expect(submitted.meetingTime, "보이는 시각 그대로 보낸다").toBe("01:00");
  const busanId = roomIdOf(busan);
  const busanFriend = await newPerson();
  await step(
    "busan-friend-joined",
    async () => {
      await join(busanFriend, busanId, "도윤", "해운대", /^해운대/);
      await expect(busanFriend.getByRole("heading", { name: "후보 3곳 비교" })).toBeVisible();
    },
    { page: busanFriend },
  );
  // 계산되지 않는 역을 고를 수 없으므로 화면으로 만든 방에는 '일부만 갈 수 있는 후보' 묶음이 생기지 않는다(묶음은 컴포넌트 테스트가 본다).
  await step(
    "busan-result",
    async () => {
      await busan.reload();
      await expect(busan.getByRole("region", { name: "후보 3곳 비교" }).getByRole("article")).toBeVisible({
        timeout: 30_000,
      });
      await expect(busan.getByRole("region", { name: "일부만 갈 수 있는 후보" })).toHaveCount(0);
    },
    { page: busan },
  );
  db(
    "busan-room-row",
    `select region, meeting_date, meeting_time, candidate_station_codes from rooms where id = '${busanId}'`,
  );
};

/** 웹 색인에서 부산권 토요일 낮에 계산되지 않는 만날 역 이름(지원하지 않는 출발역 ∩ 만날 역). */
function saturdayBlockedNames() {
  const index = JSON.parse(
    readFileSync(new URL("../../../../web/src/lib/stations/index.gen.json", import.meta.url), "utf8"),
  );
  const coverage = index.regions?.find((r) => r.id === "busan")?.coverage?.["saturday-day"];
  const unsupported = new Set(coverage?.unsupportedOrigins ?? []);
  const names = new Map(index.stations.map((row) => [row[0], row[1]]));
  return index.meeting.filter((code) => unsupported.has(code)).map((code) => names.get(code));
}
