// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "@/lib/api/client";
import { type Station, stationByCode } from "@/lib/stations";
import raw from "@/lib/stations/index.gen.json";
import { blockedReason } from "@/lib/stations/scope";
import { CreateRoomForm } from "./create-form";

const createRoom = vi.fn();
const createCandidateRoom = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  warmUpServer: () => Promise.resolve(),
}));
vi.mock("@/lib/api/rooms", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/rooms")>()),
  createRoom: (...args: unknown[]) => createRoom(...args),
  createCandidateRoom: (...args: unknown[]) => createCandidateRoom(...args),
}));

function renderForm() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CreateRoomForm variant="candidate" />
    </QueryClientProvider>,
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function pickHost(user: User) {
  await user.type(screen.getByRole("combobox", { name: "내 출발역" }), "강남");
  await user.click(await screen.findByRole("option", { name: /^강남\s?2호선/ }));
}

async function addCandidate(user: User, name: string) {
  await user.type(screen.getByRole("combobox", { name: /번째 후보|첫 후보/ }), name);
  await screen.findAllByRole("option");
  // 노선 배지가 숫자가 아닌 역(동해선 등)도 있어 이름이 정확히 같은 항목을 고른다.
  const option = screen.getAllByRole("option").find((o) => within(o).queryByText(name, { exact: true }));
  if (!option) throw new Error(`후보 목록에 ${name}이 없다`);
  await user.click(option);
}

beforeEach(() => {
  window.localStorage.clear();
  createRoom.mockReset();
  createCandidateRoom.mockReset();
  push.mockReset();
});

