"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getRoom } from "@/lib/api/rooms";
import type { Room } from "@/lib/api/types";
import { isClientError, isRoomGone } from "@/lib/room/errors";
import { normalizeRoomId } from "@/lib/room/id";
import {
  type CandidatePlan,
  parseRecreate,
  planFromRoom,
  planFromSettings,
  type RecreatePlan,
  type RoomPlan,
} from "@/lib/room/recreate";
import { peekRoomSettings, takeRoomSettings } from "@/lib/room/recreate-settings";
import { loadRoomRecord } from "@/lib/room/tokens";

/** 적용한 계획. 같은 계획을 다시 적용해도 폼이 알도록 적용할 때마다 새 객체다. */
export type Applied<P extends RecreatePlan = RecreatePlan> = { plan: P };

/**
 * '이 모임 다시 만들기'로 연 홈의 상태. 계획은 한 번에 전부 적용하거나 전혀 적용하지 않는다(칸별로 섞지 않는다).
 * - loading: 방을 다시 조회하는 중. 방 만들기를 잠근다.
 * - applied: 계획을 폼에 적용했다.
 * - offered: 응답 전에 사용자가 입력해서 자동으로 적용하지 않았다. 버튼을 누르면 적용한다.
 */
export type RecreateState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "applied"; applied: Applied }
  | { status: "offered"; plan: RecreatePlan }
  | { status: "failed" };

/**
 * 방 화면에서 누른 순간 같은 탭 메모리에 넘기는 방 응답. 주소·저장소에 싣지 않고, 홈이 한 번 읽고 지운다.
 * `room`이 null이면 사라진 방이라 기기 설정으로 채운다. 새 탭·새로고침에는 남지 않으므로 그때는 다시 조회한다.
 */
let handoff: { roomId: string; room: Room | null } | null = null;

export function handOffRoom(roomId: string, room: Room | null): void {
  handoff = { roomId: normalizeRoomId(roomId), room };
}

function planFromHandoff(): RecreatePlan | null {
  if (!handoff) return null;
  const { roomId, room } = handoff;
  const settings = peekRoomSettings(roomId);
  if (!room) return settings ? planFromSettings(settings) : null;
  return planFromRoom(room, settings, loadRoomRecord(roomId)?.expectedCount ?? null);
}

/**
 * 첫 렌더의 상태. 넘겨받은 방 응답이 있으면(같은 탭) 네트워크를 기다리지 않고 바로 적용한다. 서버 렌더와 첫 수화에는 없다.
 * 클라이언트 이동의 첫 렌더에서는 `window.location`이 아직 이전 화면의 주소라 읽지 않는다. 주소와 맞는지는 효과에서 확인한다.
 */
function initialState(): RecreateState {
  const plan = typeof window === "undefined" ? null : planFromHandoff();
  return plan ? { status: "applied", applied: { plan } } : { status: "none" };
}

/** 다시 조회의 전체 대기 한도. 넘거나 연결이 끊기면 실패로 알리고 방 만들기 잠금을 푼다. */
const RECREATE_FETCH_LIMIT_MS = 10_000;

/** 재시도 전 대기와, 재시도에 남겨 둘 최소 시간. 남은 시간이 둘을 합친 것보다 적으면 다시 시도하지 않는다. */
const RETRY_DELAY_MS = 1000;
const RETRY_BUDGET_MS = 2000;

/**
 * 지난 방을 직접 다시 받는다. 일반 방 캐시는 쓰지 않는다(지워진 방의 옛 응답으로 채우지 않게). React Query는 오프라인이면 요청을 멈춰
 * 두므로 쓰지 않는다. 서버 오류·연결 실패만, 한도([deadlineAt])까지 시간이 넉넉할 때 한 번 다시 시도한다.
 */
async function fetchRoomWithin(
  roomId: string,
  token: string | null,
  signal: AbortSignal,
  deadlineAt: number,
): Promise<Room> {
  try {
    return await getRoom(roomId, token, { signal });
  } catch (error) {
    if (isClientError(error) || signal.aborted) throw error;
    if (deadlineAt - Date.now() < RETRY_DELAY_MS + RETRY_BUDGET_MS) throw error;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return getRoom(roomId, token, { signal });
  }
}

/**
 * 홈 주소가 `/?recreate=<방 ID>`면 지난 방으로 입력을 채운다. 같은 탭에서 넘겨받은 응답이 없으면 방 ID로 다시 조회하고, 404면 기기
 * 설정으로 채운다. 응답 전에 사용자가 한 칸이라도 입력했으면(`markInput`) 자동으로 적용하지 않고 `offered`로 둔다.
 */
