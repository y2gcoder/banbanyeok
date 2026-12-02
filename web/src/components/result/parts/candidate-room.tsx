import { CompassIcon } from "lucide-react";
import { useId } from "react";
import { LineBadges } from "@/components/common/line-badge";
import { personColor } from "@/components/common/person-color";
import { formatMinutes } from "@/lib/display/minutes";
import {
  type OutsideCandidateView,
  outsideSentence,
  type PartialCandidateView,
  unreachableSentence,
} from "@/lib/result/candidate-room";
import { parenSafe } from "@/lib/text/paren-safe";

/**
 * 후보 비교 방의 후보 밖 한 줄(#286 결정 5). 정보만 보이고 정하기 버튼은 두지 않는다(그 역으로 하려면 방을 다시 만든다).
 * 후보 1위 카드 아래, 1위가 없으면 목록 맨 위에 놓인다.
 */
export function OutsideCandidateLine({ view }: { view: OutsideCandidateView }) {
  return (
    <aside
      aria-label="후보 밖 비교"
      className="flex gap-2.5 rounded-xl border border-dashed border-rule-strong bg-surface px-3.5 py-3"
    >
      <CompassIcon className="mt-0.5 size-[18px] shrink-0 text-ink-soft" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-[15px] leading-snug break-keep text-ink">{parenSafe(outsideSentence(view))}</p>
        <p className="tabular text-[13px] text-muted-foreground">
          가장 오래 걸리는 사람 {formatMinutes(view.max)} · 방장이 고른 후보는 아니에요
        </p>
      </div>
    </aside>
  );
}

/** 누군가 갈 수 없는 후보(#286 결정 4). 순위 없이 방장이 고른 순서로, 사람별 시간과 갈 수 없는 사람을 적는다. 막차는 싣지 않는다. */
export function PartialCandidates({ items }: { items: readonly PartialCandidateView[] }) {
  const headingId = useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 rounded-2xl border border-rule bg-surface p-4">
      <h3 id={headingId} className="text-[16px] font-extrabold text-ink">
        일부만 갈 수 있는 후보
      </h3>
      <p className="text-[13px] leading-snug text-muted-foreground">모두가 갈 수 있는 역만 순위를 매겨요.</p>
      <ul className="flex flex-col">
        {items.map((item) => (
          <li key={item.stationCode} className="flex flex-col gap-1.5 border-t border-rule py-3 last:pb-0">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[16px] font-bold text-ink">{item.stationName}</span>
              <LineBadges lines={item.lines} />
            </p>
            <p className="text-[14px] font-semibold break-keep text-ink">{unreachableSentence(item)}</p>
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {item.people.map((person) => (
                <li key={person.index} className="flex items-center gap-1.5 text-[13px] text-ink-soft">
                  <span
                    aria-hidden="true"
                    className="h-3 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: personColor(person.index) }}
                  />
                  <span>{person.shortName}</span>
                  <span className="tabular font-bold text-ink">
                    {person.minutes === null ? "갈 수 없음" : formatMinutes(person.minutes)}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
