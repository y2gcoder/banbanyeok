"use client";

import { RotateCcwIcon } from "lucide-react";
import Link from "next/link";
import { handOffRoom } from "@/components/common/recreate-plan";
import type { Room } from "@/lib/api/types";
import { recreateHref } from "@/lib/room/recreate";
import { cn } from "@/lib/utils";

/**
 * '이 모임 다시 만들기'(#272). 이 기기가 그 방을 만들었을 때만 그린다. 주소에는 방 ID만 싣고, 이미 받은 방 응답은 누르는 순간 같은 탭
 * 메모리로 홈에 넘긴다(사라진 방이면 [room]이 null).
 */
export function RecreateLink({
  roomId,
  room,
  primary = false,
}: {
  roomId: string;
  room: Room | null;
  primary?: boolean;
}) {
  return (
    <Link
      href={recreateHref(roomId)}
      onClick={(event) => {
        // 새 탭으로 여는 클릭은 이 탭 메모리를 쓰지 않는다(새 탭은 다시 조회한다).
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        handOffRoom(roomId, room);
      }}
      className={cn(
        "inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-[16px] font-bold",
        primary ? "bg-primary text-primary-foreground" : "border border-rule-strong bg-surface text-ink",
      )}
    >
      <RotateCcwIcon className="size-4" aria-hidden="true" />이 모임 다시 만들기
    </Link>
  );
}