export function useRecreatePlan() {
  const [state, setState] = useState<RecreateState>(initialState);
  const typed = useRef(false);
  // 뒤로가기 캐시에서 돌아왔을 때 입력을 지우지 않고 다시 조회만 한다(`refetch`).
  const [fetchSeq, setFetchSeq] = useState(0);

  useEffect(() => {
    const roomId = parseRecreate(window.location.search);
    // 같은 탭 전달 값은 첫 조회에서만 본다. 다시 조회(`refetch`)는 늘 실제 응답을 받는다.
    const handed = fetchSeq === 0 ? handoff : null;
    handoff = null;
    if (handed) {
      if (handed.roomId === roomId) {
        takeRoomSettings(roomId);
        return;
      }
      setState({ status: "none" });
    }
    if (!roomId) return;
    const record = loadRoomRecord(roomId);
    // 이 기기가 만든 방(방장 기록이나 남긴 설정)만 채운다. 주소만 아는 기기에 방장의 이름·출발역을 '내 칸'으로 채우지 않는다.
    const settings = takeRoomSettings(roomId);
    if (!record?.hostToken && !settings) return;
    let active = true;
    const controller = new AbortController();
    const deadlineAt = Date.now() + RECREATE_FETCH_LIMIT_MS;
    setState({ status: "loading" });
    const settle = (plan: RecreatePlan | null) => {
      if (!active) return;
      active = false;
      clearTimeout(deadline);
      controller.abort();
      if (!plan) setState({ status: "failed" });
      else if (typed.current) setState({ status: "offered", plan });
      else setState({ status: "applied", applied: { plan } });
    };
    // 한도에 닿으면 재시도 대기 중이어도 그 자리에서 실패로 끝내고 잠금을 푼다.
    const deadline = setTimeout(() => settle(null), RECREATE_FETCH_LIMIT_MS);
    const token = record?.participantToken ?? record?.hostToken ?? null;
    fetchRoomWithin(roomId, token, controller.signal, deadlineAt)
      .then((room) => settle(planFromRoom(room, settings, record?.expectedCount ?? null)))
      .catch((error: unknown) => settle(settings && isRoomGone(error) ? planFromSettings(settings) : null));
    return () => {
      active = false;
      clearTimeout(deadline);
      controller.abort();
    };
  }, [fetchSeq]);

  const markInput = useCallback(() => {
    typed.current = true;
  }, []);
  const applyOffered = useCallback(() => {
    setState((current) =>
      current.status === "offered" ? { status: "applied", applied: { plan: current.plan } } : current,
    );
  }, []);

  const refetch = useCallback(() => setFetchSeq((current) => current + 1), []);
  const hasInput = useCallback(() => typed.current, []);

  return { state, markInput, applyOffered, refetch, hasInput };
}

export function appliedOf<K extends RecreatePlan["kind"]>(
  state: RecreateState,
  kind: K,
): Applied<Extract<RecreatePlan, { kind: K }>> | null {
  if (state.status !== "applied" || state.applied.plan.kind !== kind) return null;
  return state.applied as Applied<Extract<RecreatePlan, { kind: K }>>;
}

type RoomPlanValue = {
  /** '각자 입력' 패널은 `room` 계획, '후보 비교' 패널은 `candidate` 계획을 받는다. */
  applied: Applied<RoomPlan> | Applied<CandidatePlan> | null;
  /** 방을 다시 조회하는 동안 방 만들기를 잠근다. */
  locked: boolean;
  /** 잠근 이유를 적은 요소의 id. 역 목록이 열려 나머지가 가려져도 입력 칸의 설명으로 읽히게 한다. */
  lockNoteId: string | undefined;
  /** 수화 전에 브라우저가 받은 입력도 '입력함'이다(#268). */
  markInput: () => void;
};

const RoomPlanContext = createContext<RoomPlanValue>({
  applied: null,
  locked: false,
  lockNoteId: undefined,
  markInput: () => {},
});

/** 홈이 '각자 입력'·'후보 비교' 폼(components/room)에 계획을 건넨다. 홈과 방 화면은 서로 import하지 않으므로 컨텍스트로 넘긴다. */
export function RoomPlanProvider({ value, children }: { value: RoomPlanValue; children: ReactNode }) {
  return <RoomPlanContext value={value}>{children}</RoomPlanContext>;
}

export const useRoomPlan = () => useContext(RoomPlanContext);
