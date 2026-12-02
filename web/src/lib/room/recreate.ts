/**
 * 방 결과의 '이 모임 다시 만들기'(#272, docs/research/membership.md 4-1). 지난 방의 응답이나 이 기기에 남긴 설정으로 홈 입력을 채울
 * 계획을 만든다. 주소에는 방 ID만 싣는다. 역 코드·이름을 실으면 호스팅 요청 기록에 친구의 이름·출발역이 남는다.
 */
import type { Mode, Room } from "@/lib/api/types";
import { type Station, stationByCode } from "@/lib/stations";
import type { Band } from "@/lib/when/time-slot";
import { isRoomId, normalizeRoomId } from "./id";
import type { FavorTargetChoice } from "./input";

/**
 * 어느 입력으로 만든 방인가. `room`은 '각자 입력'(`POST /rooms`), `filled`는 방장이 칸을 채운 방(`/filled-rooms`, `/draw-rooms`),
 * `candidate`는 후보 비교 방(`/candidate-rooms`).
 */
type RecreateKind = "room" | "filled" | "candidate";

/**
 * 방을 만들 때 이 기기에 남기는 설정. 사람에 묶인 값(배려 대상, 이름, 출발역)은 두지 않는다. 후보 비교 방은 방장이 고른 후보 역 코드를
 * 남긴다(결정 9). 만날 역은 약속 장소라 사람에 묶인 값이 아니다.
 */
export type RoomSettings = {
  kind: RecreateKind;
  mode: Mode;
  band: Band | null;
  expectedCount?: number | undefined;
  candidates?: readonly string[] | undefined;
};

type FilledRow = { nickname: string; station: Station | null; favored: boolean };

export type RoomPlan = {
  kind: "room";
  /** null이면 계획에 방장 칸이 없다(방이 만료돼 기기 설정만 남은 때 등). 폼은 기억해 둔 '나'(`banbanyeok:me`)로, 없으면 빈 칸으로 채운다. */
  host: { nickname: string; station: Station | null } | null;
  mode: Mode;
  favorTarget: FavorTargetChoice;
  band: Band | null;
  expectedCount: number | null;
};

export type FilledPlan = {
  kind: "filled";
  /** 비어 있으면 계획에 줄이 없다(방이 만료돼 기기 설정만 남은 때). 폼은 기억해 둔 '나' 한 줄(없으면 빈 줄)에서 시작하고 방장은 첫 줄이다. */
  rows: FilledRow[];
  /** [rows]에서 방장 줄의 위치. [rows]가 비어 있으면 쓰지 않는다. */
  hostIndex: number;
  mode: Mode;
  band: Band | null;
};

export type CandidatePlan = {
  kind: "candidate";
  /** `RoomPlan.host`와 같다. */
  host: { nickname: string; station: Station | null } | null;
  /** 지금 이 웹 빌드에서 고를 수 있는 후보만(만날 역이 아니게 된 역은 뺀다). */
  candidates: Station[];
  band: Band | null;
  expectedCount: number | null;
};

/** 폼에는 한 번에 전부 적용하거나 적용하지 않는다(칸별로 섞지 않는다). 적용하면 칸을 계획으로 바꾸고, 계획에 없는 줄은 남기지 않는다. */
export type RecreatePlan = RoomPlan | FilledPlan | CandidatePlan;

const RECREATE_PARAM = "recreate";

export function recreateHref(roomId: string): `/?recreate=${string}` {
  return `/?${RECREATE_PARAM}=${normalizeRoomId(roomId)}`;
}

/** `recreateHref`가 만든 주소의 방 ID. 형식이 맞지 않으면 null. */
export function parseRecreate(search: string): string | null {
  const value = new URLSearchParams(search).get(RECREATE_PARAM);
  return value && isRoomId(value) ? normalizeRoomId(value) : null;
}

const supported = (code: string | null | undefined): Station | null => {
  const station = code ? stationByCode(code) : undefined;
  return station?.supported ? station : null;
};

