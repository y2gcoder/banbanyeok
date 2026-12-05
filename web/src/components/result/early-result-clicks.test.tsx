// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { captureEarlyResultClick } from "./early-result-clicks";

function Result({ shareKey = 1 }: { shareKey?: number }) {
  const [mode, setMode] = useState("fair");
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [shared, setShared] = useState(0);
  return (
    <main>
      <output aria-label="모드">{mode}</output>
      <output aria-label="자세히 상태">{open ? "열림" : "닫힘"}</output>
      <output aria-label="공유 횟수">{shared}</output>
      <button
        key={shareKey}
        type="button"
        data-early-result-click="share"
        data-early-result-final
        onClick={() => setShared((n) => n + 1)}
      >
        공유
      </button>
      <button type="button" data-early-result-click="mode-fast" onClick={() => setMode("fast")}>
        빨리 만나기
      </button>
      <button type="button" data-early-result-click="details" onClick={() => setOpen((v) => !v)}>
        자세히
      </button>
      <button type="button" data-early-result-click="mode-favor" onClick={() => setMode("favor")}>
        누구 쪽으로
      </button>
      <a href="#left">다시 입력</a>
      <button type="button" data-early-result-click="draw" onClick={() => setDialog(true)}>
        사다리
      </button>
      {dialog ? <div data-slot="dialog-content">대화상자</div> : null}
    </main>
  );
}

let capture: (event: Event) => void;
let removed: MockInstance<typeof window.removeEventListener>;
let rerenderResult: (ui: ReactElement) => void;

