"use client";

import { useMutation } from "@tanstack/react-query";
import { DicesIcon, UserIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRoomPlan } from "@/components/common/recreate-plan";
import { RegionPicker, useRegionChoice } from "@/components/common/region-choice";
import { useIdempotencyKey } from "@/components/common/use-idempotency-key";
import { slowMessage, useSlowStage } from "@/components/common/use-slow-hint";
import { Button } from "@/components/ui/button";
import { roomHashProperty, track } from "@/lib/analytics";
import { warmUpServer } from "@/lib/api/client";
import { createCandidateRoom, createRoom } from "@/lib/api/rooms";
import type { CandidateRoomCreateRequest, Mode, RoomCreated, RoomCreateRequest } from "@/lib/api/types";
import { withJosa } from "@/lib/display/korean";
import { loadRememberedMe, saveRememberedMe } from "@/lib/form/remember";
import { changedBeforeHydration } from "@/lib/hydration/initial-input";
import { MIN_CANDIDATES } from "@/lib/room/candidates";
import { isCandidateRoomUnsupported, roomErrorMessage } from "@/lib/room/errors";
import { roomPath } from "@/lib/room/id";
import {
  type FavorTargetChoice,
  type ParticipantFormValue,
  toCandidateRoomRequest,
  toCreateRoomRequest,
} from "@/lib/room/input";
import { saveRoomSettings } from "@/lib/room/recreate-settings";
import { canStoreRoomTokens, keepUntilFrom, saveRoomRecord } from "@/lib/room/tokens";
import { REGIONS_ENABLED, type RegionId, type Station, stationByCode } from "@/lib/stations";
import { blockedReason, type StationScope } from "@/lib/stations/scope";
import { parenSafe } from "@/lib/text/paren-safe";
import { cn } from "@/lib/utils";
import { todayInSeoul } from "@/lib/when/dates";
import { bandOfTime, slotForMeeting, slotLabel, type TimeSlot } from "@/lib/when/time-slot";
import { CandidatePicker } from "./candidate-picker";
import { keepDayAcrossMidnight, type MeetingWhen, MeetingWhenFields, NO_MEETING_WHEN } from "./meeting-when-fields";
import { ParticipantFields } from "./participant-fields";

const MODE_OPTIONS: readonly { mode: Mode; title: string; hint: string }[] = [
  { mode: "fair", title: "공평하게", hint: "가장 오래 걸리는 사람의 시간을 줄여요" },
  { mode: "fast", title: "빨리 만나기", hint: "모두의 이동시간 합계가 가장 짧아요" },
  { mode: "favor", title: "누구 쪽으로", hint: "" },
];

/** '누구 쪽으로'의 대상(#172). 설명은 고른 대상에 따라 바뀐다. */
const FAVOR_TARGETS: readonly { target: FavorTargetChoice; label: string; hint: string; Icon: typeof UserIcon }[] = [
  {
    target: "host",
    label: "나",
    hint: "오늘은 내가 덜 이동해요. 결과에서 다른 사람 쪽으로도 바꿔 볼 수 있어요",
    Icon: UserIcon,
  },
  {
    target: "draw",
    label: "뽑기로 정하기",
    hint: "누구 쪽으로 할지 뽑기로 정해요. 모두 들어오면 내가 뽑아요",
    Icon: DicesIcon,
  },
];

const COUNTS = [2, 3, 4] as const;

/** `room`은 '각자 입력'(`POST /rooms`), `candidate`는 방장이 고른 후보 역을 견주는 방(`POST /candidate-rooms`, #286). */
type Variant = "room" | "candidate";

type Submission = { kind: "room"; body: RoomCreateRequest } | { kind: "candidate"; body: CandidateRoomCreateRequest };

const CANDIDATE_UNSUPPORTED_MESSAGE = "후보 비교를 아직 쓸 수 없어요. 잠시 뒤에 다시 해 주세요.";

/** 후보 고르기의 범위: 방의 권역과 구분에서 계산할 수 있는 만날 역(권역 화면이 꺼진 데이터는 권역·구분을 보지 않는다). */
const candidateScope = (region: RegionId, slot: TimeSlot): StationScope =>
  REGIONS_ENABLED ? { region, slot, meeting: true } : { region: null, slot: null, meeting: true };

/** 그 범위에서 고를 수 없는 후보(시간표 준비 중 등). */
const blockedCandidates = (candidates: readonly Station[], scope: StationScope) =>
  candidates.filter((station) => blockedReason(station, scope) !== null);