/** 지금 고를 수 있는 만날 역만, 겹치지 않게(폐기된 코드는 정식 역으로). */
function meetingStations(codes: readonly string[]): Station[] {
  const seen = new Set<string>();
  return codes.flatMap((code) => {
    const station = stationByCode(code);
    if (!station?.meeting || seen.has(station.code)) return [];
    seen.add(station.code);
    return [station];
  });
}

/** 대상을 복원하지 못한 배려는 공평으로 되돌린다(`toShareState`의 규칙과 같다). */
const withoutFavor = (mode: Mode): Mode => (mode === "favor" ? "fair" : mode);

/** 지난 방이 만료돼 응답이 없을 때: 기기에 남긴 설정만 채운다. 배려 대상은 남기지 않았으므로 배려는 공평으로 되돌린다. */
export function planFromSettings(settings: RoomSettings): RecreatePlan {
  const mode = withoutFavor(settings.mode);
  if (settings.kind === "candidate")
    return {
      kind: "candidate",
      host: null,
      candidates: meetingStations(settings.candidates ?? []),
      band: settings.band,
      expectedCount: settings.expectedCount ?? null,
    };
  if (settings.kind === "filled") return { kind: "filled", rows: [], hostIndex: 0, mode, band: settings.band };
  return {
    kind: "room",
    host: null,
    mode,
    favorTarget: "host",
    band: settings.band,
    expectedCount: settings.expectedCount ?? null,
  };
}

/**
 * 지난 방의 응답으로 만든 계획. 약속일·시각은 지난 약속이라 채우지 않고 시간대만 채운다.
 * [expectedCount]는 이 기기의 방 기록(`bby.room.*`)에 남은 예상 인원이다. 방 응답에는 없다.
 */
export function planFromRoom(room: Room, settings: RoomSettings | null, expectedCount: number | null): RecreatePlan {
  const kind = room.candidates
    ? "candidate"
    : (settings?.kind ?? (room.participants.some((p) => p.enteredByHost === true) ? "filled" : "room"));
  const band = room.meetingBand ?? null;
  const host = room.participants.find((p) => p.isHost === true);

  if (kind === "candidate") {
    return {
      kind,
      host: host ? { nickname: host.nickname ?? "", station: supported(host.originCode) } : null,
      // 방 응답의 후보 중 지금 쓸 수 있는 것. 방 응답에 없으면(옛 서버) 기기 설정의 후보.
      candidates: meetingStations(
        room.candidates
          ? room.candidates.filter((c) => c.available).map((c) => c.stationCode)
          : (settings?.candidates ?? []),
      ),
      band,
      expectedCount: expectedCount ?? settings?.expectedCount ?? null,
    };
  }
  const favored = room.mode === "favor" && !room.favorDraw ? room.favorTarget : null;

  if (kind === "room") {
    const favorTarget: FavorTargetChoice | null =
      room.mode !== "favor" ? "host" : room.favorDraw ? "draw" : host && favored === host.participantId ? "host" : null;
    return {
      kind,
      host: host ? { nickname: host.nickname ?? "", station: supported(host.originCode) } : null,
      mode: favorTarget === null ? "fair" : room.mode,
      favorTarget: favorTarget ?? "host",
      band,
      expectedCount: expectedCount ?? settings?.expectedCount ?? null,
    };
  }

  // 방장과 방장이 넣은 칸만 되살린다. 친구가 직접 넣은 칸은 친구가 새 방 링크에서 다시 넣는다.
  const kept = room.participants.filter((p) => p.isHost === true || p.enteredByHost === true);
  const people = host ? kept : [null, ...kept];
  const rows = people.map((p) =>
    p
      ? { nickname: p.nickname ?? "", station: supported(p.originCode), favored: p.participantId === favored }
      : { nickname: "", station: null, favored: false },
  );
  // 뽑기는 다음에도 다시 뽑는 것이 원래 뜻이다. 방장이 입력하는 홈에는 뽑기가 없으므로 지난 당첨자로 굳히지 않고 공평으로 둔다.
  const keepsFavor = rows.some((row) => row.favored);
  return {
    kind,
    rows,
    hostIndex: host ? people.indexOf(host) : 0,
    mode: keepsFavor ? "favor" : withoutFavor(room.mode),
    band,
  };
}
