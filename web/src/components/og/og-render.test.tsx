import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { RoomPreview } from "@/lib/api/types";
import { missingGlyphs, ogSafeName } from "@/lib/copy/og-coverage";
import { OG_COLORS, OG_HEIGHT, OG_TEXT, OG_WIDTH } from "@/lib/copy/og-text";
import { toResultView } from "@/lib/result/view-model";
import { ROOM_PREVIEW_LAST_TRAIN, roomShareCopy } from "@/lib/room/share-copy";
import { ogFonts } from "@/lib/seo/og-font";
import { buildPairPages } from "@/lib/seo/pair-pages";
import { parseSeoPairs } from "@/lib/seo/pairs";
import { scoreboardCardData } from "@/lib/share-card/scoreboard-card-data";
import { sharedCardData, sharedPreview } from "@/lib/share-card/shared-preview";
import { stationByCode } from "@/lib/stations";
import fixture from "../../../fixtures/seo-pairs.json";
import { InviteCard } from "./invite-card";
import { PairCard } from "./pair-card";
import {
  ROOM_CANDIDATE_INVITE,
  ROOM_CANDIDATE_RESULT,
  ROOM_CASES,
  ROOM_DRAW_TEASER,
  ROOM_HOST_ENTERED,
  ROOM_INVITE_CASES,
} from "./room-card.cases";
import { ScoreboardCard } from "./scoreboard-card";
import { SharedCard } from "./shared-card";
import { SHARED_CASES } from "./shared-card.cases";
import { SiteCard } from "./site-card";

/** 있으면 공유 링크 그림을 이 폴더에 PNG로 남긴다(PR 화면 캡처용: OG_SCREENS_DIR=../docs/setup/v1-screens pnpm exec vitest run og-render). */
const screensDir = process.env.OG_SCREENS_DIR;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function render(element: React.ReactElement) {
  const response = new ImageResponse(element, { width: OG_WIDTH, height: OG_HEIGHT, fonts: await ogFonts() });
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { response, bytes, view: new DataView(bytes.buffer) };
}

function expectPng({ response, bytes, view }: Awaited<ReturnType<typeof render>>) {
  expect(response.headers.get("content-type")).toBe("image/png");
  expect([...bytes.slice(0, 8)]).toEqual(PNG_SIGNATURE);
  expect(view.getUint32(16)).toBe(OG_WIDTH); // IHDR 너비
  expect(view.getUint32(20)).toBe(OG_HEIGHT);
  expect(bytes.length).toBeGreaterThan(5_000);
}

