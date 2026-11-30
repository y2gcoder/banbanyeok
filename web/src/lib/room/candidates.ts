/**
 * 후보 비교 방(#286, ADR-0014). 방장이 만날 역 2~5곳을 정해 두고 그중 어디가 공평한지 견준다. 방 응답에 `candidates` 키가 있으면
 * 후보 비교 방이다(다른 방과 옛 서버는 키를 보내지 않는다). 기준은 늘 공평하게이고 후보는 만든 뒤 바꿀 수 없다.
 */
import type { Room, RoomPreview } from "@/lib/api/types";
import { stationLabel } from "@/lib/display/korean";

export const MIN_CANDIDATES = 2;
export const MAX_CANDIDATES = 5;

export type RoomCandidate = NonNullable<Room["candidates"]>[number];

/** 후보 비교 방이면 방장이 고른 순서의 후보, 아니면 null. */
export function roomCandidates(room: Pick<Room, "candidates">): readonly RoomCandidate[] | null {
  return room.candidates && room.candidates.length > 0 ? room.candidates : null;
}

/** 미리보기의 후보(역 코드·이름). 후보 비교 방이 아니면 null. */
export function previewCandidates(
  preview: RoomPreview,
): readonly { stationCode: string; stationName: string }[] | null {
  const candidates = preview.room.candidates;
  return candidates && candidates.length > 0 ? candidates : null;
}

const KOREAN_COUNTS = ["", "한", "두", "세", "네", "다섯"] as const;

/** "후보 3곳". */
export function candidateCountText(count: number): string {
  return `후보 ${count}곳`;
}

/** "두"·"세"·"네"·"다섯"(안내 문장의 "세 곳 다 비슷해요"). 범위 밖이면 숫자. */
export function koreanCount(count: number): string {
  return KOREAN_COUNTS[count] ?? String(count);
}

/** "강남·홍대입구·성수"(문장 안), 역 접미사 없이. */
export function candidateNames(candidates: readonly { stationName: string }[]): string {
  return candidates.map((c) => c.stationName).join("·");
}

/** "강남역·홍대입구역·성수역 중 어디가 공평할까요?" */
export function candidateQuestion(candidates: readonly { stationName: string }[]): string {
  return `${candidates.map((c) => stationLabel(c.stationName)).join("·")} 중 어디가 공평할까요?`;
}
