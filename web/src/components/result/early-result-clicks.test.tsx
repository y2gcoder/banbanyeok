// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureEarlyResultClick } from "./early-result-clicks";

function Result() {
  const [mode, setMode] = useState("fair");
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  return (
    <main>
      <output aria-label="모드">{mode}</output>
      <output aria-label="자세히 상태">{open ? "열림" : "닫힘"}</output>
      <button type="button" data-early-result-click="mode-fast" onClick={() => setMode("fast")}>
        빨리 만나기
      </button>
      <button type="button" data-early-result-click="details" onClick={() => setOpen((v) => !v)}>
        자세히
      </button>
      <button type="button" data-early-result-click="draw" onClick={() => setDialog(true)}>
        사다리
      </button>
      {dialog ? <div data-slot="dialog-content">대화상자</div> : null}
    </main>
  );
}

let capture: (event: Event) => void;
let removed: ReturnType<typeof vi.spyOn>;

// jsdom은 isTrusted를 고칠 수 없어, 사용자가 실제로 누른 클릭을 이 모양의 객체로 흉내 낸다.
function earlyTap(name: string) {
  const event = {
    target: screen.getByRole("button", { name }),
    isTrusted: true,
    defaultPrevented: false,
    button: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopImmediatePropagation: vi.fn(),
  };
  capture(event as unknown as Event);
  return event;
}

async function finishHydration() {
  const main = screen.getByRole("main");
  await act(async () => {
    window.bbyFinishResultHydration?.(main);
    await vi.runAllTimersAsync();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  const add = vi.spyOn(window, "addEventListener");
  removed = vi.spyOn(window, "removeEventListener");
  new Function(captureEarlyResultClick)();
  const registered = add.mock.calls.find(([type]) => type === "click");
  if (!registered) throw new Error("click 리스너가 등록되지 않았다");
  capture = registered[1] as (event: Event) => void;
  render(<Result />);
});

afterEach(() => {
  vi.useRealTimers();
  delete window.bbyFinishResultHydration;
});

describe("수화 전 결과 화면 탭 재생", () => {
  it("수화 전 탭은 기본 동작을 막는다", () => {
    expect(earlyTap("자세히").defaultPrevented).toBe(true);
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("닫힘");
  });

  it("'자세히'를 두 번 탭하면 닫힌 채로 끝난다", async () => {
    earlyTap("자세히");
    earlyTap("자세히");
    await finishHydration();
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("닫힘");
  });

  it("'자세히'를 세 번 탭하면 열린다", async () => {
    earlyTap("자세히");
    earlyTap("자세히");
    earlyTap("자세히");
    await finishHydration();
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("열림");
  });

  it("모드 탭을 바꾼 뒤 '자세히'를 탭하면 둘 다 반영한다", async () => {
    earlyTap("빨리 만나기");
    earlyTap("자세히");
    await finishHydration();
    expect(screen.getByLabelText("모드")).toHaveTextContent("fast");
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("열림");
  });

  it("탭이 없으면 아무것도 재생하지 않는다", async () => {
    await finishHydration();
    expect(screen.getByLabelText("모드")).toHaveTextContent("fair");
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("닫힘");
  });

  it("모달 대화상자가 열리면 그 뒤에 가려진 탭은 재생하지 않는다", async () => {
    earlyTap("사다리");
    earlyTap("빨리 만나기");
    earlyTap("자세히");
    await finishHydration();
    expect(screen.getByText("대화상자")).toBeInTheDocument();
    expect(screen.getByLabelText("모드")).toHaveTextContent("fair");
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("닫힘");
  });

  it("수화가 끝나면 리스너를 걷어 수화 뒤의 탭을 가로채지 않는다", async () => {
    earlyTap("자세히");
    await finishHydration();
    expect(window.bbyFinishResultHydration).toBeUndefined();
    expect(removed).toHaveBeenCalledWith("click", capture, true);
  });
});
