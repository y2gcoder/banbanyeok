"use client";

import { ClockIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChipText, ChoiceChips, chipClass } from "@/components/when/when-picker";
import { changedBeforeHydration, lastChangedBeforeHydration } from "@/lib/hydration/initial-input";
import { parenSafe } from "@/lib/text/paren-safe";
import { cn } from "@/lib/utils";
import {
  dayAfter,
  earlyMorningNote,
  formatMeetingDate,
  formatMeetingDay,
  MAX_MEETING_DAYS,
  todayInSeoul,
  upcomingSaturday,
  weekdayOf,
} from "@/lib/when/dates";
import {
  BANDS,
  type Band,
  bandOfTime,
  holidayName,
  meetingHolidayName,
  slotForMeeting,
  slotLabel,
} from "@/lib/when/time-slot";

/** 날짜 칩: 오늘 · 내일 · 이번 토요일 · 날짜 선택(달력). 같은 날짜라도 누른 칩이 골라져 보이게 어느 칩인지 함께 둔다. */
export type DayChoice = "today" | "tomorrow" | "saturday" | "pick";

/**
 * "언제 만나요?" 입력값. 시각은 선택이고(빈 문자열 = 없음), 시간대만 고를 수 있다. 시각이 있으면 시간대는 그 시각의 시간대다.
 * 화면에 없는 시각을 만들지 않는다: 시간대만 고르면 `band`만 있고 `time`은 비어 있다.
 */
export type MeetingWhen = {
  day: { choice: DayChoice; date: string } | null;
  band: Band | null;
  time: string;
};

export const NO_MEETING_WHEN: MeetingWhen = { day: null, band: null, time: "" };

const PRESETS: readonly { id: Exclude<DayChoice, "pick">; label: string }[] = [
  { id: "today", label: "오늘" },
  { id: "tomorrow", label: "내일" },
  { id: "saturday", label: "이번 토요일" },
];

function presetDate(choice: Exclude<DayChoice, "pick">, today: string): string {
  if (choice === "today") return today;
  if (choice === "tomorrow") return dayAfter(today, 1);
  return upcomingSaturday(today);
}

/**
 * 날이 바뀌었을 때(자정 넘김) 프리셋 칩으로 고른 날짜를 지킨다: "오늘"로 고른 11월 16일은 다음 날에도 11월 16일이다. 칩의 뜻이 바뀌었으면
 * "날짜 선택"으로 고른 날짜로 옮겨 그 날짜를 그대로 보인다(조용히 다른 날로 바꾸지 않는다). 지난 날짜면 제출할 때 검증이 알린다.
 */
export function keepDayAcrossMidnight(value: MeetingWhen, today: string): MeetingWhen {
  const day = value.day;
  if (!day || day.choice === "pick" || presetDate(day.choice, today) === day.date) return value;
  return { ...value, day: { choice: "pick", date: day.date } };
}

const clearDay = (current: MeetingWhen): MeetingWhen => ({ ...current, day: null });

/** 칩 아래 작은 줄: "11월 21일 (토)", 공휴일이면 " · 공휴일". */
function dayHint(date: string): string {
  return `${formatMeetingDay(date)}${holidayName(date) ? " · 공휴일" : ""}`;
}

/**
 * 방 만들기의 "언제 만나요? (선택)". 폰에서는 날짜 칩 → 시간대 칩 → 정확한 시각(접힘) 순서로 위아래로 쌓고, 칸이 넓으면(@sm,
 * 24rem 이상) 날짜 묶음과 시간대 묶음을 좌우에 둔다. 칩은 높이 44px 이상의 라디오이고, 고른 칩을 다시 누르면 지워진다(= 정하지 않음).
 * "날짜 선택…"은 칩 모양 아래 투명한 진짜 date 입력 하나라 iOS에서 누르면 날짜 휠이 뜬다. 날짜는 서울 기준이다.
 */
