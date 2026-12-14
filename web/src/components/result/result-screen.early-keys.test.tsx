// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { recommendQueryOptions } from "@/lib/api/queries";
import type { Mode, RecommendResult } from "@/lib/api/types";
import { RESULT_BUTTONS_WITHOUT_KEY } from "@/lib/hydration/result-buttons-without-key";
import type { ShareState } from "@/lib/link/codec";
import { searchStations } from "@/lib/stations";
import { ResultScreen, type ResultVariant } from "./result-screen";

// 사다리 대화상자가 방을 만들고 옮겨 가는 데 쓴다. 서버 렌더에서는 부르지 않는다.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// 결과 화면의 서버 HTML에서 누를 수 있는 버튼은 모두 수화 전 탭 키(`data-early-result-click`)를 갖거나 허용 목록에 있어야 한다.
// e2e는 실제 역 조합 몇 개만 보므로, 여기서는 화면이 그리는 갈래(안내 종류, 모드, 만든 사람/받은 사람, 나, 숨긴 사람, 막차)를
// 응답을 직접 만들어 모두 서버 렌더한다.

const code = (name: string) => searchStations(name)[0]?.code ?? "000";
const ORIGINS = ["강남", "홍대입구", "잠실"].map(code);
const STATIONS = ["신촌", "을지로입구", "왕십리"];

type Situation = "plain" | "long" | "long-hidden" | "similar" | "nearby" | "same-origin" | "no-common";
const SITUATIONS: readonly Situation[] = [
  "plain",
  "long",
  "long-hidden",
  "similar",
  "nearby",
  "same-origin",
  "no-common",
];

/** 후보별 사람별 분. 안내 조건(notices.ts)을 하나씩 만든다. */
function minutesFor(situation: Situation, people: number): number[][] {
  const row = (base: number) => Array.from({ length: people }, (_, i) => base + i * 7);
  switch (situation) {
    case "long":
    case "long-hidden":
      // 1위의 최장이 90분을 넘는다.
      return [row(88), row(90), row(95)];
    case "similar":
      return [row(30), row(30), row(31)].map((r) => r.map((m, i) => (i === people - 1 ? 44 : m)));
    case "nearby":
      return [Array.from({ length: people }, () => 4), row(20)];
    case "no-common":
      return [];
    case "plain":
    case "same-origin":
      return [row(20), row(30), row(40)];
  }
}

function resultOf(situation: Situation, people: number, mode: Mode, lastTrains: boolean): RecommendResult {
  const origins = situation === "same-origin" ? ORIGINS.map(() => ORIGINS[0] ?? "") : ORIGINS;
  const hiddenLast = situation === "long-hidden";
  const candidates = minutesFor(situation, people).map((minutes, i) => {
    const seconds = minutes.map((m) => m * 60);
    const stationName = STATIONS[i] ?? "신촌";
    return {
      rank: i + 1,
      stationCode: code(stationName),
      stationName,
      times: seconds.map((s, p) => ({ participantId: String(p), seconds: s, transfers: 1 })),
      maxSeconds: Math.max(...seconds),
      spreadSeconds: Math.max(...seconds) - Math.min(...seconds),
      totalSeconds: seconds.reduce((a, b) => a + b, 0),
      reasonCode: "FAIR_MINIMAX" as const,
      reason: "가장 오래 걸리는 사람의 시간이 가장 짧아요.",
      ...(lastTrains
        ? {
            lastTrains: seconds.map((_, p) => ({
              participantId: String(p),
              kind: p === 0 ? ("direct" as const) : ("margin" as const),
              minute: 23 * 60 + 40,
              transfer: p !== 0,
            })),
          }
        : {}),
    };
  });
  return {
    status: candidates.length === 0 ? "no_common_candidate" : "ok",
    mode,
    dataVersion: "20261112.6",
    timeBasis: {
      timeSlot: "weekday-day",
      requestedTimeSlot: "weekday-day",
      dayType: "weekday",
      band: "day",
      label: "평일 낮",
      holidayName: null,
    },
    participants: Array.from({ length: people }, (_, p) => {
      const hidden = hiddenLast && p === people - 1;
      const name = ["민지", "서준", "하린"][p] ?? `참가자 ${p + 1}`;
      return {
        participantId: String(p),
        hidden,
        originCode: hidden ? null : (origins[p] ?? null),
        originName: hidden ? null : "강남",
        nickname: name,
        label: name,
        labelKind: "name" as const,
        shortLabel: name,
      };
    }),
    candidates,
    ...(lastTrains ? { lastTrainBasis: { dayType: "weekday" as const, asOf: "2026-11-01" } } : {}),
  } as RecommendResult;
}

