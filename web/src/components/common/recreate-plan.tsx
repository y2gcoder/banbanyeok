"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { isRoomGone } from "@/lib/room/errors";
import { roomQueryOptions } from "@/lib/room/queries";
import { parseRecreate, planFromRoom, planFromSettings, type RecreatePlan, type RoomPlan } from "@/lib/room/recreate";
import { takeRoomSettings } from "@/lib/room/recreate-settings";
import { loadRoomRecord } from "@/lib/room/tokens";

export type RecreateState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; plan: RecreatePlan }
  | { status: "failed" };

/**
 * 홈 주소가 `/?recreate=<방 ID>`면 지난 방으로 입력을 채울 계획을 만든다. 방 화면에서 왔으면 같은 탭의 방 응답(쿼리 캐시)을 그대로 쓰고,
 * 없으면 방 ID로 다시 조회한다. 방이 없다는 답(만료·삭제)이면 이 기기에 남긴 설정으로 채운다.
 */
export function useRecreatePlan(): RecreateState {
  const queryClient = useQueryClient();
  const [state, setState] = useState<RecreateState>({ status: "none" });

  useEffect(() => {
    const roomId = parseRecreate(window.location.search);
    if (!roomId) return;
    const record = loadRoomRecord(roomId);
    // 이 기기가 만든 방(방장 기록이나 남긴 설정)만 채운다. 주소만 아는 기기에 방장의 이름·출발역을 '내 칸'으로 채우지 않는다.
    const settings = takeRoomSettings(roomId);
    if (!record?.hostToken && !settings) return;
    let active = true;
    setState({ status: "loading" });
    const token = record?.participantToken ?? record?.hostToken ?? null;
    const options = roomQueryOptions(roomId, token, record?.participantId ?? null);
    const settle = (next: RecreateState) => {
      if (active) setState(next);
    };
    queryClient
      .fetchQuery({ ...options, staleTime: Number.POSITIVE_INFINITY })
      .then((room) => settle({ status: "ready", plan: planFromRoom(room, settings, record?.expectedCount ?? null) }))
      .catch((error: unknown) => {
        if (settings && isRoomGone(error)) settle({ status: "ready", plan: planFromSettings(settings) });
        else settle({ status: "failed" });
      });
    return () => {
      active = false;
    };
  }, [queryClient]);

  return state;
}

const RoomPlanContext = createContext<RoomPlan | null>(null);

/** 홈이 '각자 입력' 폼(components/room)에 지난 방의 계획을 건넨다. 홈과 방 화면은 서로 import하지 않으므로 컨텍스트로 넘긴다. */
export function RoomPlanProvider({ plan, children }: { plan: RoomPlan | null; children: ReactNode }) {
  return <RoomPlanContext value={plan}>{children}</RoomPlanContext>;
}

export const useRoomPlan = () => useContext(RoomPlanContext);
