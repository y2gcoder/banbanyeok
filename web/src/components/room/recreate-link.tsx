import { RotateCcwIcon } from "lucide-react";
import Link from "next/link";
import { recreateHref } from "@/lib/room/recreate";
import { cn } from "@/lib/utils";

/** '이 모임 다시 만들기'(#272). 이 기기가 그 방을 만들었을 때만 그린다. 주소에는 방 ID만 실린다. */
export function RecreateLink({ roomId, primary = false }: { roomId: string; primary?: boolean }) {
  return (
    <Link
      href={recreateHref(roomId)}
      className={cn(
        "inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-[16px] font-bold",
        primary ? "bg-primary text-primary-foreground" : "border border-rule-strong bg-surface text-ink",
      )}
    >
      <RotateCcwIcon className="size-4" aria-hidden="true" />이 모임 다시 만들기
    </Link>
  );
}
