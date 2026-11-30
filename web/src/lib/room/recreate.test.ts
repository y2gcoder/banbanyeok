import { describe, expect, it } from "vitest";
import type { Room } from "@/lib/api/types";
import { parseRecreate, planFromRoom, planFromSettings, recreateHref } from "./recreate";

type Person = Room["participants"][number];

const person = (id: string, patch: Partial<Person> = {}): Person => ({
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

const host = person("민수", { originCode: "k3a", originName: "강남", isHost: true, isSelf: true });

const room = (participants: Person[], patch: Partial<Room> = {}): Room => ({
  roomId: "qt7yvmsht3",
  mode: "fair",
  favorTarget: null,
  locked: false,
  meetingDate: "2026-12-05",
  meetingTime: "19:30",
  meetingBand: "evening",
  expiresAt: "2999-01-01T00:00:00Z",
  dataVersion: "1",
  participants,
  favorDraw: null,
  ...patch,
});

const draw: NonNullable<Room["favorDraw"]> = {
  generation: 0,
  round: 1,
  maxRounds: 2,
  candidates: ["민수", "지영"],
  winner: "민수",
  drawnAt: "2026-11-30T10:00:00Z",
  excluded: [],
};

const filledRoom = (patch: Partial<Room> = {}) =>
  room(
    [host, person("지영", { enteredByHost: true }), person("하늘", { originCode: "k3a", enteredByHost: true })],
    patch,
  );

describe("주소: 방 ID만 싣는다", () => {
  it("역 코드·이름 없이 방 ID만 쓰고, 읽을 때 소문자로 맞춘다", () => {
    expect(recreateHref("QT7YVMSHT3")).toBe("/?recreate=qt7yvmsht3");
    expect(parseRecreate("?recreate=QT7YVMSHT3")).toBe("qt7yvmsht3");
  });

  it("방 ID 형식이 아니면 무시한다", () => {
    expect(parseRecreate("?recreate=ryf.k3a")).toBeNull();
    expect(parseRecreate("?o=ryf.k3a")).toBeNull();
  });
});

describe("'각자 입력' 방", () => {
  const joined = [host, person("지영")];

  it("추천 기준과 시간대, 방장 칸을 채우고 약속일·시각과 친구 칸은 채우지 않는다", () => {
    const plan = planFromRoom(room(joined, { mode: "fast" }), null, null);
    expect(plan).toMatchObject({
      kind: "room",
      host: { nickname: "민수", station: { code: "k3a" } },
      mode: "fast",
      band: "evening",
      expectedCount: null,
    });
    expect(JSON.stringify(plan)).not.toContain("지영");
    expect(JSON.stringify(plan)).not.toContain("2026-12-05");
    expect(JSON.stringify(plan)).not.toContain("19:30");
  });

  it("뽑기 방이면 당첨자가 방장이어도 다시 뽑기로 채운다", () => {
    const plan = planFromRoom(room(joined, { mode: "favor", favorTarget: "민수", favorDraw: draw }), null, null);
    expect(plan).toMatchObject({ mode: "favor", favorTarget: "draw" });
  });

  it("뽑기 전 뽑기 방도 다시 뽑기로 채운다", () => {
    const before = { ...draw, round: 0, winner: null, drawnAt: null };
    expect(planFromRoom(room(joined, { mode: "favor", favorDraw: before }), null, null)).toMatchObject({
      mode: "favor",
      favorTarget: "draw",
    });
  });

  it("배려 대상이 방장이면 방장으로 채운다", () => {
    expect(planFromRoom(room(joined, { mode: "favor", favorTarget: "민수" }), null, null)).toMatchObject({
      mode: "favor",
      favorTarget: "host",
    });
  });

  it("배려 대상이 친구였으면 공평하게로 되돌린다", () => {
    expect(planFromRoom(room(joined, { mode: "favor", favorTarget: "지영" }), null, null)).toMatchObject({
      mode: "fair",
    });
  });

  it("예상 인원은 이 기기의 방 기록에서, 없으면 남긴 설정에서, 둘 다 없으면 비워 둔다", () => {
    expect(planFromRoom(room(joined), null, 3)).toMatchObject({ expectedCount: 3 });
    const settings = { kind: "room", mode: "fair", band: null, expectedCount: 4 } as const;
    expect(planFromRoom(room(joined), settings, null)).toMatchObject({ expectedCount: 4 });
    expect(planFromRoom(room(joined), null, null)).toMatchObject({ expectedCount: null });
  });

  it("시간대를 고르지 않은 방은 시간대를 비워 둔다", () => {
    expect(planFromRoom(room(joined, { meetingBand: null, meetingTime: null }), null, null)).toMatchObject({
      band: null,
    });
  });
});

describe("'방장이 입력' 방", () => {
  it("방장 칸과 방장이 넣은 칸을 입력 순서대로 채운다", () => {
    const plan = planFromRoom(filledRoom(), null, null);
    expect(plan).toMatchObject({
      kind: "filled",
      hostIndex: 0,
      mode: "fair",
      band: "evening",
      rows: [
        { nickname: "민수", station: { code: "k3a" }, favored: false },
        { nickname: "지영", station: { code: "ryf" }, favored: false },
        { nickname: "하늘", station: { code: "k3a" }, favored: false },
      ],
    });
  });

  it("방장 자리가 가운데여도 그 자리를 지킨다", () => {
    const plan = planFromRoom(room([person("지영", { enteredByHost: true }), host]), null, null);
    expect(plan).toMatchObject({ kind: "filled", hostIndex: 1 });
  });

  it("이름 없이 넣은 칸은 이름을 비워 둔다(label을 이름 칸에 넣지 않는다)", () => {
    const plan = planFromRoom(room([host, person("p2", { nickname: null, enteredByHost: true })]), null, null);
    expect(plan).toMatchObject({ rows: [{ nickname: "민수" }, { nickname: "" }] });
  });

  it("친구가 직접 넣은 칸은 채우지 않는다", () => {
    const plan = planFromRoom(room([host, person("지영", { enteredByHost: true }), person("직접온사람")]), null, null);
    expect(plan.kind === "filled" && plan.rows.map((row) => row.nickname)).toEqual(["민수", "지영"]);
  });

  it("배려 대상이 방장이거나 방장이 넣은 칸이면 그 줄을 배려한다", () => {
    expect(planFromRoom(filledRoom({ mode: "favor", favorTarget: "하늘" }), null, null)).toMatchObject({
      mode: "favor",
      rows: [{ favored: false }, { favored: false }, { favored: true }],
    });
    expect(planFromRoom(filledRoom({ mode: "favor", favorTarget: "민수" }), null, null)).toMatchObject({
      mode: "favor",
      rows: [{ favored: true }, { favored: false }, { favored: false }],
    });
  });

  it("배려 대상이 채우지 않는 칸이거나 나간 사람이면 공평하게로 되돌린다", () => {
    const withJoiner = room([host, person("지영", { enteredByHost: true }), person("직접온사람")], {
      mode: "favor",
      favorTarget: "직접온사람",
    });
    expect(planFromRoom(withJoiner, null, null)).toMatchObject({ mode: "fair" });
    expect(planFromRoom(filledRoom({ mode: "favor", favorTarget: "나간사람" }), null, null)).toMatchObject({
      mode: "fair",
    });
  });

  it("뽑기 방은 지난 당첨자로 굳히지 않고 공평하게로 둔다", () => {
    const plan = planFromRoom(filledRoom({ mode: "favor", favorTarget: "지영", favorDraw: draw }), null, null);
    expect(plan).toMatchObject({ mode: "fair", rows: [{ favored: false }, { favored: false }, { favored: false }] });
  });

  it("방장이 친구 칸을 모두 내보냈어도 이 기기에 남긴 입력 방식을 따른다", () => {
    const settings = { kind: "filled", mode: "fast", band: "day" } as const;
    expect(planFromRoom(room([host]), settings, null)).toMatchObject({ kind: "filled", rows: [{ nickname: "민수" }] });
  });
});

describe("만료된 방: 이 기기에 남긴 설정만 채운다", () => {
  it("'각자 입력' 설정은 추천 기준·시간대·예상 인원만 채우고 방장 칸은 건드리지 않는다", () => {
    expect(planFromSettings({ kind: "room", mode: "fast", band: "night", expectedCount: 3 })).toEqual({
      kind: "room",
      host: null,
      mode: "fast",
      favorTarget: "host",
      band: "night",
      expectedCount: 3,
    });
  });

  it("'방장이 입력' 설정은 줄을 채우지 않는다", () => {
    expect(planFromSettings({ kind: "filled", mode: "fair", band: "morning" })).toEqual({
      kind: "filled",
      rows: [],
      hostIndex: 0,
      mode: "fair",
      band: "morning",
    });
  });

  it("배려 대상은 남기지 않았으므로 배려는 공평하게로 되돌린다", () => {
    expect(planFromSettings({ kind: "room", mode: "favor", band: null })).toMatchObject({ mode: "fair" });
    expect(planFromSettings({ kind: "filled", mode: "favor", band: null })).toMatchObject({ mode: "fair" });
  });
});

describe("후보 비교 방(#286)", () => {
  const candidates: NonNullable<Room["candidates"]> = [
    { stationCode: "ryf", stationName: "홍대입구", available: true },
    { stationCode: "k3a", stationName: "강남", available: false },
    { stationCode: "bvq", stationName: "성수", available: true },
  ];
  const friend = person("지영");

  it("방 응답의 후보 중 지금 쓸 수 있는 것과 방장 칸, 시간대를 채운다. 친구 칸은 채우지 않는다", () => {
    const plan = planFromRoom(room([host, friend], { candidates }), null, 3);
    expect(plan).toMatchObject({
      kind: "candidate",
      host: { nickname: "민수", station: { code: "k3a" } },
      band: "evening",
      expectedCount: 3,
    });
    expect(plan.kind === "candidate" && plan.candidates.map((s) => s.code)).toEqual(["ryf", "bvq"]);
  });

  it("남긴 설정이 다른 입력 방식이어도 방 응답에 후보가 있으면 후보 비교로 채운다", () => {
    const plan = planFromRoom(room([host], { candidates }), { kind: "room", mode: "fast", band: null }, null);
    expect(plan.kind).toBe("candidate");
  });

  it("방이 없어지면 기기 설정의 후보 역 코드로 채우고 만날 역이 아닌 코드와 겹친 코드는 뺀다", () => {
    expect(
      planFromSettings({
        kind: "candidate",
        mode: "fair",
        band: "night",
        expectedCount: 4,
        candidates: ["ryf", "ryf", "73b", "k3a"],
      }),
    ).toMatchObject({ kind: "candidate", host: null, band: "night", expectedCount: 4 });
    const plan = planFromSettings({ kind: "candidate", mode: "fair", band: null, candidates: ["ryf", "73b", "k3a"] });
    expect(plan.kind === "candidate" && plan.candidates.map((s) => s.code)).toEqual(["ryf", "k3a"]);
  });
});
