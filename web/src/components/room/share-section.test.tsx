// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROOM_CASES, ROOM_DRAW_TEASER, ROOM_HOST_ENTERED } from "@/components/og/room-card.cases";
import * as api from "@/lib/api/rooms";
import type { Room, RoomPreview } from "@/lib/api/types";
import { roomShareCopy } from "@/lib/room/share-copy";
import { RoomShareSection } from "./share-section";

vi.mock("@/lib/api/rooms");
vi.mock("@/lib/analytics", async (importOriginal) => ({ ...(await importOriginal<object>()), track: vi.fn() }));

function renderSection(
  preview: RoomPreview,
  { people = 3, answer }: { people?: number; answer?: "pending" | "failed" } = {},
) {
  if (answer === "pending") vi.mocked(api.getRoomPreview).mockReturnValue(new Promise(() => {}));
  else if (answer === "failed") vi.mocked(api.getRoomPreview).mockRejectedValue(new Error("down"));
  else vi.mocked(api.getRoomPreview).mockResolvedValue(preview);
  const room = {
    roomId: preview.room.roomId,
    shareVersion: preview.room.shareVersion,
    roomHash: "hash",
    participants: Array.from({ length: people }, () => ({})),
  } as unknown as Room;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RoomShareSection roomId={preview.room.roomId} room={room} />
    </QueryClientProvider>,
  );
}

const hintOf = async (heading = "링크 다시 보내기") => {
  await screen.findByRole("heading", { name: heading });
  return (await screen.findByText(/카톡 미리보기/)).textContent ?? "";
};

describe("방 공유 칸의 안내", () => {
  beforeEach(() => vi.resetAllMocks());

  it.each(ROOM_HOST_ENTERED)(
    "방장이 대신 넣은 방($id)은 실제 미리보기처럼 이름·출발역·각자 시간을 넣지 않는다고 알린다",
    async ({ id, preview }) => {
      renderSection(preview);
      const hint = await hintOf();
      expect(hint).toContain("이름, 출발역, 각자 시간");
      expect(hint).toContain("넣지 않");
      expect(hint).not.toMatch(/이름만 보여요|각자 시간이 보여요/);
      const copy = roomShareCopy(preview);
      if (id === "host-entered-decided") {
        expect(hint).toContain("정한 역과 약속만 보이고");
        expect(copy.card?.stationName).toBe(preview.stage === "decided" ? preview.station.stationName : "");
      } else {
        expect(hint).toContain("방에서 확인하라고만 보여요");
        expect(JSON.stringify(copy)).not.toContain(preview.stage === "result" ? preview.station.stationName : "-");
      }
    },
  );

  it("각자 입력한 방과 뽑기 방은 지금 안내 그대로다", async () => {
    const result = ROOM_CASES.find((c) => c.preview.stage === "result")?.preview;
    if (!result) throw new Error("표본 없음");
    const { unmount } = renderSection(result);
    expect(await hintOf()).toContain("카톡 미리보기에 지금 1위 역과 각자 시간이 보여요");
    unmount();
    renderSection(ROOM_DRAW_TEASER);
    expect(await hintOf()).toContain("숨기고 이름만 보여요");
  });

  describe("모으는 중(#292)은 실제로 보낼 미리보기에 실리는 것만 알린다", () => {
    const { candidates: _, ...base } = ROOM_DRAW_TEASER.room;
    const collecting = (over: Partial<RoomPreview["room"]>): RoomPreview => ({
      stage: "collecting",
      room: { ...base, meetingDate: null, meetingTime: null, meetingBand: null, canJoin: true, ...over },
    });
    const SENT = "이미 보낸 미리보기는 나중에 바뀌지 않아요.";

    it("약속 날짜와 넣은 인원이 있으면 둘 다", async () => {
      renderSection(collecting({ participantCount: 3, meetingDate: "2026-12-13", meetingBand: "evening" }));
      expect(await screen.findByText(`카톡 미리보기에 약속 날짜, 출발역을 넣은 인원이 보여요. ${SENT}`)).toBeTruthy();
    });

    it("혼자인 방에 약속이 없으면 인원만이고, 이미 보낸 미리보기 문장도 붙는다", async () => {
      renderSection(collecting({ participantCount: 1, meetingBand: "evening" }), { people: 1 });
      const hint = await screen.findByText(/카톡 미리보기에 출발역을 넣은 인원이 보여요/);
      expect(hint.textContent).toContain("친구가 링크로 들어와 자기 출발역을 넣으면 여기에 나타나요.");
      expect(hint.textContent).not.toContain("약속 날짜");
      expect(hint.textContent).toContain(SENT);
    });

    it("새로 들어올 수 없으면 그 안내가 보인다고 알린다", async () => {
      renderSection(collecting({ participantCount: 2, canJoin: false }));
      expect(await hintOf()).toContain("카톡 미리보기에 출발역을 넣은 인원, 새로 들어올 수 없다는 안내가 보여요.");
    });

    it.each(["pending", "failed"] as const)(
      "미리보기 응답이 %s이면 번호 없는 링크라 방 내용 없는 초대만 보인다고 알린다",
      async (answer) => {
        renderSection(collecting({ participantCount: 1, meetingDate: "2026-12-13" }), { people: 1, answer });
        const hint = await hintOf("친구에게 링크를 보내 주세요");
        expect(hint).toContain(`카톡 미리보기에는 방 내용 없이 초대 문구만 보여요. ${SENT}`);
        expect(hint).not.toMatch(/약속 날짜|인원이 보여요/);
      },
    );
  });
});