/**
 * 날짜·시간대를 바꾸면 빠지는 후보가 있을 때, 바꾸기 전에 묻는 상태. 빠지는 후보는 저장하지 않고 그릴 때마다 지금 후보에서 다시 구한다
 * (묻는 동안 후보를 더 고를 수 있다). `origin`은 변경을 시작한 컨트롤이라 질문을 닫으면 초점을 돌려준다.
 */
type PendingWhen = { next: MeetingWhen; slot: TimeSlot; origin: HTMLElement | null };

/**
 * 방 만들기(방장). 만들면 방장 토큰·참여자 토큰을 이 기기에 저장하고 방 화면으로 간다.
 * 홈의 '이 모임 다시 만들기'(`RoomPlanProvider`)가 계획을 주면 지난 방의 방장 칸·추천 기준·시간대·예상 인원으로 채운다(약속일·시각은 채우지 않는다).
 */
export function CreateRoomForm({
  className,
  preserveInitialInputs,
  variant = "room",
}: {
  className?: string;
  preserveInitialInputs?: boolean;
  /** 후보 비교 방이면 추천 기준 대신 후보 고르기를 보인다. 기준은 늘 공평하게다. */
  variant?: Variant;
}) {
  const { applied: recreate, locked, lockNoteId, markInput } = useRoomPlan();
  const comparing = variant === "candidate";
  const router = useRouter();
  const id = useId();
  const keys = useIdempotencyKey();
  const [host, setHost] = useState<ParticipantFormValue>({ nickname: "", station: null });
  const hasInitialStationSearch = useRef(false);
  const hasInitialNickname = useRef(false);
  // 수화 전에 브라우저가 받은 입력도 사용자의 입력이다. 홈은 그 뒤에 온 '이 모임 다시 만들기'를 자동으로 적용하지 않는다.
  const readInitialNickname = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input || !changedBeforeHydration(input)) return;
      const nickname = input.value;
      hasInitialNickname.current = true;
      markInput();
      setHost((current) => ({ ...current, nickname }));
    },
    [markInput],
  );
  // 수화 전에 고른 추천 기준은 화면에 남는다. 상태도 그 선택으로 옮긴다.
  const readInitialMode = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input?.checked || !changedBeforeHydration(input)) return;
      markInput();
      setMode(input.value as Mode);
    },
    [markInput],
  );
  const markInitialStationSearch = useCallback(() => {
    hasInitialStationSearch.current = true;
    markInput();
  }, [markInput]);
  const [mode, setMode] = useState<Mode>("fair");
  const [favorTarget, setFavorTarget] = useState<FavorTargetChoice>("host");
  const [when, setWhen] = useState<MeetingWhen>(NO_MEETING_WHEN);
  const [expectedCount, setExpectedCount] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<Station[]>([]);
  const [pendingWhen, setPendingWhen] = useState<PendingWhen | null>(null);
  // 질문을 닫은 뒤 초점을 돌려줄 곳. 질문의 버튼이 사라지면 초점이 문서 맨 앞으로 떨어지므로 다음 그리기에서 옮긴다.
  const returnFocus = useRef<HTMLElement | null | undefined>(undefined);
  useEffect(() => {
    if (pendingWhen || returnFocus.current === undefined) return;
    const origin = returnFocus.current;
    returnFocus.current = undefined;
    const target = origin?.isConnected ? origin : document.getElementById(`${id}-candidates-search`);
    target?.focus();
  }, [pendingWhen, id]);
  const whenControl = useRef<HTMLElement | null>(null);
  const noteWhenControl = (event: React.SyntheticEvent) => {
    const target = (event.target as Element).closest("input, button, label");
    const control = target instanceof HTMLLabelElement ? target.control : target;
    if (control instanceof HTMLElement) whenControl.current = control;
  };
  const closeQuestion = (origin: HTMLElement | null) => {
    returnFocus.current = origin;
    setPendingWhen(null);
  };
  const [problem, setProblem] = useState<string | null>(null);
  const countDetails = useRef<HTMLDetailsElement>(null);
  const [storable, setStorable] = useState(true);
  const [today, setToday] = useState("");
  // 권역(#180): 방의 권역은 방장 출발역의 권역이다. 바꾸면 고른 출발역을 지운다(있으면 먼저 묻는다).
  // 후보 비교 방의 후보도 그 권역의 역이라 권역을 바꾸면 함께 지운다.
  const regionChoice = useRegionChoice({
    picked: host.station !== null || candidates.length > 0,
    clear: () => {
      setHost((current) => ({ ...current, station: null }));
      setCandidates([]);
    },
  });
  const { adopt } = regionChoice;
  // 방이 계산할 구분. 서버와 같은 규칙(contracts/time-slots.json)으로 날짜·시각·시간대에서 정한다.
  const slot = slotForMeeting(when.day?.date ?? null, when.time || null, when.band);
  const scope = useMemo<StationScope>(
    () => (REGIONS_ENABLED ? { region: regionChoice.region, slot } : { region: null, slot: null }),
    [regionChoice.region, slot],
  );

  useEffect(() => {
    // 서버(Cloud Run min 0)를 미리 깨운다. 입력하는 동안 콜드스타트가 끝난다.
    void warmUpServer();
    setToday(todayInSeoul());
    setStorable(canStoreRoomTokens());
    const me = loadRememberedMe();
    const station = me ? stationByCode(me.code) : undefined;
    if (me && station?.supported) {
      if (hasInitialStationSearch.current) {
        setHost((current) =>
          hasInitialNickname.current || current.nickname ? current : { ...current, nickname: me.nickname },
        );
      } else {
        adopt(station.region);
        setHost((current) =>
          current.station
            ? current
            : { nickname: hasInitialNickname.current ? current.nickname : me.nickname, station },
        );
      }
    }
  }, [adopt]);

  // 홈이 적용하기로 한 계획은 한 번에 전부 채운다. 약속일·시각은 지난 약속이라 비운다.
  useEffect(() => {
    if (!recreate) return;
    // 계획으로 폼을 통째로 바꾼다. 방이 사라져 기기 설정뿐인 계획이면 내 칸은 처음 열 때처럼 기억해 둔 '나'로 채운다.
    const { plan } = recreate;
    if ((plan.kind === "candidate") !== comparing) return;
    const me = loadRememberedMe();
    const meStation = me ? stationByCode(me.code) : undefined;
    const host = plan.host ?? (me && meStation?.supported ? { nickname: me.nickname, station: meStation } : null);
    const region = plan.kind === "candidate" ? (plan.candidates[0]?.region ?? host?.station?.region) : null;
    // 후보의 권역과 다른 '나'는 채우지 않는다(후보 비교 방은 한 권역 안에서 견준다).
    const fitted = region && host?.station && host.station.region !== region ? { ...host, station: null } : host;
    const adopted = region ?? fitted?.station?.region;
    if (adopted) adopt(adopted);
    setHost(fitted ?? { nickname: "", station: null });
    if (plan.kind === "candidate") {
      // 지난 후보 중 이 방의 구분(지금은 시간대만 채운다)에 계산할 수 없는 역은 빼고 채운다.
      const planSlot = slotForMeeting(null, null, plan.band);
      const planScope = adopted ? candidateScope(adopted, planSlot) : null;
      setCandidates(
        planScope ? plan.candidates.filter((station) => blockedReason(station, planScope) === null) : plan.candidates,
      );
    } else {
      setMode(plan.mode);
      setFavorTarget(plan.favorTarget);
    }
    setWhen({ ...NO_MEETING_WHEN, band: plan.band });
    setExpectedCount(plan.expectedCount);
    if (plan.expectedCount !== null && countDetails.current) countDetails.current.open = true;
  }, [recreate, adopt, comparing]);

  // 화면을 연 채로 자정을 넘길 수 있다. 칩을 누를 때·제출할 때·화면으로 돌아올 때·1분마다 서울 날짜를 다시 읽는다.
  const refreshToday = useCallback((): string => {
    const fresh = todayInSeoul();
    setToday(fresh);
    setWhen((current) => keepDayAcrossMidnight(current, fresh));
    return fresh;
  }, []);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshToday();
    };
    const timer = window.setInterval(refreshToday, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refreshToday);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refreshToday);
    };
  }, [refreshToday]);

  const create = useMutation({
    mutationFn: (submission: Submission): Promise<RoomCreated> =>
      submission.kind === "candidate"
        ? createCandidateRoom(submission.body, keys.keyFor(submission.body))
        : createRoom(submission.body, keys.keyFor(submission.body)),
    onSuccess: (created, { kind, body }) => {
      saveRoomRecord(created.roomId, {
        hostToken: created.hostToken,
        participantToken: created.participantToken,
        participantId: created.participantId,
        keepUntil: keepUntilFrom(),
        ...(body.expectedCount ? { expectedCount: body.expectedCount } : {}),
      });
      keys.renew();
      saveRememberedMe({ code: body.host.originCode, nickname: body.host.nickname ?? "" });
      saveRoomSettings(created.roomId, {
        kind,
        mode: kind === "candidate" ? "fair" : body.mode,
        band: body.meetingTime ? bandOfTime(body.meetingTime) : (body.meetingBand ?? null),
        ...(body.expectedCount ? { expectedCount: body.expectedCount } : {}),
        ...(kind === "candidate" ? { candidates: body.candidates } : {}),
      });
      track("room_created", {
        hidden_used: false,
        ...roomHashProperty({ roomId: created.roomId, roomHash: created.roomHash }),
        ...(body.expectedCount ? { participant_count_expected: body.expectedCount } : {}),
      });
      router.push(roomPath(created.roomId));
    },
  });
  const stage = useSlowStage(create.isPending);

  const submit = () => {
    const now = refreshToday();
    const blocked = host.station ? blockedReason(host.station, scope) : null;
    if (blocked) {
      setProblem(`${blocked}. 출발역이나 약속 날짜·시간을 바꿔 주세요.`);
      return;
    }
    const meeting = {
      host,
      meetingDate: when.day?.date ?? "",
      meetingTime: when.time,
      meetingBand: when.band,
      expectedCount,
    };
    if (comparing) {
      const outside = REGIONS_ENABLED ? candidates.find((c) => c.region !== regionChoice.region) : undefined;
      if (outside) {
        setProblem(`${outside.name}은 다른 권역 역이에요. 후보를 다시 골라 주세요.`);
        return;
      }
      // 화면을 연 채로 날짜가 바뀌어(자정) 구분이 달라졌을 수 있다. 제출 때의 구분으로 다시 본다.
      const unavailable = blockedCandidates(candidates, candidateScope(regionChoice.region, slot));
      if (unavailable.length > 0) {
        const names = unavailable.map((c) => c.name).join("·");
        setProblem(`${slotLabel(slot)}에는 ${withJosa(names, "은/는")} 비교할 수 없어요. 후보를 바꿔 주세요.`);
        return;
      }
      const checked = toCandidateRoomRequest({ ...meeting, candidates }, now);
      if (!checked.ok) {
        setProblem(checked.message);
        return;
      }
      setProblem(null);
      create.mutate({ kind: "candidate", body: checked.value });
      return;
    }
    const checked = toCreateRoomRequest({ ...meeting, mode, favorTarget }, now);
    if (!checked.ok) {
      setProblem(checked.message);
      return;
    }
    setProblem(null);
    create.mutate({ kind: "room", body: checked.value });
  };

  const submitted = create.isPending || create.isSuccess;
  return (
    // 방 만들기 버튼을 활성화했을 때만 저장한다. 입력 중 발생하는 브라우저의 폼 제출은 취소한다.
    <form
      onSubmit={(event) => event.preventDefault()}
      method="post"
      noValidate
      className={cn("flex min-w-0 flex-col gap-5", className)}
    >
      <RegionPicker
        id={`${id}-region`}
        choice={regionChoice}
        picked={comparing && candidates.length > 0 ? (host.station ? "출발역과 후보를" : "후보를") : "출발역을"}
      />
      <ParticipantFields
        idPrefix={`${id}-host`}
        scope={scope}
        onSwitchRegion={regionChoice.request}
        value={host}
        onChange={(patch) => {
          setProblem(null);
          setHost((current) => ({ ...current, ...patch }));
        }}
        personIndex={0}
        {...(lockNoteId ? { stationDescribedBy: lockNoteId } : {})}
        {...(preserveInitialInputs
          ? { onInitialStationSearch: markInitialStationSearch, nicknameInputRef: readInitialNickname }
          : {})}
      />
      {comparing ? (
        <CandidatePicker
          id={`${id}-candidates`}
          value={candidates}
          onChange={(next) => {
            setProblem(null);
            setCandidates(next);
          }}
          region={REGIONS_ENABLED ? regionChoice.region : null}
          slot={REGIONS_ENABLED ? slot : null}
          onSwitchRegion={regionChoice.request}
        />
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[15px] font-bold text-ink">추천 기준</legend>
          {MODE_OPTIONS.map((option) => {
            const favor = option.mode === "favor";
            const hint = favor ? (FAVOR_TARGETS.find((t) => t.target === favorTarget)?.hint ?? "") : option.hint;
            return (
              <div
                key={option.mode}
                className={cn(
                  "flex flex-col rounded-xl border bg-surface",
                  mode === option.mode ? "border-ink ring-1 ring-ink" : "border-rule",
                )}
              >
                <label className="flex cursor-pointer items-start gap-3 p-3.5">
                  <input
                    ref={preserveInitialInputs ? readInitialMode : undefined}
                    type="radio"
                    name={`${id}-mode`}
                    value={option.mode}
                    checked={mode === option.mode}
                    onChange={() => setMode(option.mode)}
                    className="mt-1 size-4 shrink-0 accent-[var(--ink)]"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[15px] font-bold text-ink">{option.title}</span>
                    <span className="text-[13px] leading-snug text-muted-foreground">{hint}</span>
                  </span>
                </label>
                {favor && mode === "favor" ? (
                  <>
                    <fieldset className="-mt-1 flex flex-wrap gap-2 pr-3.5 pb-3.5 pl-10.5">
                      <legend className="sr-only">누구 쪽으로 할지</legend>
                      {FAVOR_TARGETS.map(({ target, label, Icon }) => (
                        <button
                          key={target}
                          type="button"
                          aria-pressed={favorTarget === target}
                          onClick={() => setFavorTarget(target)}
                          className={cn(
                            "inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-[15px] font-semibold",
                            favorTarget === target
                              ? "border-ink bg-ink text-primary-foreground"
                              : "border-rule-strong bg-surface text-ink",
                          )}
                        >
                          <Icon className="size-4" aria-hidden="true" />
                          {label}
                        </button>
                      ))}
                    </fieldset>
                    {favorTarget === "draw" ? (
                      <p className="-mt-1.5 pr-3.5 pb-3.5 pl-10.5 text-[13px] leading-snug text-muted-foreground">
                        뽑기 전까지 결과는 공평하게로 보여요.
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>
            );
          })}
        </fieldset>
      )}
      {/* 날짜·시각 칸에서 누르거나 초점을 받은 컨트롤을 적어 둔다. 질문을 닫으면 그곳으로 초점을 돌려준다(마우스로 누른 버튼은 WebKit에서
          초점을 받지 않으므로 누른 요소로 정한다). */}
      <div className="contents" onPointerDownCapture={noteWhenControl} onFocusCapture={noteWhenControl}>
        <MeetingWhenFields
          id={`${id}-when`}
          today={today}
          value={when}
          onChange={(update) => {
            setProblem(null);
            const fresh = todayInSeoul();
            setToday(fresh);
            if (comparing && candidates.length > 0) {
              // 바꾸면 고른 후보가 그 구분에 계산되지 않으면 권역 바꾸기처럼 먼저 묻는다.
              const next = keepDayAcrossMidnight(update(when), fresh);
              const nextSlot = slotForMeeting(next.day?.date ?? null, next.time || null, next.band);
              const dropping = blockedCandidates(candidates, candidateScope(regionChoice.region, nextSlot));
              if (dropping.length > 0) {
                setPendingWhen({ next, slot: nextSlot, origin: whenControl.current });
                return "deferred";
              }
              setPendingWhen(null);
              setWhen(next);
              return undefined;
            }
            setWhen((current) => keepDayAcrossMidnight(update(current), fresh));
            return undefined;
          }}
          asking={pendingWhen !== null}
        />
      </div>
      {pendingWhen ? (
        <DropCandidatesQuestion
          slot={pendingWhen.slot}
          // 지금 후보로 다시 구한다: 묻는 동안 새로 고른 후보도 빠질 목록과 남는 수에 든다.
          dropping={blockedCandidates(candidates, candidateScope(regionChoice.region, pendingWhen.slot))}
          total={candidates.length}
          onConfirm={() => {
            const { next, slot: nextSlot, origin } = pendingWhen;
            const scopeAt = candidateScope(regionChoice.region, nextSlot);
            setWhen(next);
            setCandidates((current) => current.filter((c) => blockedReason(c, scopeAt) === null));
            closeQuestion(origin);
          }}
          onCancel={() => closeQuestion(pendingWhen.origin)}
        />
      ) : null}
      <details ref={countDetails} className="rounded-xl border border-rule bg-surface p-3.5">
        <summary className="-my-3 cursor-pointer py-3 text-[15px] font-bold text-ink">
          {parenSafe("인원 정하기 (선택)")}
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[15px] font-semibold text-ink">예상 인원</legend>
            <div className="flex flex-wrap gap-2">
              {[null, ...COUNTS].map((count) => (
                <button
                  key={count ?? "none"}
                  type="button"
                  aria-pressed={expectedCount === count}
                  onClick={() => setExpectedCount(count)}
                  className={cn(
                    "h-11 rounded-full border px-4 text-[15px] font-semibold",
                    expectedCount === count
                      ? "border-ink bg-ink text-primary-foreground"
                      : "border-rule-strong bg-surface text-ink",
                  )}
                >
                  {count === null ? "정하지 않음" : `${count}명`}
                </button>
              ))}
            </div>
            <p className="text-[13px] text-muted-foreground">
              정한 인원이 다 들어오면 방이 자동으로 닫혀요. 최대 4명이에요.
            </p>
          </fieldset>
        </div>
      </details>
      {storable ? null : (
        <p role="status" className="text-[13px] text-destructive">
          이 브라우저는 저장 공간을 막아 두어서, 만든 뒤에 이 기기에서 방을 관리할 수 없어요. 링크는 그대로 보낼 수
          있어요.
        </p>
      )}
      {problem || create.isError ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {problem ??
            (comparing && isCandidateRoomUnsupported(create.error)
              ? CANDIDATE_UNSUPPORTED_MESSAGE
              : roomErrorMessage(create.error))}
        </p>
      ) : null}
      <p id={`${id}-storage`} className="text-sm leading-relaxed text-ink-soft">
        {parenSafe(
          comparing
            ? "내 이름(선택)과 출발역, 고른 후보 역이 저장되고 방 링크를 가진 사람이 방에서 볼 수 있어요. 방장은 언제든 방을 지울 수 있어요."
            : "내 이름(선택)과 출발역이 저장되고 방 링크를 가진 사람이 방에서 볼 수 있어요. 방장은 언제든 방을 지울 수 있어요.",
        )}
      </p>
      <Button
        type="button"
        onClick={submit}
        aria-describedby={`${id}-storage`}
        disabled={!host.station || submitted || locked || (comparing && candidates.length < MIN_CANDIDATES)}
        className="h-14 rounded-xl text-[17px] font-bold"
      >
        {submitted ? "방을 만드는 중…" : locked ? "지난 모임을 불러오는 중…" : "방 만들기"}
      </Button>
      {create.isPending && stage > 0 ? (
        <p role="status" className="text-center text-[13px] text-ink-soft">
          {slowMessage(stage, "방 만들기")}
        </p>
      ) : null}
      <p className="text-center text-[13px] leading-snug text-muted-foreground">
        {parenSafe("약속일을 정하면 약속 다음 날, 안 정하면 마지막 변경 후 7일 뒤에 방이 사라져요(만든 뒤 최대 30일).")}
      </p>
    </form>
  );
}

/**
 * 날짜·시간대를 바꾸면 빠지는 후보를 묻는다(권역 바꾸기의 질문과 같은 모양). 남는 후보가 2곳보다 적으면 더 골라야 한다고 함께 말한다.
 */
function DropCandidatesQuestion({
  slot,
  dropping,
  total,
  onConfirm,
  onCancel,
}: {
  slot: TimeSlot;
  dropping: readonly Station[];
  total: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const questionRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    questionRef.current?.scrollIntoView?.({ block: "nearest" });
    questionRef.current?.focus();
  }, []);
  const names = dropping.map((station) => station.name).join("·");
  const remaining = total - dropping.length;
  const shortBy = MIN_CANDIDATES - remaining;
  // 묻는 동안 빠질 후보를 모두 뺐으면 바꿔도 빠지는 후보가 없다고 말한다.
  const question =
    dropping.length === 0
      ? `이제 ${slotLabel(slot)}으로 바꿔도 빠지는 후보가 없어요. 바꿀까요?`
      : `${slotLabel(slot)}에는 ${withJosa(names, "이/가")} 시간표 준비 중이라 후보에서 빠져요. 바꿀까요?${
          shortBy > 0 ? ` 남는 후보가 ${remaining}곳이라 ${shortBy}곳을 더 골라야 방을 만들 수 있어요.` : ""
        }`;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rule-strong bg-surface p-3">
      <p ref={questionRef} tabIndex={-1} className="text-[14px] text-ink">
        {question}
      </p>
      <Button type="button" onClick={onConfirm} className="h-11 px-3 text-[14px] font-bold">
        바꾸기
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel} className="h-11 px-3 text-[14px]">
        취소
      </Button>
    </div>
  );
}
