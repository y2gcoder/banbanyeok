/**
 * 방을 만들 때 이 기기에 남기는 설정(처리방침 11항, `bby.recreate.<방 ID>`). 방이 만료돼 조회가 404여도 '이 모임 다시 만들기'가 새 방
 * 입력을 채우게 한다. 입력 방식, 추천 기준, 시간대, '각자 입력'·'후보 비교'면 예상 인원, '후보 비교'면 방장이 고른 후보 역 코드만 둔다. 마지막으로 쓴 날부터 1년이 지나면 다음 방문 때 지운다.
 * 저장소가 막혀 있으면 조용히 무시한다(다시 만들기가 방 응답으로만 채울 뿐이다).
 */

import { BANDS, type Band } from "@/lib/when/time-slot";
import { z } from "../zod";
import { normalizeRoomId } from "./id";
import type { RoomSettings } from "./recreate";

const RECREATE_KEY_PREFIX = "bby.recreate.";

const KEEP_MS = 365 * 86_400_000;

const recordSchema = z.object({
  v: z.literal(1),
  kind: z.enum(["room", "filled", "candidate"]),
  mode: z.enum(["fair", "fast", "favor"]),
  band: z.enum(BANDS.map((b) => b.id) as [Band, ...Band[]]).nullable(),
  expectedCount: z.number().int().min(2).max(4).optional(),
  candidates: z
    .array(z.string().regex(/^[0-9a-z]{3}$/))
    .min(1)
    .max(5)
    .readonly()
    .optional(),
  usedAt: z.iso.datetime({ offset: true }),
});

type SettingsRecord = z.infer<typeof recordSchema>;

const keyOf = (roomId: string) => `${RECREATE_KEY_PREFIX}${normalizeRoomId(roomId)}`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function parse(raw: string | null): SettingsRecord | null {
  if (!raw) return null;
  try {
    const parsed = recordSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const isStale = (record: SettingsRecord, now: number) => Date.parse(record.usedAt) + KEEP_MS <= now;

export function saveRoomSettings(roomId: string, settings: RoomSettings, now: number = Date.now()): void {
  const record: SettingsRecord = { v: 1, ...settings, usedAt: new Date(now).toISOString() };
  try {
    storage()?.setItem(keyOf(roomId), JSON.stringify(record));
  } catch {
    // 남기지 못해도 방은 만들어졌다.
  }
}

function read(roomId: string, now: number): SettingsRecord | null {
  try {
    const record = parse(storage()?.getItem(keyOf(roomId)) ?? null);
    return record && !isStale(record, now) ? record : null;
  } catch {
    return null;
  }
}

/** 이 기기가 그 방을 만들었다는 표시로 쓴다(방이 사라져 방장 기록이 지워진 뒤에도 남는다). 마지막으로 쓴 날은 바꾸지 않는다. */
export function hasRoomSettings(roomId: string, now: number = Date.now()): boolean {
  return peekRoomSettings(roomId, now) !== null;
}

/** 남긴 설정. 마지막으로 쓴 날은 바꾸지 않는다(렌더 중에 읽을 때). */
export function peekRoomSettings(roomId: string, now: number = Date.now()): RoomSettings | null {
  const record = read(roomId, now);
  if (!record) return null;
  const { v: _version, usedAt: _usedAt, ...settings } = record;
  return settings;
}

/** 다시 만들기에 쓴다. 쓴 날을 지금으로 미룬다. */
export function takeRoomSettings(roomId: string, now: number = Date.now()): RoomSettings | null {
  const settings = peekRoomSettings(roomId, now);
  if (settings) saveRoomSettings(roomId, settings, now);
  return settings;
}

/** 마지막으로 쓴 날부터 1년이 지났거나 깨진 설정을 지운다. */
export function pruneRoomSettings(now: number = Date.now()): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(RECREATE_KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const record = parse(store.getItem(key));
      if (!record || isStale(record, now)) store.removeItem(key);
    }
  } catch {
    // 정리는 최선 노력이다.
  }
}
