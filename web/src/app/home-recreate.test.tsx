// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handOffRoom } from "@/components/common/recreate-plan";
import { HomeEntry } from "@/components/home/home-entry";
import { CreateRoomForm } from "@/components/room/create-form";
import { ApiRequestError } from "@/lib/api/client";
import type { Room } from "@/lib/api/types";
import { saveRoomSettings } from "@/lib/room/recreate-settings";
import { type Station, stationByCode } from "@/lib/stations";
import raw from "@/lib/stations/index.gen.json";
import { blockedReason } from "@/lib/stations/scope";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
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
      <HomeEntry
        roomForm={<CreateRoomForm preserveInitialInputs />}
        candidateForm={<CreateRoomForm variant="candidate" />}
      />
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

  it("후보 비교 방(#286)은 그 탭을 열고 내 칸·지금 쓸 수 있는 후보·시간대·예상 인원을 채운다", async () => {
    hostRecord(3);
    getRoom.mockResolvedValue(
      room([host, person("지영", {})], {
        candidates: [
          { stationCode: "ryf", stationName: "홍대입구", available: true },
          { stationCode: "7my", stationName: "종로3가", available: false },
          { stationCode: "bvq", stationName: "성수", available: true },
        ],
      }),
    );
    renderHome();
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "후보 비교" })).toHaveAttribute("aria-selected", "true"),
    );
    const compare = panel("후보 비교");
    expect(await within(compare).findByRole("list", { name: "고른 후보" })).toHaveTextContent(/^1홍대입구.*2성수/);
    expect(within(compare).getByRole("list", { name: "고른 후보" })).not.toHaveTextContent("종로3가");
    expect(within(compare).getByRole("combobox", { name: "내 출발역" })).toHaveValue("강남");
    expect(within(compare).getByRole("radio", { name: /^저녁/ })).toBeChecked();
    expect(within(compare).getByRole("button", { name: "3명" })).toHaveAttribute("aria-pressed", "true");
    // 숨은 '각자 입력' 칸(문서에서 먼저)은 이 계획으로 채우지 않는다.
    const [own] = screen.getAllByRole("combobox", { name: "내 출발역", hidden: true });
    expect(own).toHaveValue("");
  });

  it("후보 비교 방이 사라졌으면 기기 설정의 후보 역 코드로 채운다", async () => {
    saveRoomSettings(ROOM_ID, { kind: "candidate", mode: "fair", band: "night", candidates: ["bvq", "dxy"] });
    getRoom.mockRejectedValue(new ApiRequestError(404, "ROOM_NOT_FOUND", "없음"));
    renderHome();
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "후보 비교" })).toHaveAttribute("aria-selected", "true"),
    );
    expect(await within(panel("후보 비교")).findByRole("list", { name: "고른 후보" })).toHaveTextContent(
      /1성수.*2잠실/,
    );
  });

  it("후보 비교 방을 다시 만든 뒤 토요일로 바꾸면 그 구분에 계산할 수 없는 후보를 먼저 묻는다", async () => {
    const busan = (raw as { meeting: string[] }).meeting
      .map((code) => stationByCode(code))
      .filter((s): s is Station => s?.region === "busan");
    const blocked = busan.find((s) => blockedReason(s, { region: "busan", slot: "saturday-day", meeting: true }));
    const open = busan.filter((s) => !blockedReason(s, { region: "busan", slot: "saturday-day", meeting: true }));
    const origin = open.find((s) => s.supported);
    if (!blocked || !open[0] || !open[1] || !origin) return; // 지금 데이터에 토요일에 막히는 부산권 역이 없으면 볼 것이 없다.
    hostRecord();
    const candidates = [blocked, open[0], open[1]].map((s) => ({
      stationCode: s.code,
      stationName: s.name,
      available: true,
    }));
    getRoom.mockResolvedValue(
      room([{ ...host, originCode: origin.code, originName: origin.name }], { meetingBand: null, candidates }),
    );
    renderHome();
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "후보 비교" })).toHaveAttribute("aria-selected", "true"),
    );
    const compare = panel("후보 비교");
    const picked = await within(compare).findByRole("list", { name: "고른 후보" });
    expect(picked).toHaveTextContent(blocked.name);
    await userEvent.setup().click(within(compare).getByRole("radio", { name: /^이번 토요일/ }));
    expect(within(compare).getByText(/시간표 준비 중이라 후보에서 빠져요/)).toHaveTextContent(blocked.name);
  });

  it("다시 조회하는 동안은 방 만들기를 잠그고, 역 칸의 설명으로도 이유를 읽을 수 있다", async () => {
    hostRecord();
    getRoom.mockReturnValue(new Promise<Room>(() => {}));
    renderHome();
    expect(await screen.findByText(/지난 모임의 입력을 불러오는 중이에요/)).toBeInTheDocument();
    const own = panel("각자 입력");
    expect(within(own).getByRole("button", { name: "지난 모임을 불러오는 중…" })).toBeDisabled();
    // 역 목록이 열리면 나머지는 가려지지만 역 칸의 설명은 남는다.
    expect(within(own).getByRole("combobox", { name: "내 출발역" })).toHaveAccessibleDescription(
      /지난 모임의 입력을 불러오는 중이에요/,
    );
  });

  describe("조회가 끝나지 않거나 연결이 끊기면 실패를 알리고 잠금을 푼다", () => {
    const abortable = (_id: string, _token: string | null, { signal }: { signal: AbortSignal }) =>
      new Promise<Room>((_, reject) =>
        signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
      );

    it("응답이 오지 않으면 10초 안에 풀린다", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        hostRecord();
        getRoom.mockImplementation(abortable);
        renderHome();
        await screen.findByText(/지난 모임의 입력을 불러오는 중이에요/);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10_000);
        });
        expect(
          await screen.findByText("지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요."),
        ).toBeInTheDocument();
        expect(within(panel("각자 입력")).getByRole("button", { name: "방 만들기" })).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("첫 응답이 9.65초에 503이면 다시 시도하지 않고 바로 풀린다(재시도까지 10초 안)", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        hostRecord();
        getRoom.mockImplementation(
          () =>
            new Promise<Room>((_, reject) =>
              setTimeout(() => reject(new ApiRequestError(503, "UNAVAILABLE", "잠시 뒤")), 9_650),
            ),
        );
        renderHome();
        await screen.findByText(/지난 모임의 입력을 불러오는 중이에요/);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(9_700);
        });
        expect(screen.getByText("지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요.")).toBeInTheDocument();
        expect(within(panel("각자 입력")).getByRole("button", { name: "방 만들기" })).toBeInTheDocument();
        expect(getRoom).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("네트워크 오류면 한 번만 다시 시도하고 풀린다", async () => {
      hostRecord();
      getRoom.mockRejectedValue(new TypeError("Failed to fetch"));
      renderHome();
      expect(
        await screen.findByText("지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요.", {}, { timeout: 3000 }),
      ).toBeInTheDocument();
      expect(getRoom).toHaveBeenCalledTimes(2);
      expect(within(panel("각자 입력")).getByRole("button", { name: "방 만들기" })).toBeInTheDocument();
    });
  });

  describe("응답 전에 한 칸이라도 입력했으면 하나도 적용하지 않고 버튼으로 제안한다", () => {
    async function typedBeforeResponse(
      plan: Room,
      act: (own: HTMLElement, user: ReturnType<typeof userEvent.setup>) => Promise<void>,
    ) {
      hostRecord(3);
      let resolve: (value: Room) => void = () => {};
      getRoom.mockReturnValue(new Promise<Room>((r) => (resolve = r)));
      const user = userEvent.setup();
      renderHome();
      await screen.findByText(/지난 모임의 입력을 불러오는 중이에요/);
      const own = panel("각자 입력");
      await act(own, user);
      resolve(plan);
      expect(await screen.findByText(/먼저 입력하신 내용을 지키려고/)).toBeInTheDocument();
      return { own, user };
    }
    const hidden = { hidden: true } as const;

    it("고르지 않은 역 검색어와 이름이 그대로 남는다(지난번 검색어 유실)", async () => {
      const { own } = await typedBeforeResponse(room([host]), async (own, user) => {
        await user.type(within(own).getByRole("textbox", { name: "내 이름 (선택)" }), "지우");
        await user.type(within(own).getByRole("combobox", { name: "내 출발역" }), "홍대입구");
      });
      expect(within(own).getByRole("textbox", { ...hidden, name: "내 이름 (선택)" })).toHaveValue("지우");
      expect(within(own).getByLabelText("내 출발역")).toHaveValue("홍대입구");
    });

    it("'방장이 입력' 계획이어도 탭을 바꾸지 않는다(탭 자동 전환 뒤 검색어 유실)", async () => {
      await typedBeforeResponse(room([host, person("지영", { enteredByHost: true })]), async (own, user) => {
        await user.type(within(own).getByRole("combobox", { name: "내 출발역" }), "홍대입구");
      });
      expect(screen.getByRole("tab", { ...hidden, name: "각자 입력" })).toHaveAttribute("aria-selected", "true");
      expect(within(panel("각자 입력")).getByLabelText("내 출발역")).toHaveValue("홍대입구");
    });

    it("부산권으로 바꾼 것을 수도권·강남으로 되돌리지 않는다(권역 되돌림)", async () => {
      window.localStorage.setItem("banbanyeok:me", JSON.stringify({ code: "k3a", nickname: "민수" }));
      const { own } = await typedBeforeResponse(room([host], { mode: "fast" }), async (own, user) => {
        const regions = within(own).getByRole("group", { name: "어디서 만나요?" });
        await user.click(within(regions).getByRole("button", { name: "부산권" }));
        await user.click(within(regions).getByRole("button", { name: "바꾸기" }));
      });
      const regions = within(own).getByRole("group", { name: "어디서 만나요?" });
      expect(within(regions).getByRole("button", { name: "부산권" })).toHaveAttribute("aria-pressed", "true");
      expect(within(own).getByLabelText("내 출발역")).toHaveValue("");
    });

    it("이미 고른 '공평하게'를 다시 눌러도 '빨리 만나기'로 바뀌지 않는다", async () => {
      const { own } = await typedBeforeResponse(room([host], { mode: "fast" }), async (own, user) => {
        await user.click(within(own).getByRole("radio", { name: /^공평하게/ }));
      });
      expect(within(own).getByRole("radio", { name: /^공평하게/ })).toBeChecked();
      expect(within(own).getByRole("radio", { name: /^빨리 만나기/ })).not.toBeChecked();
    });

    it("'내일'만 골랐어도 계획 일부(시간대)만 섞어 넣지 않는다", async () => {
      const { own } = await typedBeforeResponse(room([host], { meetingBand: "night" }), async (own, user) => {
        await user.click(within(own).getByRole("radio", { name: /^내일/ }));
      });
      expect(within(own).getByRole("radio", { name: /^내일/ })).toBeChecked();
      expect(within(own).getByRole("radio", { name: /^밤/ })).not.toBeChecked();
    });

    it.each([
      { label: "있으면 지금 요일과 계획의 시간대로", meetingBand: "evening", expectedBand: /^저녁/ },
      { label: "없으면 지금 요일과 시간대로", meetingBand: null, expectedBand: /^낮/ },
    ] as const)("'방장이 입력' 계획에 시간대가 $label 채운다", async ({ meetingBand, expectedBand }) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-18T03:00:00Z") }); // 서울 수요일 12:00
      try {
        const { user } = await typedBeforeResponse(
          room([host, person("지영", { enteredByHost: true })], { meetingBand }),
          async (_, user) => {
            await user.click(screen.getByRole("tab", { name: "방장이 입력" }));
            const all = within(panel("방장이 입력"));
            await user.click(all.getByRole("radio", { name: "토요일" }));
            await user.click(all.getByRole("radio", { name: /^밤/ }));
          },
        );
        const all = within(panel("방장이 입력"));
        expect(all.getByRole("radio", { name: "토요일" })).toBeChecked();
        expect(all.getByRole("radio", { name: /^밤/ })).toBeChecked();

        await user.click(screen.getByRole("button", { name: /^지난 모임 설정으로 채우기/ }));

        expect(all.getByRole("radio", { name: "평일" })).toBeChecked();
        expect(all.getByRole("radio", { name: expectedBand })).toBeChecked();
      } finally {
        vi.useRealTimers();
      }
    });

    it("버튼을 누르면 계획을 한 번에 전부 적용하고 그 입력 방식의 탭으로 간다", async () => {
      const { user } = await typedBeforeResponse(
        room([host, person("지영", { enteredByHost: true })], { mode: "fast" }),
        async (own, user) => {
          await user.click(within(own).getByRole("radio", { name: /^공평하게/ }));
        },
      );
      const fill = screen.getByRole("button", { name: /^지난 모임 설정으로 채우기/ });
      // 누르면 지금 입력이 지난 모임 값으로 바뀐다는 것을 이름과 안내 둘 다 드러낸다.
      expect(fill).toHaveAccessibleName("지난 모임 설정으로 채우기. 지금 입력한 내용이 바뀝니다");
      expect(screen.getByText(/아래 버튼으로 채우면 지금 입력한 내용이 바뀌어요/)).toBeInTheDocument();
      await user.click(fill);
      expect(
        await screen.findByText("지난 모임의 입력으로 채웠어요. 약속 날짜는 새로 골라 주세요."),
      ).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "방장이 입력" })).toHaveAttribute("aria-selected", "true");
      const all = panel("방장이 입력");
      expect(await within(all).findByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
      expect(within(all).getByRole("radio", { name: /^저녁/ })).toBeChecked();
    });
  });

  it("방 화면에서 넘겨받은 응답은 다시 조회하지 않고 첫 렌더부터 적용한다", () => {
    hostRecord();
    handOffRoom(ROOM_ID, room([host, person("지영", { enteredByHost: true })], { mode: "fast" }));
    renderHome();
    expect(screen.getByRole("tab", { name: "방장이 입력" })).toHaveAttribute("aria-selected", "true");
    expect(within(panel("방장이 입력")).getByRole("combobox", { name: "지영의 출발역" })).toHaveValue("홍대입구");
    expect(screen.getByText("지난 모임의 입력으로 채웠어요. 약속 날짜는 새로 골라 주세요.")).toBeInTheDocument();
    expect(getRoom).not.toHaveBeenCalled();
  });

  it("같은 홈에서 다시 만들기 주소를 떠나면(워드마크) 복원 상태·안내·입력을 지운다", async () => {
    hostRecord();
    handOffRoom(ROOM_ID, room([host], { mode: "fast" }));
    const view = renderHome();
    expect(screen.getByText(/지난 모임의 입력으로 채웠어요/)).toBeInTheDocument();
    window.history.pushState(null, "", "/");
    await act(async () => {
      view.rerender(
        <QueryClientProvider client={new QueryClient()}>
          <HomeEntry
            roomForm={<CreateRoomForm preserveInitialInputs />}
            candidateForm={<CreateRoomForm variant="candidate" />}
          />
        </QueryClientProvider>,
      );
    });
    expect(screen.queryByText(/지난 모임의 입력으로 채웠어요/)).toBeNull();
    expect(within(panel("각자 입력")).getByRole("radio", { name: /^공평하게/ })).toBeChecked();
    expect(within(panel("각자 입력")).getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("");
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

  describe("뒤로가기 캐시(bfcache)에서 돌아오면", () => {
    const pageshow = () => {
      const event = new Event("pageshow");
      Object.defineProperty(event, "persisted", { value: true });
      act(() => {
        window.dispatchEvent(event);
      });
    };

    it("평소 홈은 다시 조회하지도 입력을 지우지도 않는다", async () => {
      window.history.replaceState(null, "", "/");
      const user = userEvent.setup();
      renderHome();
      const own = panel("각자 입력");
      await user.type(within(own).getByRole("textbox", { name: "내 이름 (선택)" }), "지우");
      pageshow();
      expect(within(panel("각자 입력")).getByRole("textbox", { name: "내 이름 (선택)" })).toHaveValue("지우");
      expect(getRoom).not.toHaveBeenCalled();
    });

    it("다시 만들기 화면에서 입력했으면 입력은 두고 다시 조회해 '채우기'로 제안한다", async () => {
      hostRecord();
      getRoom.mockResolvedValue(room([host], { mode: "fast" }));
      const user = userEvent.setup();
      renderHome();
      const name = () => within(panel("각자 입력")).getByRole("textbox", { name: "내 이름 (선택)" });
      await waitFor(() => expect(name()).toHaveValue("민수"));
      await user.clear(name());
      await user.type(name(), "지우");
      await waitFor(() => expect(name()).toHaveValue("지우"));
      pageshow();
      expect(await screen.findByText(/먼저 입력하신 내용을 지키려고/)).toBeInTheDocument();
      expect(getRoom).toHaveBeenCalledTimes(2);
      expect(name()).toHaveValue("지우");
    });

    it("다시 만들기 화면에서 입력이 없으면 다시 조회한 응답으로 새로 채운다", async () => {
      hostRecord();
      getRoom.mockResolvedValueOnce(room([host], { mode: "fast" }));
      renderHome();
      await waitFor(() =>
        expect(within(panel("각자 입력")).getByRole("radio", { name: /^빨리 만나기/ })).toBeChecked(),
      );
      getRoom.mockRejectedValueOnce(new ApiRequestError(404, "ROOM_NOT_FOUND", "없음"));
      saveRoomSettings(ROOM_ID, { kind: "room", mode: "fair", band: "night" });
      pageshow();
      await waitFor(() => expect(getRoom).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(within(panel("각자 입력")).getByRole("radio", { name: /^밤/ })).toBeChecked());
      expect(within(panel("각자 입력")).getByRole("radio", { name: /^공평하게/ })).toBeChecked();
    });
  });
});