type Case = {
  situation: Situation;
  people: number;
  mode: Mode;
  variant: ResultVariant;
  me: number | null;
  lastTrains: boolean;
};

const CASES: Case[] = SITUATIONS.flatMap((situation) =>
  [2, 3].flatMap((people) =>
    (["fair", "fast", "favor"] as const).flatMap((mode) =>
      (
        [
          ["creator", null],
          ["received", null],
          ["received", 0],
        ] as const
      ).flatMap(([variant, me]) =>
        [true, false].map((lastTrains) => ({ situation, people, mode, variant, me, lastTrains })),
      ),
    ),
  ),
);

function serverHtml(c: Case): string {
  const state: ShareState = {
    origins: ORIGINS.slice(0, c.people),
    mode: c.mode,
    favorIndex: c.mode === "favor" ? 0 : null,
    nicknames: null,
    timeSlot: "weekday-day",
  };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } } });
  client.setQueryData(recommendQueryOptions(state).queryKey, resultOf(c.situation, c.people, c.mode, c.lastTrains));
  return renderToString(
    <QueryClientProvider client={client}>
      <NuqsTestingAdapter searchParams={c.me === null ? {} : { me: String(c.me) }}>
        <ResultScreen initial={state} variant={c.variant} />
      </NuqsTestingAdapter>
    </QueryClientProvider>,
  );
}

function buttonsOf(html: string) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  return [...doc.querySelectorAll("button")]
    .filter((b) => !b.disabled && b.closest("[hidden],[inert]") === null)
    .map((b) => ({
      name: (b.getAttribute("aria-label") ?? b.textContent ?? "").replace(/\s+/g, " ").trim(),
      key: b.getAttribute("data-early-result-click"),
    }));
}

const label = (c: Case) =>
  `${c.situation} ${c.people}명 ${c.mode} ${c.variant}${c.me === null ? "" : " 나"}${c.lastTrains ? " 막차" : ""}`;

describe("결과 화면 서버 HTML의 수화 전 탭 키", () => {
  it.each(CASES.map((c) => [label(c), c] as const))(
    "%s: 활성 버튼은 키가 있거나 허용 목록에 있고, 키는 겹치지 않는다",
    (_, c) => {
      const buttons = buttonsOf(serverHtml(c));
      expect(buttons.length).toBeGreaterThan(0);
      const missing = buttons
        .filter((b) => b.key === null && !(b.name in RESULT_BUTTONS_WITHOUT_KEY))
        .map((b) => b.name);
      expect(missing).toEqual([]);
      const keys = buttons.flatMap((b) => (b.key === null ? [] : [b.key]));
      expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
    },
  );

  it("안내 갈래를 실제로 그린다(장거리 안내의 '○○ 쪽으로 보기', 비슷한 후보, 같은 동네, 공통 후보 없음)", () => {
    const text = (situation: Situation, mode: Mode = "fair") =>
      new DOMParser().parseFromString(
        serverHtml({ situation, people: 2, mode, variant: "creator", me: null, lastTrains: false }),
        "text/html",
      ).body.textContent ?? "";
    expect(text("long")).toContain("서준 쪽으로 보기");
    expect(text("long-hidden")).toContain("90분 넘게");
    expect(text("long-hidden")).not.toContain("쪽으로 보기");
    expect(text("similar")).toContain("다 비슷해요");
    expect(text("nearby")).toContain("같은 동네");
    expect(text("same-origin")).toContain("같은 동네");
    expect(text("no-common")).toContain("모두가 갈 수 있는 역을 찾지 못했어요");
  });
});
