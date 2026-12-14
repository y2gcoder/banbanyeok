import type { RoomCandidate } from "@/lib/room/candidates";
import { cn } from "@/lib/utils";

/**
 * 방 머리의 후보 칩(#286): "강남 · 홍대입구 · 성수 중에서". 방장이 고른 순서다. 지금 데이터에서 계산할 수 없게 된 후보는 흐리게 두고
 * 이유를 붙인다(순위와 일부만 갈 수 있는 묶음에서 빠진다).
 */
export function CandidateChips({ candidates }: { candidates: readonly RoomCandidate[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <ul aria-label="비교하는 후보" className="flex flex-wrap items-center gap-1.5">
          {candidates.map((candidate) => (
            <li
              key={candidate.stationCode}
              className={cn(
                "inline-flex min-h-8 items-center rounded-full border px-3 text-[14px] font-bold",
                candidate.available
                  ? "border-ink bg-surface text-ink"
                  : "border-dashed border-rule-strong bg-platform text-muted-foreground",
              )}
            >
              {candidate.stationName}
              {candidate.available ? null : (
                // eslint-disable-next-line banbanyeok/paren-safe -- sr-only: 화면에 그리지 않아 줄바꿈이 없다.
                <span className="sr-only"> (지금 계산할 수 없어요)</span>
              )}
            </li>
          ))}
        </ul>
        <span className="text-[14px] font-semibold text-ink-soft">중에서</span>
      </div>
      {candidates.some((c) => !c.available) ? (
        <p className="text-[13px] text-muted-foreground">
          흐린 후보는 지금 계산할 수 없어요:{" "}
          {candidates
            .filter((c) => !c.available)
            .map((c) => c.stationName)
            .join(", ")}
        </p>
      ) : null}
    </div>
  );
}
