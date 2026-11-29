// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomeEntry } from "@/components/home/home-entry";
import { CreateRoomForm } from "@/components/room/create-form";
import { ApiRequestError } from "@/lib/api/client";
import type { Room } from "@/lib/api/types";
import { saveRoomSettings } from "@/lib/room/recreate-settings";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  warmUpServer: () => Promise.resolve(),
}));
const getRoom = vi.fn();
vi.mock("@/lib/api/rooms", async (original) => ({
  ...(await original<typeof import("@/lib/api/rooms")>()),
  getRoom: (...args: unknown[]) => getRoom(...args),
}));

const ROOM_ID = "qt7yvmsht3";
type Person = Room["participants"][number];
const person = (id: string, patch: Partial<Person>): Person => ({
  participantId: id,
  hidden: false,
  nickname: id,
  originCode: "ryf",
  originName: "홍대입구",
  label: id,
  labelKind: "name",
  shortLabel: id,
  isHost: false,
  isSelf: false,
  ...patch,
});
const host = person("민수", { originCode: "k3a", originName: "강남", isHost: true });

const room = (participants: Person[], patch: Partial<Room> = {}): Room => ({
  roomId: ROOM_ID,
  mode: "fair",
  favorTarget: null,
  locked: false,
  meetingDate: "2026-12-05",
  meetingTime: null,
  meetingBand: "evening",
  expiresAt: "2999-01-01T00:00:00Z",
  dataVersion: "1",
  participants,
  favorDraw: null,
  ...patch,
});

function renderHome() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <HomeEntry roomForm={<CreateRoomForm preserveInitialInputs />} />
    </QueryClientProvider>,
  );
}

const panel = (name: string) => screen.getByRole("tabpanel", { name });

const hostRecord = (expectedCount?: number) =>
  window.localStorage.setItem(
    `bby.room.${ROOM_ID}`,
    JSON.stringify({
      v: 1,
      hostToken: "h",
      keepUntil: "2999-01-01T00:00:00Z",
      ...(expectedCount ? { expectedCount } : {}),
    }),
  );

beforeEach(() => {
  window.localStorage.clear();
  getRoom.mockReset();
  window.history.replaceState(null, "", `/?recreate=${ROOM_ID}`);
});

