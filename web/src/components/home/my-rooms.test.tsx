// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "@/lib/api/client";
import { getRoom } from "@/lib/api/rooms";
import type { Room } from "@/lib/api/types";
import { keepUntilFrom, roomKey, saveRoomRecord } from "@/lib/room/tokens";
import { MyRooms } from "./my-rooms";

vi.mock("@/lib/api/rooms", () => ({ getRoom: vi.fn() }));

const FIRST = "aaaaaaaaaa";
const SECOND = "bbbbbbbbbb";
const EXPIRED = "cccccccccc";
const GONE = "dddddddddd";
const PARTICIPANT = "eeeeeeeeee";

const room = (id: string, createdAt: string): Room => ({
  roomId: id,
  createdAt,
  expiresAt: "2099-12-07T03:00:00Z",
  mode: "fair",
  locked: false,
  dataVersion: "test",
  participants: [],
});

function renderList(client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <MyRooms />
    </QueryClientProvider>,
  );
}

const list = () => screen.queryByRole("region", { name: "이 기기에서 만든 방" });
const saveHost = (id: string, keepUntil = keepUntilFrom()) => saveRoomRecord(id, { hostToken: "host", keepUntil });

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("이 기기에서 만든 방", () => {
  it("방장 기록이 없으면 표시하거나 서버에 묻지 않는다", () => {
    saveRoomRecord(PARTICIPANT, { participantToken: "guest", keepUntil: keepUntilFrom() });
    renderList();
    expect(list()).toBeNull();
    expect(getRoom).not.toHaveBeenCalled();
  });

  it("여러 방의 서버 정보를 최신순으로 표시하고, 만료·삭제는 정리한다", async () => {
    saveHost(FIRST);
    saveHost(SECOND);
    saveHost(EXPIRED, "2000-01-01T00:00:00Z");
    saveHost(GONE);
    saveRoomRecord(PARTICIPANT, { participantToken: "guest", keepUntil: keepUntilFrom() });
    vi.mocked(getRoom).mockImplementation(async (id) => {
      if (id === FIRST) return room(id, "2026-11-29T20:00:00Z");
      if (id === SECOND) return { ...room(id, "2026-11-30T20:00:00Z"), locked: true };
      throw new ApiRequestError(404, "ROOM_NOT_FOUND", "없음");
    });
    renderList();
    await waitFor(() => {
      const region = screen.getByRole("region", { name: "이 기기에서 만든 방" });
      expect(
        within(region)
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")),
      ).toEqual([`/r/${SECOND}`, `/r/${FIRST}`]);
    });
    expect(screen.getByRole("link", { name: /참여 마감/ })).toBeTruthy();
    expect(screen.getAllByText("12월 7일")).toHaveLength(2);
    expect(
      vi
        .mocked(getRoom)
        .mock.calls.map(([id]) => id)
        .sort(),
    ).toEqual([FIRST, SECOND, GONE]);
    expect(vi.mocked(getRoom).mock.calls.every(([, token]) => token === null)).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("");
    expect(window.localStorage.getItem(roomKey(EXPIRED))).toBeNull();
    expect(window.localStorage.getItem(roomKey(GONE))).toBeNull();
    expect(window.localStorage.getItem(roomKey(PARTICIPANT))).not.toBeNull();
  });

  it("후보 비교 방(#286)은 상태 줄 앞에 '후보 N곳 비교'를 붙인다", async () => {
    saveHost(FIRST);
    vi.mocked(getRoom).mockResolvedValue({
      ...room(FIRST, "2026-11-29T20:00:00Z"),
      candidates: [
        { stationCode: "k3a", stationName: "강남", available: true },
        { stationCode: "ryf", stationName: "홍대입구", available: true },
        { stationCode: "bvq", stationName: "성수", available: true },
      ],
    });
    renderList();
    expect(await screen.findByRole("link", { name: /후보 3곳 비교 · 출발역 모으는 중/ })).toBeTruthy();
  });

  it("조회에 실패하면 기록을 보존하고 다시 불러올 수 있다", async () => {
    saveHost(FIRST);
    const retry = Promise.withResolvers<Room>();
    vi.mocked(getRoom)
      .mockRejectedValueOnce(new ApiRequestError(502, "UNKNOWN", "실패"))
      .mockReturnValueOnce(retry.promise);
    renderList();
    const retryButton = await screen.findByRole("button", { name: "다시 불러오기" });
    const heading = screen.getByRole("heading", { name: "이 기기에서 만든 방" });
    const fallbackLink = screen.getByRole("link", { name: new RegExp(FIRST) });
    expect(fallbackLink.getAttribute("href")).toBe(`/r/${FIRST}`);
    expect(screen.getByRole("status").textContent).toBe("");
    expect(window.localStorage.getItem(roomKey(FIRST))).not.toBeNull();
    retryButton.focus();
    fireEvent.click(retryButton);
    expect(heading).toHaveFocus();
    expect(screen.getByRole("link", { name: new RegExp(FIRST) })).toBe(fallbackLink);
    retry.resolve(room(FIRST, "2026-11-29T20:00:00Z"));
    await screen.findByRole("link", { name: /에 만든 방/ });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("방 정보를 다시 불러왔어요."));
    expect(screen.queryByRole("button", { name: "다시 불러오기" })).toBeNull();
    expect(heading).toHaveFocus();
  });

  it("같은 탭에서 바로 홈으로 돌아오면 최근 조회를 재사용한다", async () => {
    saveHost(FIRST);
    vi.mocked(getRoom).mockResolvedValue(room(FIRST, "2026-11-29T20:00:00Z"));
    const client = new QueryClient();
    const { unmount } = renderList(client);
    await screen.findByRole("link");
    unmount();
    renderList(client);
    await screen.findByRole("link");
    expect(getRoom).toHaveBeenCalledTimes(1);
  });
});
