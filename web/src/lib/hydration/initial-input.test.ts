// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { recordEarlyInputOrder } from "./early-input-order";
import { changedBeforeHydration, lastChangedBeforeHydration } from "./initial-input";

/** 서버가 그린 칸(기본값이 곧 서버 값). */
function serverInput(html: string): HTMLInputElement {
  document.body.insertAdjacentHTML("beforeend", html);
  return document.body.lastElementChild as HTMLInputElement;
}

function userSets(input: HTMLInputElement, change: (input: HTMLInputElement) => void) {
  change(input);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

afterEach(() => {
  document.body.innerHTML = "";
  delete (window as { bbyEarlyInputOrder?: unknown }).bbyEarlyInputOrder;
});

describe("수화 전 입력", () => {
  it("글자는 값, 라디오는 선택이 서버 기본값과 다르면 입력이다", () => {
    const text = serverInput('<input type="text" value="">');
    const radio = serverInput('<input type="radio" name="r">');
    expect([changedBeforeHydration(text), changedBeforeHydration(radio)]).toEqual([false, false]);
    text.value = "민수";
    radio.checked = true;
    expect([changedBeforeHydration(text), changedBeforeHydration(radio)]).toEqual([true, true]);
  });

  it("마지막으로 건드린 칸이 DOM 순서와 상관없이 이긴다", () => {
    new Function(recordEarlyInputOrder)();
    const date = serverInput('<input type="date">');
    const chip = serverInput('<input type="radio" name="day" value="tomorrow">');
    userSets(chip, (input) => {
      input.checked = true;
    });
    userSets(date, (input) => {
      input.value = "2027-01-15";
    });
    expect(lastChangedBeforeHydration([date, chip])).toBe(date);
    userSets(chip, (input) => {
      input.checked = true;
    });
    expect(lastChangedBeforeHydration([date, chip])).toBe(chip);
  });

  it("순서 기록이 없으면 넘긴 순서의 마지막, 입력이 없으면 없다", () => {
    const a = serverInput('<input type="text">');
    const b = serverInput('<input type="text">');
    expect(lastChangedBeforeHydration([a, b])).toBeUndefined();
    a.value = "x";
    b.value = "y";
    expect(lastChangedBeforeHydration([a, b])).toBe(b);
  });
});
