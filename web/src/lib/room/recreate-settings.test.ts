// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { hasRoomSettings, pruneRoomSettings, saveRoomSettings, takeRoomSettings } from "./recreate-settings";

const DAY = 86_400_000;
const T0 = Date.parse("2026-11-30T00:00:00Z");

beforeEach(() => window.localStorage.clear());

describe("방 설정의 기기 저장(처리방침 11항)", () => {
  it("입력 방식·추천 기준·시간대·예상 인원과 쓴 시각만 방 ID별 키에 둔다", () => {
    saveRoomSettings("QT7YVMSHT3", { kind: "room", mode: "fast", band: "evening", expectedCount: 3 }, T0);
    expect(JSON.parse(window.localStorage.getItem("bby.recreate.qt7yvmsht3") ?? "null")).toEqual({
      v: 1,
      kind: "room",
      mode: "fast",
      band: "evening",
      expectedCount: 3,
      usedAt: "2026-11-30T00:00:00.000Z",
    });
  });

  it("후보 비교 방은 방장이 고른 후보 역 코드를 고른 순서대로 더 둔다", () => {
    saveRoomSettings("qt7yvmsht3", { kind: "candidate", mode: "fair", band: null, candidates: ["ryf", "k3a"] }, T0);
    expect(JSON.parse(window.localStorage.getItem("bby.recreate.qt7yvmsht3") ?? "null")).toEqual({
      v: 1,
      kind: "candidate",
      mode: "fair",
      band: null,
      candidates: ["ryf", "k3a"],
      usedAt: "2026-11-30T00:00:00.000Z",
    });
    expect(takeRoomSettings("qt7yvmsht3", T0)).toEqual({
      kind: "candidate",
      mode: "fair",
      band: null,
      candidates: ["ryf", "k3a"],
    });
  });

  it("다시 만들기에 쓰면 쓴 날을 미루고, 있는지 볼 때는 미루지 않는다", () => {
    saveRoomSettings("qt7yvmsht3", { kind: "filled", mode: "fair", band: null }, T0);
    expect(hasRoomSettings("qt7yvmsht3", T0 + 200 * DAY)).toBe(true);
    expect(takeRoomSettings("qt7yvmsht3", T0 + 300 * DAY)).toEqual({ kind: "filled", mode: "fair", band: null });
    expect(hasRoomSettings("qt7yvmsht3", T0 + 600 * DAY)).toBe(true);
  });

  it("마지막으로 쓴 날부터 1년이 지나면 없는 것으로 보고 다음 방문 때 지운다", () => {
    saveRoomSettings("qt7yvmsht3", { kind: "room", mode: "fair", band: null }, T0);
    saveRoomSettings("abcdefghjk", { kind: "room", mode: "fair", band: null }, T0 + 100 * DAY);
    window.localStorage.setItem("bby.recreate.broken", "{");
    window.localStorage.setItem("bby.room.qt7yvmsht3", "{}");
    const later = T0 + 365 * DAY;
    expect(hasRoomSettings("qt7yvmsht3", later)).toBe(false);
    expect(takeRoomSettings("qt7yvmsht3", later)).toBeNull();
    pruneRoomSettings(later);
    expect(window.localStorage.getItem("bby.recreate.qt7yvmsht3")).toBeNull();
    expect(window.localStorage.getItem("bby.recreate.broken")).toBeNull();
    expect(window.localStorage.getItem("bby.recreate.abcdefghjk")).not.toBeNull();
    expect(window.localStorage.getItem("bby.room.qt7yvmsht3")).toBe("{}");
  });

  it("저장소가 막혀 있어도 던지지 않는다", () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
    try {
      expect(() => saveRoomSettings("qt7yvmsht3", { kind: "room", mode: "fair", band: null }, T0)).not.toThrow();
      expect(hasRoomSettings("qt7yvmsht3", T0)).toBe(false);
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});
