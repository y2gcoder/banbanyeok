// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareActions } from "@/components/share/share-actions";
import { track } from "@/lib/analytics";
import { captureEarlyResultClick } from "./early-result-clicks";

vi.mock("@/lib/analytics", async (importOriginal) => ({ ...(await importOriginal<object>()), track: vi.fn() }));

const PATH = "/s?v=2&o=k3a.ryf&m=f&t=weekday-day";
const TITLE = "강남역에서 만나요";
const TEXT = "민수 22분 · 영희 25분";

function Toggle() {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" data-early-result-click="details" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      자세히
    </button>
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
  render(
    <main>
      <Toggle />
      <ShareActions path={PATH} title={TITLE} text={TEXT} earlyClickKey="share" />
    </main>,
  );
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

  it("다른 탭과 섞여도 누른 순서대로 재생하고 공유는 한 번만 부른다", async () => {
    share.mockResolvedValue();
    const details = screen.getByRole("button", { name: "자세히" });
    earlyTap(details);
    earlyTap(shareButton());
    earlyTap(details);
    expect(share).not.toHaveBeenCalled();

    await hydrate();

    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(share).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(1);
  });

  it("수화 전에 두 번 탭하면 한 번만 재생하고, 시트가 열려 있는 동안 링크 대화상자가 겹쳐 뜨지 않는다", async () => {
    let closeSheet: () => void = () => {};
    share.mockImplementation(() => new Promise<void>((resolve) => (closeSheet = resolve)));
    earlyTap(shareButton());
    earlyTap(shareButton());
    let replayed = false;
    window.addEventListener("bby:early-clicks-replayed", () => (replayed = true), { once: true });

    await act(async () => {
      window.bbyFinishResultHydration?.(screen.getByRole("main"));
    });
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(replayed).toBe(false);

    await act(async () => closeSheet());
    await waitFor(() => expect(replayed).toBe(true));
    expect(share).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(track).toHaveBeenCalledTimes(1);

    shareButton().click();
    expect(share).toHaveBeenCalledTimes(2);
  });

  it("활성화 만료로 거절돼 링크 대화상자가 열리는 사이에는 큐의 다음 탭이 재생되지 않는다", async () => {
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
  });

  it("공유 시트가 열려 있는 동안 큐의 다음 탭은 기다리고, 시트가 닫히면 이어서 재생한다", async () => {
    let closeSheet: () => void = () => {};
    share.mockImplementation(() => new Promise<void>((resolve) => (closeSheet = resolve)));
    const details = screen.getByRole("button", { name: "자세히" });
    earlyTap(shareButton());
    earlyTap(details);
    let replayed = false;
    window.addEventListener("bby:early-clicks-replayed", () => (replayed = true), { once: true });

    await act(async () => {
      window.bbyFinishResultHydration?.(screen.getByRole("main"));
    });
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(replayed).toBe(false);

    await act(async () => closeSheet());
    await waitFor(() => expect(replayed).toBe(true));
    expect(details).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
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