describe("후보 비교 방 만들기(#286)", () => {
  it("추천 기준 대신 후보를 고르고, 2곳을 고르기 전에는 만들 수 없다", async () => {
    const user = userEvent.setup();
    renderForm();
    expect(screen.queryByRole("group", { name: "추천 기준" })).toBeNull();
    await pickHost(user);
    await addCandidate(user, "홍대입구");
    expect(screen.getByRole("button", { name: "방 만들기" })).toBeDisabled();
    await addCandidate(user, "성수");
    expect(screen.getByRole("list", { name: "고른 후보" })).toHaveTextContent(/1홍대입구.*2성수/);
    expect(screen.getByRole("button", { name: "방 만들기" })).toBeEnabled();
  });

  it("키보드로 고르거나 빼도 초점이 다음 후보 칸에 남고, 다섯 곳을 고르면 안내 줄로 간다", async () => {
    const user = userEvent.setup();
    renderForm();
    await addCandidate(user, "홍대입구");
    expect(screen.getByRole("combobox", { name: "2번째 후보" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "홍대입구 후보 빼기" }));
    expect(screen.getByRole("combobox", { name: "첫 후보" })).toHaveFocus();
    for (const name of ["홍대입구", "성수", "잠실", "합정", "강남"]) await addCandidate(user, name);
    expect(screen.getByText("후보는 5곳까지 고를 수 있어요.")).toHaveFocus();
  });

  it("후보를 고른 뒤 권역을 바꾸려 하면 지워지는 것을 후보라고 말한다", async () => {
    const user = userEvent.setup();
    renderForm();
    await addCandidate(user, "홍대입구");
    const busan = screen.queryByRole("button", { name: "부산권" });
    if (!busan) return; // 권역이 하나뿐인 색인에서는 권역 고르기가 없다.
    await user.click(busan);
    expect(screen.getByText(/고른 후보를 지우고 부산권으로 바꿀까요\?/)).toBeInTheDocument();
    await pickHost(user);
    await user.click(screen.getByRole("button", { name: "부산권" }));
    expect(screen.getByText(/고른 출발역과 후보를 지우고 부산권으로 바꿀까요\?/)).toBeInTheDocument();
  });

  it("만날 역이 아닌 역과 이미 고른 역은 고를 수 없다고 보인다", async () => {
    const user = userEvent.setup();
    renderForm();
    await addCandidate(user, "홍대입구");
    await user.type(screen.getByRole("combobox", { name: "2번째 후보" }), "홍대입구");
    expect(await screen.findByRole("option", { name: /홍대입구.*이미 고른 후보예요/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.keyboard("{Escape}");
    const field = screen.getByRole("combobox", { name: "2번째 후보" });
    await user.clear(field);
    await user.type(field, "신내");
    expect(await screen.findByRole("option", { name: /신내.*아직 비교할 수 없어요/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("후보 비교 경로로 보내고, 기기 설정에 후보 역 코드를 남긴다", async () => {
    createCandidateRoom.mockResolvedValue({
      roomId: "qt7yvmsht3",
      hostToken: "h",
      participantToken: "p",
      participantId: "x",
      roomHash: "abc",
    });
    const user = userEvent.setup();
    renderForm();
    await pickHost(user);
    await addCandidate(user, "홍대입구");
    await addCandidate(user, "성수");
    await user.click(screen.getByRole("button", { name: "홍대입구 후보 빼기" }));
    await addCandidate(user, "잠실");
    await addCandidate(user, "홍대입구");
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/r/qt7yvmsht3"));
    expect(createRoom).not.toHaveBeenCalled();
    expect(createCandidateRoom.mock.calls[0]?.[0]).toEqual({
      host: { originCode: "k3a" },
      candidates: ["bvq", "dxy", "ryf"],
    });
    expect(JSON.parse(window.localStorage.getItem("bby.recreate.qt7yvmsht3") ?? "null")).toMatchObject({
      kind: "candidate",
      mode: "fair",
      candidates: ["bvq", "dxy", "ryf"],
    });
  });

  it("이 경로를 모르는 서버(404)면 방이 없다는 말 대신 아직 쓸 수 없다고 알린다", async () => {
    createCandidateRoom.mockRejectedValue(new ApiRequestError(404, "ROOM_NOT_FOUND", "없음"));
    const user = userEvent.setup();
    renderForm();
    await pickHost(user);
    await addCandidate(user, "홍대입구");
    await addCandidate(user, "성수");
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("후보 비교를 아직 쓸 수 없어요");
  });
});

describe("후보 비교: 방의 구분에 계산할 수 없는 역(시간표 준비 중)", () => {
  // 지금 데이터의 부산권 만날 역 중 토요일에 계산할 수 없는 역과 계산할 수 있는 역. 데이터가 바뀌면 고르는 역도 따라간다.
  const busanMeeting = (raw as { meeting: string[] }).meeting
    .map((code) => stationByCode(code))
    .filter((s): s is Station => s?.region === "busan");
  const saturday = (s: Station) => blockedReason(s, { region: "busan", slot: "saturday-day", meeting: true });
  const blocked = busanMeeting.find((s) => saturday(s) !== null);
  const open = busanMeeting.filter((s) => saturday(s) === null);

  async function inBusan(user: User) {
    await user.click(screen.getByRole("button", { name: "부산권" }));
  }

  async function prepareTimeRemoval(blockedStation: Station, ...openStations: Station[]) {
    createCandidateRoom.mockResolvedValue({
      roomId: "qt7yvmsht3",
      hostToken: "h",
      participantToken: "p",
      participantId: "x",
      roomHash: "abc",
    });
    const user = userEvent.setup();
    renderForm();
    await inBusan(user);
    const origin = open.find((s) => s.supported);
    if (!origin) throw new Error("토요일에 고를 수 있는 부산권 출발역이 없다");
    await user.type(screen.getByRole("combobox", { name: "내 출발역" }), origin.name);
    const hostOption = screen.getAllByRole("option").find((o) => within(o).queryByText(origin.name, { exact: true }));
    if (!hostOption) throw new Error("출발역 항목 없음");
    await user.click(hostOption);
    // 토요일 01:00은 금요일 운행일의 밤이라 토요일에 계산되지 않는 역도 고를 수 있다.
    await user.click(screen.getByRole("button", { name: "+ 정확한 시각 넣기" }));
    fireEvent.change(screen.getByLabelText("시각"), { target: { value: "01:00" } });
    await user.click(screen.getByRole("radio", { name: /^이번 토요일/ }));
    for (const station of [blockedStation, ...openStations]) await addCandidate(user, station.name);
    return user;
  }

  it.runIf(blocked && open.length >= 2)("토요일이면 그 역은 흐리게 보이고 이유가 읽히며 고를 수 없다", async () => {
    if (!blocked) return;
    const user = userEvent.setup();
    renderForm();
    await inBusan(user);
    await user.click(screen.getByRole("radio", { name: /^이번 토요일/ }));
    await user.type(screen.getByRole("combobox", { name: "첫 후보" }), blocked.name);
    const option = await screen.findByRole("option", {
      name: new RegExp(`${blocked.name}.*시간표 준비 중이라 비교할 수 없어요`),
    });
    expect(option).toHaveAttribute("aria-disabled", "true");
  });

  it.runIf(blocked && open.length >= 2)(
    "후보를 고른 뒤 토요일로 바꾸면 빠지는 후보를 먼저 묻고, 남는 후보가 2곳보다 적으면 그렇게 말한다",
    async () => {
      if (!blocked || !open[0]) return;
      const user = userEvent.setup();
      renderForm();
      await inBusan(user);
      await addCandidate(user, blocked.name);
      await addCandidate(user, open[0].name);
      await user.click(screen.getByRole("radio", { name: /^이번 토요일/ }));
      const question = screen.getByText(/시간표 준비 중이라 후보에서 빠져요\. 바꿀까요\?/);
      expect(question).toHaveTextContent(blocked.name);
      expect(question).toHaveTextContent("남는 후보가 1곳이라 1곳을 더 골라야 방을 만들 수 있어요.");
      expect(question).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "취소" }));
      expect(screen.getByRole("radio", { name: /^이번 토요일/ })).not.toBeChecked();
      expect(screen.getByRole("list", { name: "고른 후보" })).toHaveTextContent(blocked.name);
      await user.click(screen.getByRole("radio", { name: /^이번 토요일/ }));
      await user.click(screen.getByRole("button", { name: "바꾸기" }));
      expect(screen.getByRole("radio", { name: /^이번 토요일/ })).toBeChecked();
      expect(screen.getByRole("list", { name: "고른 후보" })).not.toHaveTextContent(blocked.name);
      expect(screen.getByRole("list", { name: "고른 후보" })).toHaveTextContent(open[0].name);
    },
  );

  const saturdayBlocked = busanMeeting.filter((s) => saturday(s) !== null);

  it.runIf(saturdayBlocked.length >= 2 && open.length >= 1)(
    "묻는 동안 계산되지 않는 후보를 더 고르면 질문이 그 후보까지 세고, 바꾸면 그 후보도 빠진다(Codex 리뷰 1)",
    async () => {
      const [first, second] = saturdayBlocked;
      if (!first || !second || !open[0]) return;
      const user = userEvent.setup();
      renderForm();
      await inBusan(user);
      await addCandidate(user, first.name);
      await addCandidate(user, open[0].name);
      await user.click(screen.getByRole("radio", { name: /^이번 토요일/ }));
      expect(screen.getByText(/후보에서 빠져요/)).not.toHaveTextContent(second.name);
      await addCandidate(user, second.name);
      const question = screen.getByText(/후보에서 빠져요/);
      expect(question).toHaveTextContent(`${first.name}·${second.name}`);
      expect(question).toHaveTextContent("남는 후보가 1곳이라 1곳을 더 골라야 방을 만들 수 있어요.");
      await user.click(screen.getByRole("button", { name: "바꾸기" }));
      const picked = screen.getByRole("list", { name: "고른 후보" });
      expect(picked).not.toHaveTextContent(first.name);
      expect(picked).not.toHaveTextContent(second.name);
      expect(picked).toHaveTextContent(open[0].name);
      expect(screen.getByRole("button", { name: "방 만들기" })).toBeDisabled();
    },
  );

  it.runIf(blocked && open.length >= 2)(
    "질문을 취소하거나 바꾸면 초점이 변경을 시작한 날짜 칩으로 돌아온다(Codex 리뷰 4)",
    async () => {
      if (!blocked || !open[0]) return;
      const user = userEvent.setup();
      renderForm();
      await inBusan(user);
      await addCandidate(user, blocked.name);
      await addCandidate(user, open[0].name);
      const saturdayChip = screen.getByRole("radio", { name: /^이번 토요일/ });
      await user.click(saturdayChip);
      expect(screen.getByText(/후보에서 빠져요/)).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "취소" }));
      expect(saturdayChip).toHaveFocus();
      await user.click(saturdayChip);
      await user.click(screen.getByRole("button", { name: "바꾸기" }));
      expect(saturdayChip).toHaveFocus();
      expect(saturdayChip).toBeChecked();
    },
  );

  it.runIf(blocked && open.length >= 2)(
    "정확한 시각 빼기를 묻고 취소하면 시각 칸과 값이 그대로이고 그 시각으로 보낸다(Codex 리뷰 2)",
    async () => {
      if (!blocked || !open[0]) return;
      const user = await prepareTimeRemoval(blocked, open[0]);
      await user.click(screen.getByRole("button", { name: "정확한 시각 빼기" }));
      expect(screen.getByText(/후보에서 빠져요/)).toHaveTextContent(blocked.name);
      await user.click(screen.getByRole("button", { name: "취소" }));
      expect(screen.getByRole("button", { name: "정확한 시각 빼기" })).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByLabelText("시각")).toBeVisible();
      expect(screen.getByLabelText("시각")).toHaveValue("01:00");
      expect(screen.getByRole("button", { name: "정확한 시각 빼기" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "방 만들기" }));
      await waitFor(() => expect(createCandidateRoom).toHaveBeenCalledTimes(1));
      expect(createCandidateRoom.mock.calls[0]?.[0]).toMatchObject({ meetingTime: "01:00" });
      expect(createCandidateRoom.mock.calls[0]?.[0].candidates).toContain(blocked.code);
    },
  );

  it.runIf(blocked && open.length >= 2)(
    "정확한 시각 빼기를 승인하면 시각 칸이 닫히고 초점이 토글로 돌아오며 시각 없이 남은 후보로 방을 만든다",
    async () => {
      const [first, second] = open;
      if (!blocked || !first || !second) return;
      const user = await prepareTimeRemoval(blocked, first, second);
      await user.click(screen.getByRole("button", { name: "정확한 시각 빼기" }));
      const question = screen.getByText(/후보에서 빠져요/);
      expect(question).toHaveTextContent(blocked.name);
      await user.click(screen.getByRole("button", { name: "바꾸기" }));

      expect(question).not.toBeInTheDocument();
      const toggle = screen.getByRole("button", { name: "+ 정확한 시각 넣기" });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(toggle).toHaveFocus();
      const time = screen.getByLabelText("시각");
      expect(time).not.toBeVisible();
      expect(time).toHaveValue("");
      expect(screen.getByRole("list", { name: "고른 후보" })).not.toHaveTextContent(blocked.name);

      await user.click(screen.getByRole("button", { name: "방 만들기" }));
      await waitFor(() => expect(createCandidateRoom).toHaveBeenCalledTimes(1));
      const request = createCandidateRoom.mock.calls[0]?.[0];
      expect(request).toMatchObject({ candidates: [first.code, second.code] });
      expect(request.meetingTime ?? "").toBe("");
    },
  );

  it.runIf(blocked && open.length >= 2)(
    "시각 빼기를 취소한 뒤 시각 칸을 지워도 칸이 열린 채 초점이 남는다(Codex 재검토)",
    async () => {
      if (!blocked || !open[0] || !open[1]) return;
      const user = userEvent.setup();
      renderForm();
      await inBusan(user);
      const origin = busanMeeting.find((s) => s.supported && saturday(s) === null);
      if (!origin) return;
      await user.type(screen.getByRole("combobox", { name: "내 출발역" }), origin.name);
      const hostOption = screen.getAllByRole("option").find((o) => within(o).queryByText(origin.name, { exact: true }));
      if (!hostOption) throw new Error("출발역 항목 없음");
      await user.click(hostOption);
      await user.click(screen.getByRole("button", { name: "+ 정확한 시각 넣기" }));
      fireEvent.change(screen.getByLabelText("시각"), { target: { value: "01:00" } });
      await user.click(screen.getByRole("radio", { name: /^이번 토요일/ }));
      for (const station of [blocked, open[0], open[1]]) await addCandidate(user, station.name);
      await user.click(screen.getByRole("button", { name: "정확한 시각 빼기" }));
      await user.click(screen.getByRole("button", { name: "취소" }));
      await user.click(screen.getByRole("button", { name: `${blocked.name} 후보 빼기` }));
      const time = screen.getByLabelText("시각");
      time.focus();
      fireEvent.change(time, { target: { value: "" } });
      expect(screen.getByRole("button", { name: "정확한 시각 빼기" })).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByLabelText("시각")).toBeVisible();
      expect(screen.getByLabelText("시각")).toHaveFocus();
      fireEvent.change(screen.getByLabelText("시각"), { target: { value: "02:00" } });
      expect(screen.getByLabelText("시각")).toHaveValue("02:00");
    },
  );

  it.runIf(blocked && open.length >= 2)(
    "포인터로 눌러 초점이 옮겨지지 않은 컨트롤에서 질문을 열어도, 닫은 뒤 그 컨트롤로 초점이 돌아온다(Codex 재검토)",
    async () => {
      if (!blocked || !open[0]) return;
      const user = userEvent.setup();
      renderForm();
      await inBusan(user);
      await addCandidate(user, blocked.name);
      await addCandidate(user, open[0].name);
      // WebKit은 마우스로 누른 버튼·라디오에 초점을 주지 않는다. 초점 없이 누른 것과 같게 pointerdown과 click만 보낸다.
      const chip = screen.getByRole("radio", { name: /^이번 토요일/ });
      (document.activeElement as HTMLElement | null)?.blur();
      fireEvent.pointerDown(chip);
      fireEvent.click(chip);
      expect(screen.getByText(/후보에서 빠져요/)).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "취소" }));
      expect(chip).toHaveFocus();
    },
  );

  it.runIf(blocked && open.length >= 2)("묻지 않는 '시각 빼기'는 지금처럼 바로 칸을 닫는다", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "+ 정확한 시각 넣기" }));
    fireEvent.change(screen.getByLabelText("시각"), { target: { value: "19:30" } });
    await user.click(screen.getByRole("button", { name: "정확한 시각 빼기" }));
    expect(screen.getByRole("button", { name: "+ 정확한 시각 넣기" })).toHaveAttribute("aria-expanded", "false");
  });

  it.runIf(blocked && open.length >= 2)("빠지는 후보가 없으면 묻지 않고 바로 바꾼다", async () => {
    if (!open[0] || !open[1]) return;
    const user = userEvent.setup();
    renderForm();
    await inBusan(user);
    await addCandidate(user, open[0].name);
    await addCandidate(user, open[1].name);
    await user.click(screen.getByRole("radio", { name: /^이번 토요일/ }));
    expect(screen.queryByText(/후보에서 빠져요/)).toBeNull();
    expect(screen.getByRole("radio", { name: /^이번 토요일/ })).toBeChecked();
  });
});