describe("OG 이미지 그리기(satori)", () => {
  const { pages } = buildPairPages(parseSeoPairs(fixture));

  it("조합 페이지 이미지는 1200×630 PNG", async () => {
    for (const page of pages) {
      const drawn = await render(<PairCard page={page} />);
      expectPng(drawn);
      if (screensDir) writeFileSync(join(screensDir, `og-pair-${page.slug}.png`), drawn.bytes);
    }
  });

  it("두 OG에서 가운데만 다른 별명은 처음 갈리는 글자부터 남겨 구별한다(공평·빨리 만나기·정한 역)", async () => {
    const labels = ["우리회사서울영업일팀민지", "우리회사서울영업이팀민지"] as const;
    const SPLIT = ["…일팀민지", "…이팀민지"];
    const sample = SHARED_CASES.find((c) => c.id === "two-even-middle");
    if (!sample) throw new Error("두 사람 표본 필요");
    const result = structuredClone(sample.result);
    result.participants.forEach((p, i) => {
      p.shortLabel = labels[i] ?? p.shortLabel;
    });
    const room = ROOM_CASES.find((c) => c.id === "room-decided")?.preview;
    if (room?.stage !== "decided") throw new Error("정한 방 필요");
    const times = labels.map((label, i) => ({ label, seconds: 1261 + 60 * i }));
    const station = { ...room.station, times };
    for (const mode of ["fair", "fast"] as const) {
      const score = scoreboardCardData(toResultView({ ...result, mode }), sample.state);
      const card = roomShareCopy({ ...room, station, stage: "result", basis: { mode, favorLabel: null } }).card;
      if (!score || !card) throw new Error("공유 그림 값 필요");
      for (const [id, element] of [
        ["shared", <ScoreboardCard key="shared" data={score} />],
        ["room", <SharedCard key="room" data={card} />],
      ] as const) {
        const markup = renderToStaticMarkup(element);
        for (const name of SPLIT) expect(markup).toContain(`>${name}</span>`);
        expect(markup).not.toContain("참가자");
        if (screensDir) writeFileSync(join(screensDir, `collision-${id}-${mode}.png`), (await render(element)).bytes);
      }
    }
    const decided = roomShareCopy({ ...room, station, decidedBy: labels[1] }).card;
    if (!decided) throw new Error("정한 역 그림 필요");
    const markup = renderToStaticMarkup(<SharedCard data={decided} />);
    for (const name of SPLIT) expect(markup).toContain(`>${name}</span>`);
    expect(markup).toContain("…이팀민지가 정했어요");
  });

  it("4명 칸에서 폭을 맞춘 뒤에만 겹치는 이름도 칸과 문장이 같은 사람을 부른다(누구 쪽으로)", async () => {
    const labels = ["가나다라마바사아자차", "가나다라마바카아자차"];
    const sample = SHARED_CASES.find((c) => c.id === "four-fast");
    if (!sample) throw new Error("4명 표본 필요");
    const result = structuredClone(sample.result);
    result.participants.forEach((p, i) => {
      p.shortLabel = labels[i] ?? p.shortLabel;
    });
    const score = scoreboardCardData(toResultView({ ...result, mode: "favor" }), {
      ...sample.state,
      mode: "favor",
      favorIndex: 1,
    });
    if (!score) throw new Error("공유 그림 값 필요");
    expect(score.banban ?? null).toBeNull();
    const markup = renderToStaticMarkup(<ScoreboardCard data={score} />);
    expect(markup).toContain(">…사아자차</span>");
    expect(markup).toContain(">…카아자차</span>");
    expect(markup).not.toContain("참가자");
    expect(score.modeLine).toContain("가나다라마바카아자차");
    if (screensDir)
      writeFileSync(
        join(screensDir, "collision-four-favor.png"),
        (await render(<ScoreboardCard data={score} />)).bytes,
      );
  });

  it.each(["fast", "favor"] as const)("4명 %s PNG에서 넓고 좁은 별명이 각 칸 안에 구별되어 그려진다", async (mode) => {
    const sample = SHARED_CASES.find((c) => c.id === "four-fast");
    if (!sample) throw new Error("4명 표본 필요");
    let seed = 202;
    function mixedName() {
      return Array.from({ length: 8 }, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return "WMiIl%"[(seed >>> 16) % 6];
      }).join("");
    }
    for (const prefix of ["WWWWWWWW", mixedName(), mixedName(), mixedName()]) {
      const labels = [`${prefix}W`, `${prefix}M`, `${mixedName()}i`, `${mixedName()}l`];
      const result = structuredClone(sample.result);
      result.participants.forEach((p, i) => {
        p.shortLabel = labels[i] ?? p.shortLabel;
      });
      const score = scoreboardCardData(toResultView({ ...result, mode }), { ...sample.state, mode, favorIndex: 1 });
      if (!score) throw new Error("공유 그림 값 필요");
      const { bytes } = await render(<ScoreboardCard data={score} />);
      const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      // 숫자판 중간에서 이름만 muted 색이다. 네 칸의 같은 상대 좌표로 잉크 픽셀을 옮겨 비교한다.
      const ink = Buffer.from(OG_COLORS.muted.slice(1), "hex");
      const masks = labels.map((_, i) => {
        const column = 64 + i * 268;
        const left = column + 32 + (i === 0 ? 0 : 25);
        const points: number[] = [];
        for (let y = 190; y < 360; y++) {
          for (let x = column; x < column + 268; x++) {
            const offset = (y * info.width + x) * info.channels;
            if (!data.subarray(offset, offset + 3).equals(ink)) continue;
            points.push(y * info.width + x - left);
            if (x < left || x >= left + 206) throw new Error(`이름 칸 밖에 픽셀: ${x}, ${y}`);
          }
        }
        expect(points.length).toBeGreaterThan(0);
        return points.join(",");
      });
      expect(new Set(masks).size).toBe(4);
    }
  });

  it("사이트 기본 이미지", async () => {
    const drawn = await render(<SiteCard />);
    expectPng(drawn);
    if (screensDir) writeFileSync(join(screensDir, "og-site.png"), drawn.bytes);
  });

  it("공유 링크 이미지: 정해 둔 경우 전부(2·3·4명, 긴 별칭, 같은 역, 0분, 빠른·누구 쪽으로, 기준 문구, 긴 역 이름, 1시간 넘음)", async () => {
    for (const c of SHARED_CASES) {
      const view = toResultView(c.result);
      const data = sharedCardData(view, c.state);
      if (!data) throw new Error(`${c.id}: 그림 데이터 없음`);
      expect(missingGlyphs(data.people.map((p) => p.lastTrain ?? "").join("")), c.id).toEqual([]);
      const drawn = await render(<SharedCard data={data} />);
      expectPng(drawn);
      if (screensDir) writeFileSync(join(screensDir, `og-${c.id}.png`), drawn.bytes);
    }
  });

  it("공유 링크 이미지 A 숫자판(/s/og): 정해 둔 경우 전부, 글꼴에 없는 글자 없음", async () => {
    for (const c of SHARED_CASES) {
      const view = toResultView(c.result);
      const data = scoreboardCardData(view, c.state);
      if (!data) throw new Error(`${c.id}: 그림 데이터 없음`);
      const text = [
        data.stationName,
        data.suffix ?? "",
        data.modeLine,
        data.compareLine ?? "",
        data.basisLine ?? "",
        data.title ?? "",
        ...data.people.map((p) => p.name),
        ...data.people.map((p) => p.lastTrain ?? ""),
      ].join("");
      expect(missingGlyphs(text), c.id).toEqual([]);
      const drawn = await render(<ScoreboardCard data={data} />);
      expectPng(drawn);
      if (screensDir) writeFileSync(join(screensDir, `og-scoreboard-${c.id}.png`), drawn.bytes);
    }
  });

  it("호선 배지 표본: 1노선·4노선·긴 이름·4명과 긴 비교 문장", async () => {
    const sample = SHARED_CASES.find((c) => c.id === "four-last-train-middle");
    if (!sample) throw new Error("표본 없음");
    const base = scoreboardCardData(toResultView(sample.result), sample.state);
    if (!base) throw new Error("그림 데이터 없음");
    for (const code of ["9k5", "ct5", "s1q"]) {
      const station = stationByCode(code);
      if (!station) throw new Error(`역 없음: ${code}`);
      const data = {
        ...base,
        stationCode: code,
        stationName: station.name,
        compareLine: "지도 한가운데인 동대문역사문화공원역이면 가장 오래 걸리는 사람은 14분 더 걸려요",
      };
      for (const [kind, element] of [
        ["scoreboard", <ScoreboardCard key="scoreboard" data={data} />],
        ["room", <SharedCard key="room" data={data} />],
      ] as const) {
        const drawn = await render(element);
        expectPng(drawn);
        if (screensDir) writeFileSync(join(screensDir, `og-badges-${kind}-${code}.png`), drawn.bytes);
      }
    }
  });

  it('막차 줄: 직행 확정은 분 그대로, 여유 시각은 10분 단위로 내리고, 자정을 넘기면 "다음 날"을 붙이고, 확인 필요에는 줄이 없다', () => {
    const lines = (id: string) => {
      const c = SHARED_CASES.find((x) => x.id === id);
      if (!c) throw new Error(`표본 없음: ${id}`);
      return scoreboardCardData(toResultView(c.result), c.state)?.people.map((p) => p.lastTrain ?? null);
    };
    expect(lines("two-last-train")).toEqual(["막차 다음 날 00:03", "늦어도 23:00"]);
    // 직행 확정 24:38, 갈아타는 23:51 → 23:50, 열차 한 대 여유 23:45 → 23:40, 확인 필요.
    expect(lines("four-last-train-middle")).toEqual(["막차 다음 날 00:38", "늦어도 23:50", "늦어도 23:40", null]);
    expect(lines("long-nickname-with-missing-train")).toEqual(["늦어도 23:20", null, "막차 다음 날 00:34"]);
    // 막차를 모르는 응답(옛 서버·옛 링크)은 줄이 없다: 그림이 예전과 같다.
    expect(lines("four-fair")).toEqual([null, null, null, null]);
    // 미리보기 설명(og:description, 공유 문구와 같은 말)에는 막차를 넣지 않는다: 그림에만 있다.
    for (const id of ["two-last-train", "four-last-train-middle"]) {
      const c = SHARED_CASES.find((x) => x.id === id);
      if (!c) throw new Error(`표본 없음: ${id}`);
      const description = sharedPreview(toResultView(c.result), c.state)?.description ?? "";
      expect(description, id).not.toMatch(/막차|늦어도/);
    }
  });

  it("뽑기 방에서 뽑은 뒤의 방 링크 이미지(#172): 역·시간·당첨자 강조 없이 이름과 '?'만, 글꼴에 없는 글자 없음", async () => {
    const card = roomShareCopy(ROOM_DRAW_TEASER).card;
    if (!card) throw new Error("그림 데이터 없음");
    expect(card.teaser).toBe(true);
    expect(card.stationCode).toBeUndefined();
    expect(card.people.every((p) => p.minutes === null && !p.favored)).toBe(true);
    const markup = renderToStaticMarkup(<SharedCard data={card} />);
    expect(markup).not.toContain(ROOM_DRAW_TEASER.stage === "result" ? ROOM_DRAW_TEASER.station.stationName : "-");
    expect(markup).not.toMatch(/\d+분/);
    const text = [card.stationName, card.suffix, card.modeLine, OG_TEXT.drawTeaserQuestion, OG_TEXT.drawTeaserMark]
      .concat(card.people.map((p) => p.name))
      .join("");
    expect(missingGlyphs(text)).toEqual([]);
    const drawn = await render(<SharedCard data={card} />);
    expectPng(drawn);
    if (screensDir) writeFileSync(join(screensDir, "og-room-draw-teaser.png"), drawn.bytes);
  });

  it("방장이 대신 넣은 방의 링크 이미지(#227): 뽑기 전·뽑은 뒤·정한 역 모두 이름·시간 없이 노선만, 글꼴에 없는 글자 없음", async () => {
    for (const { id, preview } of ROOM_HOST_ENTERED) {
      const card = roomShareCopy(preview).card;
      if (!card) throw new Error(`${id}: 그림 데이터 없음`);
      const markup = renderToStaticMarkup(<SharedCard data={card} />);
      expect(markup, id).not.toContain("참가자");
      expect(markup, id).not.toMatch(/\d+분|바로 여기|경로 없음|막차/);
      const text = [card.stationName, card.suffix, card.footer?.main, card.footer?.sub].join("");
      expect(missingGlyphs(text), id).toEqual([]);
      const drawn = await render(<SharedCard data={card} />);
      expectPng(drawn);
      if (screensDir) writeFileSync(join(screensDir, `og-${id}.png`), drawn.bytes);
    }
  });

  it("후보 비교 방의 링크 이미지(#286): 모으는 중은 후보 이름과 약속·인원, 결과는 '후보 5곳 중'을 붙이고, 글꼴에 없는 글자 없음", async () => {
    const invite = roomShareCopy(ROOM_CANDIDATE_INVITE).invite;
    if (!invite) throw new Error("초대 그림 값 없음");
    expect(invite.candidates).toEqual(["강남", "홍대입구", "성수", "종로3가", "동대문역사문화공원"]);
    const inviteMarkup = renderToStaticMarkup(<InviteCard invite={invite} />);
    expect(missingGlyphs(inviteMarkup.replace(/<[^>]+>/g, ""))).toEqual([]);
    const drawnInvite = await render(<InviteCard invite={invite} />);
    expectPng(drawnInvite);
    if (screensDir) writeFileSync(join(screensDir, "og-room-candidate-invite.png"), drawnInvite.bytes);
    const card = roomShareCopy(ROOM_CANDIDATE_RESULT).card;
    if (!card) throw new Error("결과 그림 값 없음");
    expect(card.modeLine).toBe("후보 5곳 중 공평하게 고름 · 토요일 저녁 기준");
    expect(missingGlyphs(card.modeLine)).toEqual([]);
    const drawn = await render(<SharedCard data={card} />);
    expectPng(drawn);
    if (screensDir) writeFileSync(join(screensDir, "og-room-candidate-result.png"), drawn.bytes);
  });

  it("모으는 중의 초대 그림(#292): 약속·인원·잠김마다 그 값만 그리고, 사람 이름은 없고, 글꼴에 없는 글자 없음", async () => {
    for (const { id, preview } of ROOM_INVITE_CASES) {
      const invite = roomShareCopy(preview).invite;
      if (!invite) throw new Error(`${id}: 초대 그림 값 없음`);
      const text = renderToStaticMarkup(<InviteCard invite={invite} />).replace(/<[^>]+>/g, "");
      expect(missingGlyphs(text), id).toEqual([]);
      if (invite.when) expect(text, id).toContain(invite.when);
      if (!preview.room.meetingDate) expect(invite.when, id).toBeNull();
      if (invite.entered > 0) expect(text, id).toContain(`${invite.entered}명이 출발역을 넣었어요`);
      if (!invite.canJoin) {
        expect(text, id).toContain("지금은 새로 들어올 수 없어요");
        expect(text, id).not.toContain("넣어 주세요");
      }
      expect(text, id).not.toMatch(/참가자|\d+분/);
      const drawn = await render(<InviteCard invite={invite} />);
      expectPng(drawn);
      if (screensDir) writeFileSync(join(screensDir, `og-${id}.png`), drawn.bytes);
    }
  });

  it("방 링크 이미지: 결과(배려), 정한 역(약속·숨긴 사람이 정함·경로 없음), 4명, 새벽 약속(02:59·03:00), 글꼴에 없는 글자 없음", async () => {
    for (const { id, preview } of ROOM_CASES) {
      const card = roomShareCopy(preview).card;
      if (!card) throw new Error(`${id}: 그림 데이터 없음`);
      if (preview.stage !== "collecting") expect(card.stationCode, id).toBe(preview.station.stationCode);
      const text = [card.stationName, card.suffix, card.modeLine, ...card.people.map((p) => p.name)].join("");
      expect(missingGlyphs(text), id).toEqual([]);
      const drawn = await render(<SharedCard data={card} />);
      expectPng(drawn);
      if (screensDir) writeFileSync(join(screensDir, `og-${id}.png`), drawn.bytes);
    }
  });

  it("방 링크 이미지의 막차 줄은 켜져 있다(#84): 기본 그림은 켠 그림과 같고, 끄면 막차를 모르던 때와 같은 그림이다", async () => {
    expect(ROOM_PREVIEW_LAST_TRAIN).toBe(true);
    for (const { id, preview } of ROOM_CASES) {
      if (preview.stage === "collecting") continue;
      expect(roomShareCopy(preview).card, id).toEqual(roomShareCopy(preview, { lastTrain: true }).card);
      // 같은 미리보기에서 막차 키만 뺀 것(막차를 모르는 서버가 주는 입력). 끈 그림은 이것과 바이트까지 같다.
      const plain: RoomPreview = {
        ...preview,
        station: { ...preview.station, times: preview.station.times.map(({ lastTrain: _lastTrain, ...time }) => time) },
      };
      const off = roomShareCopy(preview, { lastTrain: false }).card;
      const before = roomShareCopy(plain, { lastTrain: false }).card;
      if (!off || !before) throw new Error(`${id}: 그림 데이터 없음`);
      expect(off, id).toEqual(before);
      expect(JSON.stringify(off.people), id).not.toMatch(/막차|늦어도|다음 날/);
      const [drawn, old] = await Promise.all([render(<SharedCard data={off} />), render(<SharedCard data={before} />)]);
      expect(Buffer.from(drawn.bytes).equals(Buffer.from(old.bytes)), id).toBe(true);
    }
  });

  it("방 링크 이미지의 지도 한가운데 비교(#68 2단계): 서버가 준 1위 단계에만 맨 아래 줄이 있고, 키가 없으면 예전 그림과 같다", async () => {
    for (const { id, preview, middle } of ROOM_CASES) {
      const card = roomShareCopy(preview).card;
      if (!card) throw new Error(`${id}: 그림 데이터 없음`);
      if (preview.stage !== "collecting") expect(card.stationCode, id).toBe(preview.station.stationCode);
      expect(card.middleLine ?? null, id).toBe(middle ?? null);
      if (!card.middleLine || preview.stage !== "result") continue;
      expect(missingGlyphs(card.middleLine), id).toEqual([]);
      // 키를 뺀 미리보기(옛 서버·숨긴 사람이 있는 방·조건 미달)는 비교 줄만 빠진 같은 그림이다.
      const { mapMiddle: _mapMiddle, ...withoutMiddle } = preview;
      const { middleLine: _middleLine, ...rest } = card;
      expect(roomShareCopy(withoutMiddle).card, id).toEqual(rest);
      // 빠른·배려 기준의 방에 값이 와도(옛 서버·버그) 그리지 않는다.
      expect(
        roomShareCopy({ ...preview, basis: { mode: "fast", favorLabel: null } }).card?.middleLine,
        id,
      ).toBeUndefined();
    }
  });

  it("방 링크 이미지의 막차 줄을 켰을 때: 자정을 넘기면 '다음 날', 숨긴 사람·확인 필요·약속 시각까지 떠나는 열차는 줄이 없다", async () => {
    for (const { id, preview, lastTrains } of ROOM_CASES) {
      const card = roomShareCopy(preview, { lastTrain: true }).card;
      if (!card) throw new Error(`${id}: 그림 데이터 없음`);
      expect(missingGlyphs(card.people.map((p) => p.lastTrain ?? "").join("")), id).toEqual([]);
      expect(
        card.people.map((p) => p.lastTrain ?? null),
        id,
      ).toEqual(lastTrains);
      const drawn = await render(<SharedCard data={card} />);
      expectPng(drawn);
      if (screensDir) writeFileSync(join(screensDir, `og-${id}-last-train-on.png`), drawn.bytes);
    }
  });

  it("반반지수 막대 넘침 표본(#202): 6명, 같은 역의 긴 이름, 막차, 두 줄 지도 문장, 기준 줄, 1시간 넘는 한 줄", async () => {
    const names = [
      "동대문역사문화공원 1",
      "동대문역사문화공원 2",
      "디지털미디어시티",
      "우리팀막내생일축하해요 1",
      "우리팀막내생일축하해요 2",
      "강남",
    ];
    const minutes = [94, 88, 61, 57, 72, 90];
    for (const count of [4, 6]) {
      const people = names.slice(0, count).map((name, i) => ({
        name: ogSafeName(name, `참가자 ${i + 1}`),
        minutes: minutes[i] ?? 60,
        favored: false,
        lastTrain: "늦어도 다음 날 00:00",
      }));
      const longest = { kind: "longest" as const, text: "가장 오래 걸리는 사람도 1시간 34분이에요" };
      const scoreboard = {
        stationCode: "9k5",
        stationName: "동대문역사문화공원",
        people,
        modeLine: "공평하게 고름 · 일요일·공휴일 저녁 기준",
        spread: 37,
        title: null,
        compareLine: "지도 한가운데인 동대문역사문화공원역이면 가장 오래 걸리는 사람은 1시간 14분 더 걸려요",
        basisLine: "일요일·공휴일 저녁 기준",
        banban: longest,
      };
      const room = { ...scoreboard, middleLine: scoreboard.compareLine, banban: longest };
      // 반반지수가 꺼진 노선 그림(빨리 만나기 등)의 이름 칸에는 폭 제한이 없어 `ogSafeName`의 길이에만 기댄다.
      const off = {
        ...room,
        banban: null,
        people: people.map((p, i) => (i === 0 ? { ...p, name: ogSafeName("가나다라마바사아자차카 12345678", "") } : p)),
      };
      for (const [kind, element] of [
        ["scoreboard", <ScoreboardCard key="scoreboard" data={scoreboard} />],
        ["room", <SharedCard key="room" data={room} />],
        ["lines", <SharedCard key="lines" data={off} />],
      ] as const) {
        const drawn = await render(element);
        expectPng(drawn);
        if (screensDir) writeFileSync(join(screensDir, `og-banban-stress-${kind}-${String(count)}.png`), drawn.bytes);
      }
    }
  });

  it("같은 내용은 같은 그림이다(정적 생성이 결정적)", async () => {
    const page = pages[0];
    if (!page) throw new Error("표본 없음");
    const [a, b] = [await render(<PairCard page={page} />), await render(<PairCard page={page} />)];
    expect(a.bytes).toEqual(b.bytes);
  });
});