describe("홈: '이 모임 다시 만들기'로 들어오면", () => {
  it("이 기기가 만든 방이 아니면(방장 기록·설정 없음) 주소가 있어도 아무것도 채우지 않는다", async () => {
    getRoom.mockResolvedValue(room([host, person("지영", {})]));
    renderHome();
    await new Promise((r) => setTimeout(r, 50));
    expect(getRoom).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox", { name: "내 출발역" })).toHaveValue("");
    expect(screen.queryByDisplayValue("민수")).toBeNull();
  });

  it("'방장이 입력' 방은 그 탭을 열고 방장과 방장이 넣은 칸을 채운다", async () => {
    hostRecord();
    getRoom.mockResolvedValue(room([host, person("지영", { enteredByHost: true })], { mode: "fast" }));
    renderHome();
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "방장이 입력" })).toHaveAttribute("aria-selected", "true"),
    );
    const all = panel("방장이 입력");
    expect(await within(all).findByRole("combobox", { name: "민수의 출발역" })).toHaveValue("강남");
    expect(within(all).getByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
    expect(within(all).getByRole("radio", { name: "1번 · 민수" })).toBeChecked();
    expect(within(all).getByRole("radio", { name: /^저녁/ })).toBeChecked();
    expect(getRoom).toHaveBeenCalledWith(ROOM_ID, "h", expect.anything());
  });

  it("'각자 입력' 방은 내 칸·추천 기준·시간대·예상 인원만 채우고 약속일은 비워 둔다", async () => {
    hostRecord(3);
    getRoom.mockResolvedValue(room([host, person("지영", {})], { mode: "favor", favorTarget: "민수" }));
    renderHome();
    const own = panel("각자 입력");
    await waitFor(() => expect(within(own).getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("민수"));
    expect(within(own).getByRole("combobox", { name: "내 출발역" })).toHaveValue("강남");
    expect(within(own).getByRole("radio", { name: /^누구 쪽으로/ })).toBeChecked();
    expect(within(own).getByRole("button", { name: "나" })).toHaveAttribute("aria-pressed", "true");
    expect(within(own).getByRole("radio", { name: /^저녁/ })).toBeChecked();
    expect(within(own).getByRole("button", { name: "3명" })).toHaveAttribute("aria-pressed", "true");
    for (const day of within(own).getAllByRole("radio", { name: /^(오늘|내일|이번 토요일)/ }))
      expect(day).not.toBeChecked();
    expect(screen.getByRole("tab", { name: "각자 입력" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByDisplayValue("지영")).toBeNull();
  });

  it("불러오는 동안은 탭만 막고, 그사이 직접 넣은 값은 늦게 온 계획이 덮지 않는다", async () => {
    hostRecord(3);
    let resolve: (value: Room) => void = () => {};
    getRoom.mockReturnValue(new Promise<Room>((r) => (resolve = r)));
    const user = userEvent.setup();
    renderHome();
    expect(await screen.findByText("지난 모임의 입력을 불러오는 중이에요…")).toBeInTheDocument();
    expect(screen.getByRole("tablist", { hidden: true })).toHaveAttribute("inert");
    const own = panel("각자 입력");
    expect(own).not.toHaveAttribute("inert");
    await user.type(within(own).getByRole("textbox", { name: "내 이름 (선택)" }), "지우");
    await user.click(within(own).getByRole("radio", { name: /^누구 쪽으로/ }));
    // 역 검색어는 고르지 않은 채 둔다. 목록이 열린 동안 나머지 칸은 접근성 트리에서 가려져 아래는 hidden으로 찾는다.
    await user.type(within(own).getByRole("combobox", { name: "내 출발역" }), "홍대입구");
    resolve(room([host, person("지영", {})], { mode: "fast" }));
    expect(await screen.findByText("지난 모임의 입력으로 채웠어요. 약속 날짜는 새로 골라 주세요.")).toBeInTheDocument();
    expect(screen.getByRole("tablist", { hidden: true })).not.toHaveAttribute("inert");
    const hidden = { hidden: true } as const;
    expect(within(own).getByRole("textbox", { ...hidden, name: "내 이름 (선택)" })).toHaveValue("지우");
    expect(within(own).getByLabelText("내 출발역")).toHaveValue("홍대입구");
    expect(within(own).getByRole("radio", { ...hidden, name: /^누구 쪽으로/ })).toBeChecked();
    // 건드리지 않은 칸은 지난 방으로 채운다.
    expect(within(own).getByRole("radio", { ...hidden, name: /^저녁/ })).toBeChecked();
    expect(within(own).getByRole("button", { ...hidden, name: "3명" })).toHaveAttribute("aria-pressed", "true");
  });

  it("방이 만료됐으면 이 기기에 남긴 설정으로 채운다", async () => {
    saveRoomSettings(ROOM_ID, { kind: "room", mode: "fast", band: "night", expectedCount: 4 });
    getRoom.mockRejectedValue(new ApiRequestError(404, "ROOM_NOT_FOUND", "없음"));
    renderHome();
    const own = panel("각자 입력");
    await waitFor(() => expect(within(own).getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked());
    expect(within(own).getByRole("radio", { name: /^밤/ })).toBeChecked();
    expect(within(own).getByRole("button", { name: "4명" })).toHaveAttribute("aria-pressed", "true");
  });

  it("만료됐는데 남긴 설정도 없으면 채우지 못했다고 알린다", async () => {
    hostRecord();
    getRoom.mockRejectedValue(new ApiRequestError(404, "ROOM_NOT_FOUND", "없음"));
    renderHome();
    expect(await screen.findByText("지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요.")).toBeInTheDocument();
  });
});
