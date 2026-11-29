"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Room } from "@/lib/api/types";
import { isRoomGone } from "@/lib/room/errors";
import { normalizeRoomId } from "@/lib/room/id";
import { roomQueryOptions } from "@/lib/room/queries";
import { parseRecreate, planFromRoom, planFromSettings, type RecreatePlan, type RoomPlan } from "@/lib/room/recreate";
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

/**
 * 홈 주소가 `/?recreate=<방 ID>`면 지난 방으로 입력을 채운다. 같은 탭에서 넘겨받은 응답이 없으면 방 ID로 다시 조회하고, 404면 기기
 * 설정으로 채운다. 응답 전에 사용자가 한 칸이라도 입력했으면(`markInput`) 자동으로 적용하지 않고 `offered`로 둔다.
 */
export function useRecreatePlan() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<RecreateState>(initialState);
  const typed = useRef(false);

  useEffect(() => {
    const roomId = parseRecreate(window.location.search);
    const handed = handoff;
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
    setState({ status: "loading" });
    const settle = (plan: RecreatePlan | null) => {
      if (!active) return;
      if (!plan) setState({ status: "failed" });
      else if (typed.current) setState({ status: "offered", plan });
      else setState({ status: "applied", applied: { plan } });
    };
    const token = record?.participantToken ?? record?.hostToken ?? null;
    queryClient
      .fetchQuery({
        ...roomQueryOptions(roomId, token, record?.participantId ?? null),
        staleTime: Number.POSITIVE_INFINITY,
      })
      .then((room) => settle(planFromRoom(room, settings, record?.expectedCount ?? null)))
      .catch((error: unknown) => settle(settings && isRoomGone(error) ? planFromSettings(settings) : null));
    return () => {
      active = false;
    };
  }, [queryClient]);

  const markInput = useCallback(() => {
    typed.current = true;
  }, []);
  const applyOffered = useCallback(() => {
    setState((current) =>
      current.status === "offered" ? { status: "applied", applied: { plan: current.plan } } : current,
    );
  }, []);

  return { state, markInput, applyOffered };
}

export function appliedOf<K extends RecreatePlan["kind"]>(
  state: RecreateState,
  kind: K,
): Applied<Extract<RecreatePlan, { kind: K }>> | null {
  if (state.status !== "applied" || state.applied.plan.kind !== kind) return null;
  return state.applied as Applied<Extract<RecreatePlan, { kind: K }>>;
}

type RoomPlanValue = {
  applied: Applied<RoomPlan> | null;
  /** 방을 다시 조회하는 동안 방 만들기를 잠근다. */
  locked: boolean;
  /** 수화 전에 브라우저가 받은 입력도 '입력함'이다(#268). */
  markInput: () => void;
};

const RoomPlanContext = createContext<RoomPlanValue>({ applied: null, locked: false, markInput: () => {} });

/** 홈이 '각자 입력' 폼(components/room)에 계획을 건넨다. 홈과 방 화면은 서로 import하지 않으므로 컨텍스트로 넘긴다. */
export function RoomPlanProvider({ value, children }: { value: RoomPlanValue; children: ReactNode }) {
  return <RoomPlanContext value={value}>{children}</RoomPlanContext>;
}

export const useRoomPlan = () => useContext(RoomPlanContext);
