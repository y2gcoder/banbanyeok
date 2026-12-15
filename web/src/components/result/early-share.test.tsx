// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareActions } from "@/components/share/share-actions";
import { track } from "@/lib/analytics";
import { captureEarlyResultClick } from "@/lib/hydration/early-result-clicks";

vi.mock("@/lib/analytics", async (importOriginal) => ({ ...(await importOriginal<object>()), track: vi.fn() }));

const PATH = "/s?v=2&o=k3a.ryf&m=f&t=weekday-day";
const TITLE = "강남역에서 만나요";
const TEXT = "민수 22분 · 영희 25분";

// 결과 화면의 축소판. 모드 탭은 새 추천 결과를 기다리게 만든다(`data-early-result-stale`).
function Screen() {
  const [open, setOpen] = useState(false);
  const [stale, setStale] = useState(false);
  return (
    <main data-early-result-stale={stale ? "" : undefined}>
      <button type="button" data-early-result-click="details" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        자세히
      </button>
      <button type="button" data-early-result-click="mode-fast" onClick={() => setStale(true)}>
        빨리 만나기
      </button>
      <button type="button" onClick={() => setStale(false)}>
        응답 도착
      </button>
      <ShareActions path={PATH} title={TITLE} text={TEXT} earlyClickKey="share" />
    </main>
  );
}

let capture: (event: Event) => void;
const share = vi.fn<(data: ShareData) => Promise<void>>();

function earlyTap(target: HTMLElement) {
  const event = {
    target,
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
  if (!event.defaultPrevented) target.click();
}

async function hydrate() {
  const main = screen.getByRole("main");
  let replayed = false;
  window.addEventListener(
    "bby:early-clicks-replayed",
    () => {
      replayed = true;
    },
    { once: true },
  );
  await act(async () => {
    window.bbyFinishResultHydration?.(main);
  });
  await waitFor(() => expect(replayed).toBe(true));
}

function shareButton() {
  return screen.getByRole("button", { name: "카톡으로 보내기" });
}

beforeEach(() => {
  vi.mocked(track).mockClear();
  share.mockReset();
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
  const add = vi.spyOn(window, "addEventListener");
  new Function(captureEarlyResultClick)();
  const added = add.mock.calls.find(([type]) => type === "click");
  if (!added) throw new Error("click 리스너가 등록되지 않았다");
  capture = added[1] as (event: Event) => void;
  render(<Screen />);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.bbyFinishResultHydration;
  Reflect.deleteProperty(navigator, "share");
});

describe("수화 전 공유 탭", () => {
  it("공유 시트가 없는 기기: 수화 전 한 번 탭하면 수화 뒤 링크 대화상자가 올바른 주소로 열린다", async () => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    earlyTap(shareButton());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(track).not.toHaveBeenCalled();

    await hydrate();

    const dialog = await screen.findByRole("dialog", { name: "링크를 보내 주세요" });
    expect(within(dialog).getByRole("textbox", { name: "링크" })).toHaveValue(`${window.location.origin}${PATH}`);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("share_clicked", { channel: "system", link_type: "url_state" });
  });

  it("공유 시트가 있는 기기: 수화 뒤 재생이 시스템 공유를 한 번 부른다", async () => {
    share.mockResolvedValue();
    earlyTap(shareButton());
    expect(share).not.toHaveBeenCalled();

    await hydrate();

    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ title: TITLE, text: TEXT, url: `${window.location.origin}${PATH}` });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("share_clicked", { channel: "system", link_type: "url_state" });
  });

  it("공유 시트가 활성화 만료로 거절하면 조용히 끝나지 않고 링크 대화상자가 열린다", async () => {
    share.mockRejectedValue(new DOMException("Must be handling a user gesture", "NotAllowedError"));
    earlyTap(shareButton());

    await hydrate();

    const dialog = await screen.findByRole("dialog", { name: "링크를 보내 주세요" });
    expect(within(dialog).getByRole("textbox", { name: "링크" })).toHaveValue(`${window.location.origin}${PATH}`);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(track).toHaveBeenCalledTimes(1);
  });

  it("사용자가 공유 시트를 닫으면 링크 대화상자를 열지 않는다", async () => {
    share.mockRejectedValue(new DOMException("canceled", "AbortError"));
    earlyTap(shareButton());

    await hydrate();

    expect(share).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("공유는 마지막 탭이다: 앞의 탭은 순서대로 재생하고 뒤의 탭은 버린다", async () => {
    share.mockResolvedValue();
    const details = screen.getByRole("button", { name: "자세히" });
    earlyTap(details);
    earlyTap(shareButton());
    earlyTap(details);

    await hydrate();

    expect(details).toHaveAttribute("aria-expanded", "true");
    expect(share).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(1);
  });

  it("수화 전에 두 번 탭하면 한 번만 재생한다. 시트가 열려 있는 동안의 탭은 공유도 대화상자도 더하지 않는다", async () => {
    let closeSheet: () => void = () => {};
    share.mockImplementation(() => new Promise<void>((resolve) => (closeSheet = resolve)));
    earlyTap(shareButton());
    earlyTap(shareButton());

    await hydrate();

    expect(share).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    shareButton().click();
    expect(share).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();

    await act(async () => closeSheet());
    shareButton().click();
    expect(share).toHaveBeenCalledTimes(2);
  });

  it("활성화 만료로 거절돼 링크 대화상자가 열릴 때 공유 뒤의 탭은 재생되지 않는다", async () => {
    share.mockImplementation(
      () =>
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new DOMException("Must be handling a user gesture", "NotAllowedError")), 80),
        ),
    );
    const details = screen.getByRole("button", { name: "자세히" });
    earlyTap(shareButton());
    earlyTap(details);

    await hydrate();

    expect(await screen.findByRole("dialog", { name: "링크를 보내 주세요" })).toBeVisible();
    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(share).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(1);
  });

  it("새 결과를 기다리게 만든 탭 뒤의 공유는 버린다. 응답이 나중에 와도 실행되지 않고, 직접 누른 링크 복사·자세히에 가로채이지 않는다", async () => {
    share.mockResolvedValue();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    earlyTap(screen.getByRole("button", { name: "빨리 만나기" }));
    earlyTap(shareButton());

    await hydrate();
    expect(share).not.toHaveBeenCalled();

    await act(async () => {
      screen.getByRole("button", { name: "링크 복사" }).click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    await act(async () => {
      screen.getByRole("button", { name: "자세히" }).click();
    });
    expect(screen.getByRole("button", { name: "자세히" })).toHaveAttribute("aria-expanded", "true");
    await act(async () => {
      screen.getByRole("button", { name: "응답 도착" }).click();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(share).not.toHaveBeenCalled();
    expect(vi.mocked(track).mock.calls.map(([name]) => name)).toEqual(["share_clicked"]);

    await act(async () => {
      shareButton().click();
    });
    expect(share).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(2);
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("수화 뒤의 탭은 가로채지 않고 한 번만 공유한다", async () => {
    share.mockResolvedValue();
    const removed = vi.spyOn(window, "removeEventListener");
    await hydrate();
    expect(removed).toHaveBeenCalledWith("click", capture, true);
    shareButton().click();
    await act(async () => {});

    expect(share).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(1);
  });
});
