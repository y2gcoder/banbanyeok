"use client";

import { useQueries } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getRoom } from "@/lib/api/rooms";
import type { Room } from "@/lib/api/types";
import { candidateCountText } from "@/lib/room/candidates";
import { isRoomGone } from "@/lib/room/errors";
import { roomPath } from "@/lib/room/id";
import { hostedRoomIds, loadRoomRecord, ROOM_KEY_PREFIX, removeRoomRecord } from "@/lib/room/tokens";

const date = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" });
const dateAndTime = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Seoul",
});

/** 후보 비교 방(#286)은 "후보 3곳 비교 · "를 앞에 붙인다. */
function roomStatus(room: Room): string {
  const prefix = room.candidates ? `${candidateCountText(room.candidates.length)} 비교 · ` : "";
  if (room.decision) return `${prefix}만날 역 ${room.decision.stationName}`;
  if (room.locked) return `${prefix}참여 마감`;
  return prefix + (room.participants.length < 2 ? "출발역 모으는 중" : `${room.participants.length}명 참여`);
}

async function getHostedRoom(roomId: string, signal: AbortSignal) {
  const hostToken = loadRoomRecord(roomId)?.hostToken;
  if (!hostToken) return null;
  try {
    const room = await getRoom(roomId, null, { signal });
    return { roomId, createdAt: room.createdAt, expiresAt: room.expiresAt, status: roomStatus(room) };
  } catch (error) {
    if (signal.aborted) throw error;
    // 일시적으로 확인할 수 없는 방은 이 기기가 아는 링크를 남긴다.
    if (!isRoomGone(error)) return { roomId, createdAt: undefined, expiresAt: undefined, status: null };
    // 방의 존재 여부는 토큰과 무관하다. 요청 중 다른 탭이 바꾼 방장 기록은 남긴다.
    if (loadRoomRecord(roomId)?.hostToken === hostToken) removeRoomRecord(roomId);
    return null;
  }
}

export function MyRooms() {
  const [ids, setIds] = useState<string[]>([]);
  const [retryAnnouncement, setRetryAnnouncement] = useState("");
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const refresh = () => setIds(hostedRoomIds());
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(ROOM_KEY_PREFIX)) refresh();
    };
    refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);

  const queries = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["hosted-room", id] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => getHostedRoom(id, signal),
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
    })),
  });
  const rooms = queries
    .flatMap(({ data, isSuccess }) => (isSuccess && data ? [data] : []))
    .sort(
      (a, b) =>
        (Date.parse(b.createdAt ?? "") || 0) - (Date.parse(a.createdAt ?? "") || 0) || a.roomId.localeCompare(b.roomId),
    );
  const failed = queries.filter((query) => query.data?.status === null);
  const retrying = failed.some((query) => query.isFetching);
  const loading = queries.some((query) => query.isPending);

  async function retryRooms() {
    setRetryAnnouncement("방 정보를 다시 불러오는 중이에요.");
    const results = await Promise.all(failed.map((query) => query.refetch()));
    setRetryAnnouncement(
      results.some((result) => result.data?.status === null)
        ? "일부 방 정보를 다시 불러오지 못했어요."
        : "방 정보를 다시 불러왔어요.",
    );
  }

  return (
    <>
      <p role="status" className="sr-only">
        {retryAnnouncement}
      </p>
      {(rooms.length > 0 || loading) && (
        <section
          aria-labelledby="my-rooms-title"
          className="min-w-0 rounded-2xl border border-rule-strong bg-surface p-4 wide:p-5"
        >
          <h2 ref={titleRef} id="my-rooms-title" tabIndex={-1} className="text-base font-bold text-ink">
            이 기기에서 만든 방
          </h2>
          {rooms.length > 0 && (
            <ul className="mt-2 divide-y divide-rule">
              {rooms.map(({ roomId, createdAt, expiresAt, status }) => (
                <li key={roomId}>
                  <Link
                    href={roomPath(roomId)}
                    prefetch={false}
                    className="flex min-h-12 items-center justify-between gap-2 rounded-lg px-2 py-2.5 text-ink hover:bg-platform focus-visible:-outline-offset-2"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-bold">
                        {createdAt ? (
                          <>
                            <time dateTime={createdAt}>{dateAndTime.format(new Date(createdAt))}</time>에 만든 방
                          </>
                        ) : (
                          `방 ${roomId}`
                        )}
                      </span>
                      <span className="text-sm text-ink-soft">
                        {status ?? "방 정보를 불러오지 못했어요."}
                        {expiresAt && (
                          <>
                            {" "}
                            · <time dateTime={expiresAt}>{date.format(new Date(expiresAt))}</time> 만료
                          </>
                        )}
                      </span>
                      {createdAt && <span className="text-xs text-ink-soft">방 {roomId}</span>}
                    </div>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {loading && <p className="mt-2 text-sm text-ink-soft">방 정보를 불러오는 중이에요.</p>}
          {failed.length > 0 && (
            <button
              type="button"
              className="min-h-11 rounded-sm text-sm font-bold text-ink underline underline-offset-4"
              disabled={retrying}
              onClick={(event) => {
                // 재시도 버튼이 비활성화되거나 사라져도 목록에 포커스를 남긴다.
                if (document.activeElement === event.currentTarget) titleRef.current?.focus();
                void retryRooms();
              }}
            >
              {retrying ? "다시 불러오는 중…" : "다시 불러오기"}
            </button>
          )}
        </section>
      )}
    </>
  );
}