// jsdom은 isTrusted를 고칠 수 없어, 사용자가 실제로 누른 클릭을 이 모양의 객체로 흉내 낸다.
function earlyTap(name: string, target = screen.getByRole("button", { name }), isTrusted = true) {
  const event = {
    target,
    isTrusted,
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
  // 캡처 리스너가 걷힌 뒤의 클릭은 가로채이지 않고 앱의 핸들러에 닿는다.
  if (!removed.mock.calls.some(([type, listener]) => type === "click" && listener === capture)) {
    capture(event as unknown as Event);
  }
  if (!event.defaultPrevented) event.target.click();
  return event;
}

async function finishHydration() {
  const main = screen.getByRole("main");
  await act(async () => {
    window.bbyFinishResultHydration?.(main);
    await vi.runAllTimersAsync();
  });
}

async function startReplay() {
  const main = screen.getByRole("main");
  await act(async () => {
    window.bbyFinishResultHydration?.(main);
  });
}

async function drain() {
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  const add = vi.spyOn(window, "addEventListener");
  removed = vi.spyOn(window, "removeEventListener");
  new Function(captureEarlyResultClick)();
  const added = add.mock.calls.find(([type]) => type === "click");
  if (!added) throw new Error("click 리스너가 등록되지 않았다");
  capture = added[1] as (event: Event) => void;
  ({ rerender: rerenderResult } = render(<Result />));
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

  it("재생 도중 들어온 실제 클릭은 남은 재생 뒤에서 처리해 마지막 선택을 덮지 않는다", async () => {
    earlyTap("자세히");
    earlyTap("빨리 만나기");
    await startReplay();
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("열림");
    expect(screen.getByLabelText("모드")).toHaveTextContent("fair");
    const live = earlyTap("누구 쪽으로");
    expect(live.defaultPrevented).toBe(true);
    expect(screen.getByLabelText("모드")).toHaveTextContent("fair");
    await drain();
    expect(screen.getByLabelText("모드")).toHaveTextContent("favor");
  });

  it("재생이 끝나면 완료 이벤트를 한 번 보낸다", async () => {
    const done = vi.fn();
    window.addEventListener("bby:early-clicks-replayed", done);
    earlyTap("자세히");
    await finishHydration();
    window.removeEventListener("bby:early-clicks-replayed", done);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("화면이 분리되면 남은 탭을 재생하지 않고 완료한다", async () => {
    document.body.innerHTML = "";
    const onDetails = vi.fn();
    const { unmount } = render(<Result />);
    screen.getByRole("button", { name: "자세히" }).addEventListener("click", onDetails);
    earlyTap("자세히");
    earlyTap("자세히");
    earlyTap("자세히");
    await startReplay();
    expect(onDetails).toHaveBeenCalledTimes(1);
    unmount();
    await drain();
    expect(onDetails).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith("click", capture, true);
  });

  it("화면이 분리된 뒤의 클릭은 가로채지 않는다", async () => {
    const orphan = screen.getByRole("button", { name: "자세히" });
    earlyTap("자세히");
    await startReplay();
    cleanup();
    expect(earlyTap("자세히", orphan).defaultPrevented).toBe(false);
  });

  it("수화 전에는 합성 클릭을 가로채지 않는다", () => {
    expect(earlyTap("자세히", undefined, false).defaultPrevented).toBe(false);
  });

  it("재생 도중 키 입력이 만든 합성 클릭도 남은 재생 뒤에서 처리한다", async () => {
    earlyTap("자세히");
    earlyTap("빨리 만나기");
    await startReplay();
    const synthesized = earlyTap("누구 쪽으로", undefined, false);
    expect(synthesized.defaultPrevented).toBe(true);
    await drain();
    expect(screen.getByLabelText("모드")).toHaveTextContent("favor");
  });

  it("재생 도중 같은 탭에서 열리는 링크를 누르면 남은 탭을 재생하지 않는다", async () => {
    earlyTap("자세히");
    earlyTap("빨리 만나기");
    earlyTap("자세히");
    await startReplay();
    earlyTap("다시 입력", screen.getByRole("link", { name: "다시 입력" }));
    await drain();
    expect(screen.getByLabelText("모드")).toHaveTextContent("fair");
    expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("열림");
  });

  describe("마지막 탭(공유)", () => {
    const shares = () => screen.getByLabelText("공유 횟수");
    const stale = () => screen.getByRole("main");

    it("새 결과가 올 때까지 기다리고, 그 앞의 탭은 바로 재생한다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("빨리 만나기");
      earlyTap("공유");
      await startReplay();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(screen.getByLabelText("모드")).toHaveTextContent("fast");
      expect(shares()).toHaveTextContent("0");

      stale().removeAttribute("data-early-result-stale");
      await drain();
      expect(shares()).toHaveTextContent("1");
    });

    it("새 결과가 오기 전에는 시간이 지나도 재생하지 않는다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(shares()).toHaveTextContent("0");
    });

    it("재생한 뒤에는 큐를 끝낸다: 그 뒤에 누른 탭은 재생하지 않고 완료 이벤트를 보낸다", async () => {
      const finished = vi.fn();
      window.addEventListener("bby:early-clicks-replayed", finished, { once: true });
      earlyTap("자세히");
      earlyTap("공유");
      earlyTap("빨리 만나기");
      await finishHydration();
      expect(screen.getByLabelText("자세히 상태")).toHaveTextContent("열림");
      expect(shares()).toHaveTextContent("1");
      expect(screen.getByLabelText("모드")).toHaveTextContent("fair");
      expect(finished).toHaveBeenCalledTimes(1);
    });

    it("기다리는 동안 같은 탭에서 열리는 링크를 누르면 결과가 와도 재생하지 않는다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      earlyTap("다시 입력", screen.getByRole("link", { name: "다시 입력" }));
      stale().removeAttribute("data-early-result-stale");
      await drain();
      expect(shares()).toHaveTextContent("0");
    });

    it("기다리는 동안 화면을 떠나면 재생하지 않는다", async () => {
      document.body.innerHTML = "";
      const { unmount } = render(<Result />);
      const onShare = vi.fn();
      screen.getByRole("button", { name: "공유" }).addEventListener("click", onShare);
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      unmount();
      await drain();
      expect(onShare).not.toHaveBeenCalled();
    });

    it("기다리는 동안 다시 누른 공유는 삼키고, 공유는 한 번만 한다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      expect(earlyTap("공유").defaultPrevented).toBe(true);
      stale().removeAttribute("data-early-result-stale");
      await drain();
      expect(shares()).toHaveTextContent("1");
    });

    it("두 번 눌러 둬도 한 번만 재생한다", async () => {
      earlyTap("공유");
      earlyTap("공유");
      await finishHydration();
      expect(shares()).toHaveTextContent("1");
    });

    it("기다리는 동안 다른 버튼을 실제로 누르면 그 탭은 바로 처리하고 기다리던 공유는 취소한다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      let intercepted = true;
      await act(async () => {
        intercepted = earlyTap("빨리 만나기").defaultPrevented;
      });
      expect(intercepted).toBe(false);
      expect(screen.getByLabelText("모드")).toHaveTextContent("fast");

      stale().removeAttribute("data-early-result-stale");
      await drain();
      expect(shares()).toHaveTextContent("0");
    });

    it("기다리는 동안 앱이 스스로 부른 클릭은 공유를 취소하지 않는다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      await act(async () => {
        screen.getByRole("button", { name: "빨리 만나기" }).click();
      });
      stale().removeAttribute("data-early-result-stale");
      await drain();
      expect(shares()).toHaveTextContent("1");
    });

    it("기다리는 동안 공유 버튼이 다시 그려져도 새 버튼을 누른다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      const before = screen.getByRole("button", { name: "공유" });
      await act(async () => rerenderResult(<Result shareKey={2} />));
      expect(screen.getByRole("button", { name: "공유" })).not.toBe(before);
      stale().removeAttribute("data-early-result-stale");
      await drain();
      expect(shares()).toHaveTextContent("1");
    });

    it("기다리는 동안 모달이 열리면 재생하지 않는다", async () => {
      stale().setAttribute("data-early-result-stale", "");
      earlyTap("공유");
      await startReplay();
      screen.getByRole("button", { name: "사다리" }).click();
      stale().removeAttribute("data-early-result-stale");
      await drain();
      expect(shares()).toHaveTextContent("0");
    });
  });

  it("큐는 대기 중인 탭을 64개까지만 받고 그 뒤 탭은 가로채지 않는다", () => {
    for (let i = 0; i < 64; i++) earlyTap("자세히");
    expect(earlyTap("자세히").defaultPrevented).toBe(false);
  });

  it("재생해서 비운 자리에는 재생 도중 들어온 탭을 받는다", async () => {
    for (let i = 0; i < 64; i++) earlyTap("자세히");
    await startReplay();
    expect(earlyTap("누구 쪽으로").defaultPrevented).toBe(true);
  });

  it("수화가 끝나면 리스너를 걷어 수화 뒤의 탭을 가로채지 않는다", async () => {
    earlyTap("자세히");
    await finishHydration();
    expect(window.bbyFinishResultHydration).toBeUndefined();
    expect(removed).toHaveBeenCalledWith("click", capture, true);
  });
});