export function MeetingWhenFields({
  id,
  today,
  value,
  onChange,
  asking = false,
}: {
  id: string;
  /** 서울 기준 오늘(`YYYY-MM-DD`). 수화 전에는 빈 문자열이라 칩의 날짜 줄을 그리지 않는다. */
  today: string;
  value: MeetingWhen;
  /**
   * 최신 값에서 다음 값을 만드는 함수를 넘긴다. 부모는 `setValue((current) => update(current))`로 적용한다. 이 렌더의 `value`를 펼쳐
   * 넘기면 다시 그리기 전에 두 변경이 잇달아 올 때 뒤의 것이 앞의 것을 옛 값으로 덮는다(#177).
   */
  onChange: (update: (current: MeetingWhen) => MeetingWhen) => unknown;
  /**
   * 부모가 이 변경을 바로 적용하지 않고 묻는 중이다(후보 비교, `onChange`가 "deferred"를 돌려줌. 그 밖의 반환값은 바로 적용한 것으로 본다). 묻기가 끝났을 때 시각이 비었으면(바꾸기)
   * '시각 빼기'로 연 닫기를 마치고, 남아 있으면(취소) 칸을 그대로 둔다.
   */
  asking?: boolean;
}) {
  // 칸이 열렸는지는 값이 아니라 이 상태로 정한다(열린 칸에서 시각을 지우며 고치는 동안 닫히지 않게). '빼기'를 부모가 묻는 동안에는
  // 열어 두고, 묻기가 끝난 뒤 시각이 비었을 때만 닫는다.
  const [timeOpen, setTimeOpen] = useState(value.time !== "");
  const closeWhenCleared = useRef(false);
  const timeCleared = value.time === "";
  useEffect(() => {
    if (asking || !closeWhenCleared.current) return;
    closeWhenCleared.current = false;
    if (timeCleared) setTimeOpen(false);
  }, [asking, timeCleared]);
  const timeRef = useRef<HTMLInputElement>(null);
  const focusTime = useRef(false);
  useEffect(() => {
    if (timeOpen && focusTime.current) timeRef.current?.focus();
    focusTime.current = false;
  }, [timeOpen]);

  const date = value.day?.date ?? null;
  const time = value.time === "" ? null : value.time;
  const band = time ? bandOfTime(time) : value.band;
  const slot = slotForMeeting(date, time, band);
  const holiday = meetingHolidayName(date, time);
  const picked = value.day?.choice === "pick" ? value.day.date : null;

  // 누르는 순간의 서울 날짜로 정한다(화면을 연 뒤 자정을 넘겼어도 "오늘"은 오늘이다).
  const selectPreset = (choice: Exclude<DayChoice, "pick">) => {
    // 날짜는 누른 순간에 정한다. updater 안에서 읽으면 서울 자정 무렵에 다시 그릴 때의 날짜가 들어간다.
    const date = presetDate(choice, todayInSeoul());
    onChange((current) => ({ ...current, day: { choice, date } }));
  };
  const timeNote = earlyMorningNote(date, time);
  const selectBand = (next: Band) =>
    // 시각과 다른 시간대를 고르면 시각을 지운다(둘이 어긋난 채로 보내지 않는다).
    onChange((current) => ({
      ...current,
      band: next,
      time: current.time !== "" && bandOfTime(current.time) !== next ? "" : current.time,
    }));
  // 수화 전에 고른 날짜 칩·달력 날짜·시간대는 칸에 남지만 상태는 비어 있어 다음 그리기가 선택을 지운다. 첫 수화에서 상태로 옮긴다.
  // 정확한 시각 칸은 수화 전에는 닫혀 있어 넣을 수 없다.
  const initialRead = useRef(false);
  const readInitialChoice = (root: HTMLFieldSetElement | null) => {
    if (!root || initialRead.current) return;
    initialRead.current = true;
    const inputs = [...root.querySelectorAll("input")];
    // 날짜 칩과 달력은 같은 약속일을 정한다. 둘 다 건드렸으면 마지막에 고른 쪽이 이긴다(DOM 순서가 아니라).
    const day = lastChangedBeforeHydration(
      inputs.filter((input) => (input.type === "date" && input.value) || (input.name === `${id}-day` && input.checked)),
    );
    if (day?.type === "date") {
      const picked = day.value;
      onChange((current) => ({ ...current, day: { choice: "pick", date: picked } }));
    } else {
      const preset = PRESETS.find((p) => p.id === day?.value);
      if (preset) selectPreset(preset.id);
    }
    const band = inputs.find((input) => input.name === `${id}-band` && input.checked && changedBeforeHydration(input));
    const nextBand = BANDS.find((b) => b.id === band?.value);
    if (nextBand) selectBand(nextBand.id);
  };

  return (
    <fieldset ref={readInitialChoice} className="@container flex flex-col gap-3" aria-describedby={`${id}-basis`}>
      <legend className="mb-1 text-[15px] font-bold text-ink">{parenSafe("언제 만나요? (선택)")}</legend>
      <div className="flex flex-col gap-3 @sm:flex-row @sm:gap-4">
        <fieldset className="flex min-w-0 flex-col gap-1.5 @sm:flex-1">
          <legend className="mb-1.5 text-[13px] font-semibold text-ink-soft">날짜</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {PRESETS.map((preset) => {
              const checked = value.day?.choice === preset.id;
              return (
                <label key={preset.id} className={chipClass(checked)}>
                  <input
                    type="radio"
                    name={`${id}-day`}
                    value={preset.id}
                    checked={checked}
                    onChange={() => selectPreset(preset.id)}
                    onClick={checked ? () => onChange(clearDay) : undefined}
                    onKeyDown={
                      checked
                        ? (e) => {
                            if (e.key !== " ") return;
                            e.preventDefault();
                            onChange(clearDay);
                          }
                        : undefined
                    }
                    className="absolute inset-0 m-0 size-full cursor-pointer appearance-none rounded-xl"
                  />
                  <ChipText
                    label={preset.label}
                    hint={today ? dayHint(presetDate(preset.id, today)) : undefined}
                    checked={checked}
                  />
                </label>
              );
            })}
            <label
              className={cn(
                chipClass(picked !== null),
                "px-3",
                "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ink",
              )}
            >
              <input
                type="date"
                aria-label="날짜 선택"
                value={picked ?? ""}
                min={today || undefined}
                max={today ? dayAfter(today, MAX_MEETING_DAYS) : undefined}
                onChange={(e) => {
                  const date = e.target.value;
                  onChange((current) => ({ ...current, day: date ? { choice: "pick", date } : null }));
                }}
                onClick={(e) => openPicker(e.currentTarget)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openPicker(e.currentTarget);
                  }
                }}
                // 1px 테두리까지 덮어 실제 date 입력과 라벨의 터치 영역을 맞춘다. 16px 글자는 iOS의 입력 확대를 막는다.
                className="absolute -inset-px m-0 size-[calc(100%+2px)] min-w-0 cursor-pointer appearance-none rounded-xl text-[16px] opacity-0"
              />
              <ChipText
                // 좁은 칸(폼 2열)에서도 한 줄이 되게 날짜는 글자로, 요일(·공휴일)은 아래 작은 줄로 둔다.
                label={picked ? formatMeetingDate(picked) : "날짜 선택…"}
                hint={picked ? `${weekdayOf(picked)}요일${holidayName(picked) ? " · 공휴일" : ""}` : undefined}
                checked={picked !== null}
              />
            </label>
          </div>
          {picked ? (
            // 달력으로 고른 날짜는 칩을 다시 누르면 달력이 다시 열리므로, 지우는 길을 따로 둔다.
            <button
              type="button"
              aria-label={`날짜 지우기: ${formatMeetingDay(picked)}`}
              onClick={() => onChange(clearDay)}
              className="inline-flex min-h-11 items-center gap-1 self-end rounded-md px-1 text-[13px] font-semibold text-ink-soft hover:text-ink"
            >
              <XIcon className="size-3.5" aria-hidden="true" />
              날짜 지우기
            </button>
          ) : null}
        </fieldset>
        <div className="flex min-w-0 flex-col gap-1.5 @sm:flex-1">
          <p aria-hidden="true" className="text-[13px] font-semibold text-ink-soft">
            시간대
          </p>
          <ChoiceChips
            name={`${id}-band`}
            label="시간대"
            options={BANDS.map((b) => ({ id: b.id, label: b.label, hint: b.hint }))}
            selected={band}
            onSelect={selectBand}
            onClear={() => onChange((current) => ({ ...current, band: null, time: "" }))}
            className="grid grid-cols-4 gap-1.5 @sm:grid-cols-2"
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          aria-expanded={timeOpen}
          aria-controls={`${id}-time-row`}
          onClick={() => {
            focusTime.current = !timeOpen;
            if (!timeOpen) {
              setTimeOpen(true);
              return;
            }
            if (onChange((current) => ({ ...current, time: "" })) === "deferred") closeWhenCleared.current = true;
            else setTimeOpen(false);
          }}
          className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-md text-[14px] font-semibold text-ink-soft hover:text-ink"
        >
          <ClockIcon className="size-4" aria-hidden="true" />
          {timeOpen ? "정확한 시각 빼기" : "+ 정확한 시각 넣기"}
        </button>
        <div id={`${id}-time-row`} hidden={!timeOpen} className="flex flex-col gap-1">
          <label htmlFor={`${id}-time`} className="text-[13px] font-semibold text-ink-soft">
            시각
          </label>
          <input
            ref={timeRef}
            id={`${id}-time`}
            type="time"
            value={value.time}
            onChange={(e) => {
              const next = e.target.value.slice(0, 5);
              onChange((current) => ({ ...current, time: next, band: next ? bandOfTime(next) : current.band }));
            }}
            aria-describedby={timeNote ? `${id}-time-note` : undefined}
            className="h-11 w-full max-w-48 min-w-0 rounded-lg border border-input bg-surface px-3 text-[16px]"
          />
          {timeNote ? (
            <p id={`${id}-time-note`} className="text-[13px] leading-snug text-ink-soft">
              {timeNote}
            </p>
          ) : null}
        </div>
      </div>
      <p id={`${id}-basis`} role="status" className="text-[14px] font-semibold text-ink">
        {parenSafe(`${slotLabel(slot)}${holiday ? `(${holiday})` : ""} 기준으로 계산해요`)}
      </p>
      <p className="text-[13px] leading-snug text-muted-foreground">
        요일·시간대마다 기다리는 시간이 달라요. 안 정하면 평일 낮 기준이에요. 고른 칩은 다시 누르면 지워져요.
      </p>
    </fieldset>
  );
}

/** 데스크톱 브라우저는 date 입력의 글자 칸을 눌러도 달력을 열지 않아서 직접 연다. iOS는 누르면 이미 휠이 뜬다. */
function openPicker(input: HTMLInputElement) {
  try {
    input.showPicker();
  } catch {
    // 지원하지 않거나(옛 브라우저) 사용자 동작 밖이면 그대로 둔다. 입력은 여전히 키보드로 고칠 수 있다.
  }
}
