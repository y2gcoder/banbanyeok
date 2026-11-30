"use client";

import { Tabs } from "@base-ui/react/tabs";
import { useSearchParams } from "next/navigation";
import { type ReactNode, Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { appliedOf, type RecreateState, RoomPlanProvider, useRecreatePlan } from "@/components/common/recreate-plan";
import { RegionProvider } from "@/components/common/region-choice";
import { SupportedLinesDisclosure } from "@/components/common/supported-lines";
import { Button } from "@/components/ui/button";
import { parsePrefill, parseRestore } from "@/lib/form/prefill";
import { parseRecreate } from "@/lib/room/recreate";
import { HomeForm } from "./home-form";

// Google Material Symbols Outlined, FILL 1, 24px (Apache 2.0).
// https://github.com/google/material-design-icons/tree/6d7ca43bd6e6668531a00fcaca06d921b63dd716/symbols/web
const ENTRY_OPTIONS = [
  {
    value: "room",
    label: "각자 입력",
    icon: "M40-160v-112q0-34 17.5-62.5T104-378q62-31 126-46.5T360-440q66 0 130 15.5T616-378q29 15 46.5 43.5T680-272v112H40Zm720 0v-120q0-44-24.5-84.5T666-434q51 6 96 20.5t84 35.5q36 20 55 44.5t19 53.5v120H760ZM360-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47Zm400-160q0 66-47 113t-113 47q-11 0-28-2.5t-28-5.5q27-32 41.5-71t14.5-81q0-42-14.5-81T544-792q14-5 28-6.5t28-1.5q66 0 113 47t47 113Z",
  },
  {
    value: "all",
    label: "방장이 입력",
    icon: "M480-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47ZM160-160v-112q0-34 17.5-62.5T224-378q62-31 126-46.5T480-440q66 0 130 15.5T736-378q29 15 46.5 43.5T800-272v112H160Z",
  },
  {
    value: "candidate",
    label: "후보 비교",
    icon: "M480-480q33 0 56.5-23.5T560-560q0-33-23.5-56.5T480-640q-33 0-56.5 23.5T400-560q0 33 23.5 56.5T480-480Zm0 400Q319-217 239.5-334.5T160-552q0-150 96.5-239T480-880q127 0 223.5 89T800-552q0 100-79.5 217.5T480-80Z",
  },
] as const;

type EntryTab = (typeof ENTRY_OPTIONS)[number]["value"];

// 탭은 같은 폭을 유지하고, 한 줄에 들어가지 않을 때만 탭 안의 아이콘과 이름이 위아래로 놓인다.
const TAB_CLASS =
  "relative flex min-h-12 min-w-0 flex-wrap content-center items-center justify-center gap-x-1.5 gap-y-1 px-0.5 py-2 text-sm font-bold text-ink-soft first:rounded-tl-[calc(var(--radius-2xl)-1px)] last:rounded-tr-[calc(var(--radius-2xl)-1px)] hover:bg-platform aria-selected:bg-[#fff3c6] aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:border-b-2 aria-selected:after:border-ink aria-selected:text-ink focus-visible:-outline-offset-4 forced-colors:aria-selected:outline-2 forced-colors:aria-selected:outline-[Highlight] forced-colors:aria-selected:focus-visible:outline-dashed";

const STATUS_TEXT: Record<RecreateState["status"], string | null> = {
  none: null,
  loading: "지난 모임의 입력을 불러오는 중이에요. 다 불러오면 방을 만들 수 있어요.",
  applied: "지난 모임의 입력으로 채웠어요. 약속 날짜는 새로 골라 주세요.",
  offered:
    "먼저 입력하신 내용을 지키려고 지난 모임 설정은 채우지 않았어요. 아래 버튼으로 채우면 지금 입력한 내용이 바뀌어요.",
  failed: "지난 모임의 입력을 불러오지 못했어요. 새로 입력해 주세요.",
};

/** 같은 홈에서 주소의 `recreate`가 바뀌면(워드마크로 `/`) 알린다. 정적 홈을 지키려고 이 조각만 Suspense 안에서 주소를 읽는다. */
function RecreateParamWatcher({ onChange }: { onChange: () => void }) {
  const value = useSearchParams().get("recreate");
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    onChange();
  }, [value, onChange]);
  return null;
}

