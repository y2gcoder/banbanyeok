"use client";

import { DicesIcon } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Mode } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const MODES: readonly Mode[] = ["fair", "fast", "favor"];

/**
 * 탭 이름은 고정이다. 배려 탭은 누구를 골라도 "누구 쪽으로"이고, 바로 아래 줄 "오늘은 [이름] 쪽으로"가 답한다
 * (이름을 넣으면 폰 3등분 폭에서 잘려 보이지 않았다, V1).
 */
const MODE_LABELS: Record<Mode, string> = { fair: "공평하게", fast: "빨리 만나기", favor: "누구 쪽으로" };

type Props = {
  mode: Mode;
  favorIndex: number | null;
  people: readonly { index: number; name: string }[];
  onChange: (mode: Mode, favorIndex: number | null) => void;
  /** 배려 탭을 처음 누를 때 고를 사람(가장 오래 걸리는 사람). */
  defaultFavorIndex: number;
  label: string;
  panelId: string;
  /** 있으면 배려 대상 줄 끝에 "사다리로 뽑기"를 둔다(혼자 입력한 결과, #227). 사람을 고르는 자리라 역이 아니라 사람을 뽑는다는 뜻이 된다. */
  onDraw?: () => void;
};

/**
 * 모드 탭(공평하게 / 빨리 만나기 / 누구 쪽으로)과, 배려 모드일 때 누구 쪽인지 고르는 줄. 사람 이름은 짧은 이름이다.
 * 고를 수 있는 사람이 없으면 배려 탭을 두지 않는다.
 */
export function ModeTabs({ mode, favorIndex, people, onChange, defaultFavorIndex, label, panelId, onDraw }: Props) {
  const modes = people.length > 0 ? MODES : MODES.filter((value) => value !== "favor");
  return (
    <div className="flex flex-col gap-3">
      <Tabs
        value={mode}
        onValueChange={(value: Mode) => onChange(value, value === "favor" ? (favorIndex ?? defaultFavorIndex) : null)}
      >
        <TabsList
          aria-label={label}
          className={cn("grid h-13 w-full rounded-xl bg-muted p-1", modes.length === 3 ? "grid-cols-3" : "grid-cols-2")}
        >
          {modes.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              data-early-result-click={`mode-${value}`}
              aria-controls={panelId}
              className="h-full truncate rounded-lg text-[15px] font-bold text-ink-soft data-active:bg-surface data-active:text-ink data-active:shadow-sm"
            >
              {MODE_LABELS[value]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {mode === "favor" ? (
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">누구 쪽으로 기울일까요?</legend>
          <span aria-hidden="true" className="text-sm text-muted-foreground">
            오늘은
          </span>
          {people.map((person) => (
            <button
              key={person.index}
              type="button"
              aria-pressed={favorIndex === person.index}
              data-early-result-click={`favor-${person.index}`}
              onClick={() => onChange("favor", person.index)}
              className={cn(
                // 긴 이름은 줄여 "쪽으로"가 다음 줄로 밀리지 않게 한다(폰 첫 화면, #168). 읽는 이름은 그대로다.
                "h-11 max-w-40 truncate rounded-full border px-3.5 text-[15px] font-semibold",
                favorIndex === person.index
                  ? "border-ink bg-ink text-primary-foreground"
                  : "border-rule-strong bg-surface text-ink",
              )}
            >
              {person.name}
            </button>
          ))}
          <span aria-hidden="true" className="text-sm text-muted-foreground">
            쪽으로
          </span>
          {onDraw ? (
            <button
              type="button"
              data-early-result-click="favor-draw"
              onClick={onDraw}
              className="inline-flex h-11 items-center gap-1.5 rounded-full border border-dashed border-rule-strong bg-surface px-3.5 text-[15px] font-semibold text-ink"
            >
              <DicesIcon className="size-4" aria-hidden="true" />
              사다리로 뽑기
            </button>
          ) : null}
        </fieldset>
      ) : null}
    </div>
  );
}
