/**
 * 후보 비교 방(#286) 결과의 화면 값. 서버는 모두가 갈 수 있는 후보를 순위순으로(`candidates`), 누군가 갈 수 없는 후보를 방장이 고른
 * 순서로(`partialCandidates`), 전체 공평 1위가 후보 밖이고 훨씬 짧을 때 그 역을(`outsideCandidate`) 준다. 웹은 순위를 다시 매기지 않고,
 * 후보 밖 한 줄만 지도 한가운데 비교처럼 화면 분으로 한 번 더 거른다(서버와 같은 5분 문턱).
 */
import type { RecommendResult } from "@/lib/api/types";
import { stationLabel, withJosa } from "@/lib/display/korean";
import { formatMinutes, minutesFromSeconds } from "@/lib/display/minutes";
import { stationByCode } from "@/lib/stations";
import { MIDDLE_MIN_EXTRA } from "./map-middle";

type Person = { index: number; name: string; shortName: string };

export type PartialCandidateView = {
  stationCode: string;
  stationName: string;
  lines: string[];
  /** 입력 순서. 갈 수 없는 사람은 `minutes`가 null이다. */
  people: (Person & { minutes: number | null })[];
};

export type OutsideCandidateView = {
  stationCode: string;
  stationName: string;
  /** 사람별 표시 분(입력 순서). */
  minutes: number[];
  /** 가장 오래 걸리는 사람의 분. */
  max: number;
  /** 후보 1위보다 가장 오래 걸리는 사람 기준으로 짧은 분. 후보 중 모두가 갈 수 있는 역이 없으면 null. */
  shorter: number | null;
};

/** 후보 비교 방의 결과인가. 서버는 후보 비교 방에만 `partialCandidates`(없으면 빈 배열)를 보낸다. */
export const isCandidateResult = (result: Pick<RecommendResult, "partialCandidates">): boolean =>
  result.partialCandidates !== undefined;

export function toPartialCandidateViews(
  result: Pick<RecommendResult, "partialCandidates">,
  people: readonly Person[],
): PartialCandidateView[] {
  return (result.partialCandidates ?? []).map((c) => ({
    stationCode: c.stationCode,
    stationName: c.stationName,
    lines: stationByCode(c.stationCode)?.lines ?? [],
    people: people.map((person, i) => {
      const time = c.times[i];
      return { ...person, minutes: time ? minutesFromSeconds(time.seconds) : null };
    }),
  }));
}

/**
 * 후보 밖 한 줄의 값. 보이지 않는 경우: 서버가 주지 않았다 · 사람 수가 맞지 않는다 · 후보 1위가 있는데 화면 분으로 5분 넘게 짧지 않다.
 * `topMinutes`는 후보 1위의 사람별 표시 분, 1위가 없으면 null이다.
 */
export function toOutsideCandidateView(
  result: Pick<RecommendResult, "outsideCandidate">,
  topMinutes: readonly number[] | null,
  peopleCount: number,
): OutsideCandidateView | null {
  const outside = result.outsideCandidate;
  if (!outside || outside.times.length !== peopleCount) return null;
  const minutes = outside.times.map((t) => minutesFromSeconds(t.seconds));
  const max = Math.max(...minutes);
  if (topMinutes === null)
    return { stationCode: outside.stationCode, stationName: outside.stationName, minutes, max, shorter: null };
  const shorter = Math.max(...topMinutes) - max;
  if (shorter < MIDDLE_MIN_EXTRA) return null;
  return { stationCode: outside.stationCode, stationName: outside.stationName, minutes, max, shorter };
}

/** "후보 밖이라면 합정역이 가장 오래 걸리는 사람 기준 7분 짧아요." / "후보 밖이라면 합정역에서 모두 만날 수 있어요." */
export function outsideSentence(view: Pick<OutsideCandidateView, "stationName" | "shorter">): string {
  const station = stationLabel(view.stationName);
  return view.shorter === null
    ? `후보 밖이라면 ${station}에서 모두 만날 수 있어요.`
    : `후보 밖이라면 ${withJosa(station, "이/가")} 가장 오래 걸리는 사람 기준 ${formatMinutes(view.shorter)} 짧아요.`;
}

/** "지영은 갈 수 없어요" / "모두 갈 수 없어요". 문장이라 긴 이름(label)을 쓴다. */
export function unreachableSentence(view: PartialCandidateView): string {
  const missing = view.people.filter((p) => p.minutes === null);
  if (missing.length === view.people.length) return "모두 갈 수 없어요";
  return `${withJosa(missing.map((p) => p.name).join(", "), "은/는")} 갈 수 없어요`;
}
