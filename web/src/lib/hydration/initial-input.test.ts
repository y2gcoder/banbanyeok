// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { recordEarlyInputOrder } from "./early-input-order";
import { changedBeforeHydration, lastChangedBeforeHydration } from "./initial-input";

/** 서버가 그린 칸(기본값이 곧 서버 값). */
function serverInput(html: string): HTMLInputElement {
  document.body.insertAdjacentHTML("beforeend", html);
  return document.body.lastElementChild as HTMLInputElement;
}

function userTypes(input: HTMLInputElement, value: string) {
  input.value = value;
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

  it("마지막으로 고른 칸이 DOM 순서와 상관없이 이기고, 이미 골라진 라디오를 다시 눌러도 마지막이 된다", () => {
    new Function(recordEarlyInputOrder)();
    const date = serverInput('<input type="date">');
    const chip = serverInput('<input type="radio" name="day" value="tomorrow">');
    chip.click();
    userTypes(date, "2027-01-15");
    expect(lastChangedBeforeHydration([date, chip])).toBe(date);
    // 칩은 이미 골라져 있어 다시 눌러도 input·change가 나지 않는다.
    chip.click();
    expect(lastChangedBeforeHydration([date, chip])).toBe(chip);
  });

  it("값을 바꾸지 않은 누름(달력 열기)은 순서에 넣지 않는다", () => {
    new Function(recordEarlyInputOrder)();
    const date = serverInput('<input type="date">');
    const chip = serverInput('<input type="radio" name="day" value="tomorrow">');
    userTypes(date, "2027-01-15");
    chip.click();
    date.click();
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
