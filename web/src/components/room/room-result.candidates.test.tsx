// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as api from "@/lib/api/rooms";
import type { RecommendResult, Room } from "@/lib/api/types";
import { RoomResult } from "./room-result";

vi.mock("@/lib/api/rooms");

type Participant = Room["participants"][number];
const participant = (id: string, name: string, origin: string): Participant => ({
  participantId: id,
  hidden: false,
  nickname: name,
  originCode: origin,
  originName: name,
  label: name,
  labelKind: "name",
  shortLabel: name,
  isHost: id === "p1",
  isSelf: false,
});
const people = [participant("p1", "민수", "k3a"), participant("p2", "지영", "ryf")];

const room: Room = {
  roomId: "qt7yvmsht3",
  mode: "fair",
  favorTarget: null,
  locked: false,
  expiresAt: "2999-01-01T00:00:00Z",
  dataVersion: "20261115.8",
  participants: people,
  candidates: [
    { stationCode: "ryf", stationName: "홍대입구", available: true },
    { stationCode: "bvq", stationName: "성수", available: true },
    { stationCode: "dxy", stationName: "잠실", available: true },
    { stationCode: "7my", stationName: "종로3가", available: false },
  ],
};

const time = (participantId: string, minutes: number) => ({ participantId, seconds: minutes * 60, transfers: 0 });
const card = (rank: number, stationCode: string, stationName: string, a: number, b: number) => ({
  rank,
  stationCode,
  stationName,
  times: [time("p1", a), time("p2", b)],
  maxSeconds: Math.max(a, b) * 60,
  spreadSeconds: Math.abs(a - b) * 60,
  totalSeconds: (a + b) * 60,
  reasonCode: "FAIR_MINIMAX" as const,
  reason: "가장 오래 걸리는 사람의 시간이 가장 짧아요",
});

const result = (patch: Partial<RecommendResult>): RecommendResult => ({
  status: "ok",
  mode: "fair",
  dataVersion: "20261115.8",
  participants: people,
  timeBasis: {
    timeSlot: "weekday-day",
    requestedTimeSlot: "weekday-day",
    dayType: "weekday",
    band: "day",
    label: "평일 낮",
    holidayName: null,
  },
  candidates: [],
  partialCandidates: [],
  ...patch,
});

function renderWith(data: RecommendResult) {
  vi.mocked(api.getRoomResult).mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RoomResult
        roomId={room.roomId}
        room={room}
        participantToken={null}
        participantId={null}
        isHost={false}
        decision={{ kind: "viewer" }}
        onRoomGone={() => {}}
        onResultSeen={() => {}}
      />
    </QueryClientProvider>,
  );
}

describe("후보 비교 방의 결과(#286)", () => {
  it("기준 탭 없이 '후보 N곳 비교'로 순위 카드, 후보 밖 한 줄(1위 카드 아래), 일부만 갈 수 있는 묶음을 차례로 그린다", async () => {
    renderWith(
      result({
        candidates: [card(1, "ryf", "홍대입구", 30, 28), card(2, "bvq", "성수", 33, 20)],
        partialCandidates: [{ stationCode: "dxy", stationName: "잠실", times: [time("p1", 20), null] }],
        outsideCandidate: { stationCode: "ep4", stationName: "합정", times: [time("p1", 22), time("p2", 24)] },
      }),
    );
    const top = await screen.findByRole("article");
    expect(screen.getByRole("heading", { name: "후보 4곳 비교" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tabpanel")).toBeNull();
    const outside = screen.getByRole("complementary", { name: "후보 밖 비교" });
    expect(outside).toHaveTextContent("후보 밖이라면 합정역이 가장 오래 걸리는 사람 기준 6분 짧아요.");
    expect(within(outside).queryByRole("button")).toBeNull();
    const partial = screen.getByRole("region", { name: "일부만 갈 수 있는 후보" });
    expect(partial).toHaveTextContent("잠실");
    expect(partial).toHaveTextContent("지영은 갈 수 없어요");
    expect(partial).toHaveTextContent("민수20분");
    expect(within(partial).queryByRole("button")).toBeNull();
    const order = [top, outside, screen.getByRole("region", { name: "다른 후보" }), partial];
    for (let i = 1; i < order.length; i += 1) {
      const before = order[i - 1] as Node;
      expect(before.compareDocumentPosition(order[i] as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("후보 1위보다 5분 넘게 짧지 않으면 후보 밖 한 줄을 그리지 않는다", async () => {
    renderWith(
      result({
        candidates: [card(1, "ryf", "홍대입구", 30, 28)],
        outsideCandidate: { stationCode: "ep4", stationName: "합정", times: [time("p1", 26), time("p2", 24)] },
      }),
    );
    expect(await screen.findByRole("article")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "후보 밖 비교" })).toBeNull();
  });

  it("후보 중 모두가 갈 수 있는 역이 없으면 안내와 후보 밖 한 줄을 맨 위에, 그 아래 묶음을 그린다", async () => {
    renderWith(
      result({
        status: "no_common_candidate",
        partialCandidates: [
          { stationCode: "ryf", stationName: "홍대입구", times: [null, null] },
          { stationCode: "bvq", stationName: "성수", times: [time("p1", 30), null] },
        ],
        outsideCandidate: { stationCode: "ep4", stationName: "합정", times: [time("p1", 22), time("p2", 24)] },
      }),
    );
    expect(await screen.findByText("후보 중에는 모두가 갈 수 있는 역이 없어요.")).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "후보 밖 비교" })).toHaveTextContent(
      "후보 밖이라면 합정역에서 모두 만날 수 있어요.",
    );
    expect(screen.getByRole("region", { name: "일부만 갈 수 있는 후보" })).toHaveTextContent("모두 갈 수 없어요");
    expect(screen.queryByRole("article")).toBeNull();
  });
});