/** 수화 전에 브라우저가 받은 입력(글자, 라디오·체크 선택)이 있는지. 수화는 사용자가 바꾼 값을 두고 기본값만 서버 값으로 맞춘다. */
function hasInputBeforeHydration(root: HTMLElement): boolean {
  return Array.from(root.querySelectorAll("input")).some((input) =>
    input.type === "radio" || input.type === "checkbox"
      ? input.checked !== input.defaultChecked
      : input.value !== input.defaultValue,
  );
}

export function HomeEntry({ roomForm, candidateForm }: { roomForm: ReactNode; candidateForm: ReactNode }) {
  // 같은 홈에서 다시 만들기 주소를 떠나면 복원 상태·안내·입력을 처음부터 다시 그린다.
  const [generation, setGeneration] = useState(0);
  const reset = useCallback(() => setGeneration((current) => current + 1), []);
  return (
    <>
      <Suspense fallback={null}>
        <RecreateParamWatcher onChange={reset} />
      </Suspense>
      <HomeEntryBody key={generation} roomForm={roomForm} candidateForm={candidateForm} reset={reset} />
    </>
  );
}

function HomeEntryBody({
  roomForm,
  candidateForm,
  reset,
}: {
  roomForm: ReactNode;
  candidateForm: ReactNode;
  reset: () => void;
}) {
  const { state: recreate, markInput, applyOffered, refetch, hasInput } = useRecreatePlan();
  const roomApplied = appliedOf(recreate, "room");
  const filledApplied = appliedOf(recreate, "filled");
  const candidateApplied = appliedOf(recreate, "candidate");
  const locked = recreate.status === "loading";
  const statusId = useId();
  // 수화 전 입력도 '입력함'이다(#268). 이름·검색어만이 아니라 추천 기준·날짜 같은 라디오 선택도 센다.
  const readInitialInput = useCallback(
    (root: HTMLDivElement | null) => {
      if (root && hasInputBeforeHydration(root)) markInput();
    },
    [markInput],
  );
  const [tab, setTab] = useState<EntryTab>(() => (filledApplied ? "all" : candidateApplied ? "candidate" : "room"));
  const [hasOpenedAll, setHasOpenedAll] = useState(() => filledApplied !== null);
  // '후보 비교' 폼은 처음 열 때 그린다('방장이 입력'과 같다). 숨은 폼이 같은 문구·칸을 두 번 두지 않게 한다.
  const [hasOpenedCandidate, setHasOpenedCandidate] = useState(() => candidateApplied !== null);

  useEffect(() => {
    // 정적 홈을 유지하면서 출발역이 담긴 링크와 결과의 ‘다시 입력’만 방장이 입력으로 연다.
    const search = window.location.search;
    if (parseRestore(search) || parsePrefill(search).length > 0) {
      setTab("all");
      setHasOpenedAll(true);
    }
  }, []);

  // 뒤로가기 캐시(bfcache)에서 되살아난 다시 만들기 화면은 떠날 때의 방 응답을 들고 있다. 그사이 방이 지워졌을 수 있어 다시 조회한다.
  // 평소 홈(다시 만들기 주소가 아님)은 건드리지 않는다. 입력이 있으면 폼은 그대로 두고 다시 조회만 해 '채우기' 버튼으로 제안하고,
  // 입력이 없으면 처음부터 다시 그려 새 응답으로 채운다.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || !parseRecreate(window.location.search)) return;
      if (hasInput()) refetch();
      else reset();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [hasInput, refetch, reset]);

  // 탭은 계획을 적용할 때만 그 입력 방식으로 바꾼다. 입력해서 적용하지 않은 동안(offered)에는 그대로 둔다.
  useEffect(() => {
    if (filledApplied) {
      setTab("all");
      setHasOpenedAll(true);
    } else if (candidateApplied) {
      setTab("candidate");
      setHasOpenedCandidate(true);
    } else if (roomApplied) {
      setTab("room");
    }
  }, [roomApplied, filledApplied, candidateApplied]);

  // 응답 전에 한 칸이라도 입력하면 계획을 자동으로 적용하지 않는다. 탭 전환은 입력이 아니다.
  const onPanelClick = (event: React.MouseEvent) => {
    if ((event.target as Element).closest("button, input, label, [role=option]")) markInput();
  };

  return (
    <Tabs.Root
      value={tab}
      onValueChange={(value) => {
        if (value === "all") {
          setTab("all");
          setHasOpenedAll(true);
        } else if (value === "candidate") {
          setTab("candidate");
          setHasOpenedCandidate(true);
        } else if (value === "room") {
          setTab("room");
        }
      }}
      className="min-w-0 rounded-2xl border border-rule-strong bg-surface"
    >
      <Tabs.List activateOnFocus aria-label="방 만드는 방식" className="grid grid-cols-3 border-b border-rule">
        {ENTRY_OPTIONS.map(({ value, label, icon }) => (
          <Tabs.Tab key={value} value={value} className={TAB_CLASS}>
            <svg
              viewBox="0 -960 960 960"
              aria-hidden="true"
              focusable="false"
              className="size-5 shrink-0 fill-current in-aria-selected:fill-safety"
            >
              <path d={icon} />
            </svg>
            <span className="min-w-0 text-center wrap-break-word break-keep">{label}</span>
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {/* 알림 영역은 늘 그려 두고 내용만 채운다(스크린리더가 읽게). */}
      <p
        id={statusId}
        role="status"
        className="text-sm text-ink-soft not-empty:px-4 not-empty:pt-4 wide:not-empty:px-5"
      >
        {STATUS_TEXT[recreate.status]}
      </p>
      {recreate.status === "offered" ? (
        <div className="px-4 pt-2 wide:px-5">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            aria-label="지난 모임 설정으로 채우기. 지금 입력한 내용이 바뀝니다"
            onClick={applyOffered}
          >
            지난 모임 설정으로 채우기
          </Button>
        </div>
      ) : null}

      <Tabs.Panel
        value="room"
        keepMounted
        inert={tab !== "room"}
        aria-hidden={tab !== "room" || undefined}
        className="rounded-b-2xl focus-visible:-outline-offset-2"
      >
        <div
          ref={readInitialInput}
          className="flex flex-col gap-3 p-4 wide:p-5"
          onInputCapture={markInput}
          onClickCapture={onPanelClick}
        >
          <p className="text-sm text-ink-soft">초대 링크로 각자 출발역을 넣어요.</p>
          <RegionProvider>
            <SupportedLinesDisclosure />
            <RoomPlanProvider
              value={{ applied: roomApplied, locked, lockNoteId: locked ? statusId : undefined, markInput }}
            >
              {roomForm}
            </RoomPlanProvider>
          </RegionProvider>
        </div>
      </Tabs.Panel>

      <Tabs.Panel
        value="all"
        keepMounted
        inert={tab !== "all"}
        aria-hidden={tab !== "all" || undefined}
        className="rounded-b-2xl focus-visible:-outline-offset-2"
      >
        <div className="flex flex-col gap-3 p-4 wide:p-5" onInputCapture={markInput} onClickCapture={onPanelClick}>
          <p className="text-sm text-ink-soft">내 출발역과 친구의 출발역을 함께 넣어요.</p>
          <RegionProvider>
            <SupportedLinesDisclosure />
            {hasOpenedAll ? (
              <HomeForm recreate={filledApplied} locked={locked} lockNoteId={locked ? statusId : undefined} />
            ) : null}
          </RegionProvider>
        </div>
      </Tabs.Panel>

      <Tabs.Panel
        value="candidate"
        keepMounted
        inert={tab !== "candidate"}
        aria-hidden={tab !== "candidate" || undefined}
        className="rounded-b-2xl focus-visible:-outline-offset-2"
      >
        <div className="flex flex-col gap-3 p-4 wide:p-5" onInputCapture={markInput} onClickCapture={onPanelClick}>
          <p className="text-sm text-ink-soft">만날 역 후보를 정해 두면 그중 어디가 공평한지 견줘요.</p>
          <RegionProvider>
            <SupportedLinesDisclosure />
            <RoomPlanProvider
              value={{ applied: candidateApplied, locked, lockNoteId: locked ? statusId : undefined, markInput }}
            >
              {hasOpenedCandidate ? candidateForm : null}
            </RoomPlanProvider>
          </RegionProvider>
        </div>
      </Tabs.Panel>
    </Tabs.Root>
  );
}
