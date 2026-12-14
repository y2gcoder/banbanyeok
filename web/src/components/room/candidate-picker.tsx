"use client";

import { XIcon } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { LineBadges } from "@/components/common/line-badge";
import { StationField } from "@/components/common/station-field";
import { MAX_CANDIDATES, MIN_CANDIDATES } from "@/lib/room/candidates";
import type { RegionId, Station } from "@/lib/stations";
import type { StationScope } from "@/lib/stations/scope";
import { parenSafe } from "@/lib/text/paren-safe";
import type { TimeSlot } from "@/lib/when/time-slot";

type Props = {
  id: string;
  /** 방장이 고른 순서. */
  value: readonly Station[];
  onChange: (next: Station[]) => void;
  /** 방장 출발역의 권역. 후보는 그 권역의 만날 역만 고른다. */
  region: RegionId | null;
  /** 방의 요일·시간대 구분. 그 구분에 계산할 수 없는 역(시간표 준비 중)은 흐리게 보이고 고를 수 없다. */
  slot: TimeSlot | null;
  onSwitchRegion?: (region: RegionId) => void;
};

/**
 * 후보 비교 방의 후보 고르기(#286). 만날 역 축에서만 2~5곳을 고른다. 고른 역은 순서대로 칩으로 남고 칩마다 빼기 버튼이 있다.
 * 다 고르면 검색 칸을 숨긴다. 칸은 고를 때마다 새로 그려 비운다(`key`). 고르거나 뺀 뒤에는 초점을 다음 후보 칸(다 골랐으면 안내 줄)으로
 * 옮긴다. 새로 그린 칸이나 사라진 버튼에 초점이 있으면 문서 맨 앞으로 떨어지기 때문이다.
 */
export function CandidatePicker({ id, value, onChange, region, slot, onSwitchRegion }: Props) {
  const codes = value.map((station) => station.code);
  const key = codes.join(",");
  const scope = useMemo<StationScope>(
    () => ({ region, slot, meeting: true, taken: key ? key.split(",") : [] }),
    [region, slot, key],
  );
  const hintId = `${id}-hint`;
  const full = value.length >= MAX_CANDIDATES;
  const refocus = useRef(false);
  const fullNote = useRef<HTMLParagraphElement>(null);
  const change = (next: Station[]) => {
    refocus.current = true;
    onChange(next);
  };
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const target = full ? fullNote.current : document.getElementById(`${id}-search`);
    target?.focus();
  });
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-[15px] font-bold text-ink">비교할 후보 역</legend>
      <p id={hintId} className="text-[13px] leading-snug text-muted-foreground">
        만날 역 {MIN_CANDIDATES}~{MAX_CANDIDATES}곳을 골라요. 이 중에서 모두에게 가장 공평한 곳을 찾아요.
      </p>
      {value.length > 0 ? (
        <ol aria-label="고른 후보" className="flex flex-wrap gap-2">
          {value.map((station, index) => (
            <li
              key={station.code}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-ink bg-surface pr-1 pl-3"
            >
              <span className="tabular text-[13px] font-bold text-ink-soft">{index + 1}</span>
              <span className="text-[15px] font-bold text-ink">{station.name}</span>
              <LineBadges lines={station.lines} />
              <button
                type="button"
                aria-label={`${station.name} 후보 빼기`}
                onClick={() => change(value.filter((s) => s.code !== station.code))}
                className="inline-flex size-9 items-center justify-center rounded-full text-ink-soft hover:bg-accent"
              >
                <XIcon className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      {full ? (
        <p ref={fullNote} tabIndex={-1} role="status" className="text-[13px] text-ink-soft">
          후보는 {MAX_CANDIDATES}곳까지 고를 수 있어요.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-search`} className="text-[13px] font-semibold text-ink-soft">
            {parenSafe(
              `${value.length === 0 ? "첫 후보" : `${value.length + 1}번째 후보`}${value.length < MIN_CANDIDATES ? "" : " (선택)"}`,
            )}
          </label>
          <StationField
            key={key}
            id={`${id}-search`}
            value={null}
            describedBy={hintId}
            scope={scope}
            onChange={(station) => {
              if (station?.meeting && !codes.includes(station.code)) change([...value, station]);
            }}
            {...(onSwitchRegion ? { onSwitchRegion } : {})}
          />
        </div>
      )}
    </fieldset>
  );
}
