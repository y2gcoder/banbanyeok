import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { minutesFromSeconds } from "@/lib/display/minutes";
import {
  outsideSentence,
  toOutsideCandidateView,
  toPartialCandidateViews,
  unreachableSentence,
} from "./candidate-room";

type Vector = {
  id: string;
  selectedSeconds: number[] | null;
  outsideSeconds: number[] | null;
  shown: boolean;
};
const golden = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../../../contracts/golden/display-minutes.json"), "utf8"),
) as { outsideCandidate: { minExtraMinutes: number; vectors: Vector[] } };

const times = (seconds: readonly number[]) =>
  seconds.map((s, i) => ({ participantId: `p${i}`, seconds: s, transfers: 0 }));

describe("후보 밖 한 줄 — contracts/golden/display-minutes.json의 outsideCandidate", () => {
  it.each(golden.outsideCandidate.vectors)("$id", ({ selectedSeconds, outsideSeconds, shown }) => {
    const result = outsideSeconds
      ? { outsideCandidate: { stationCode: "ep4", stationName: "합정", times: times(outsideSeconds) } }
      : {};
    const top = selectedSeconds ? selectedSeconds.map(minutesFromSeconds) : null;
    expect(toOutsideCandidateView(result, top, 2) !== null).toBe(shown);
  });
});

describe("후보 비교 방의 문장", () => {
  it("후보 1위가 있으면 몇 분 짧은지, 없으면 모두 만날 수 있다고 말한다", () => {
    expect(outsideSentence({ stationName: "합정", shorter: 7 })).toBe(
      "후보 밖이라면 합정역이 가장 오래 걸리는 사람 기준 7분 짧아요.",
    );
    expect(outsideSentence({ stationName: "서울역", shorter: null })).toBe(
      "후보 밖이라면 서울역에서 모두 만날 수 있어요.",
    );
  });

  it("갈 수 없는 사람을 문장 이름(label)으로 적고, 모두 못 가면 그렇게 말한다", () => {
    const people = [
      { index: 0, name: "민수", shortName: "민수" },
      { index: 1, name: "홍대입구에서 오는 분", shortName: "홍대입구" },
    ];
    const [some, none] = toPartialCandidateViews(
      {
        partialCandidates: [
          { stationCode: "dxy", stationName: "잠실", times: [times([1200])[0] ?? null, null] },
          { stationCode: "bvq", stationName: "성수", times: [null, null] },
        ],
      },
      people,
    );
    if (!some || !none) throw new Error("묶음 없음");
    expect(some.people.map((p) => p.minutes)).toEqual([20, null]);
    expect(unreachableSentence(some)).toBe("홍대입구에서 오는 분은 갈 수 없어요");
    expect(unreachableSentence(none)).toBe("모두 갈 수 없어요");
  });
});
