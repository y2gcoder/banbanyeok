"use client";

import { useQuery } from "@tanstack/react-query";
import { ShareActions } from "@/components/share/share-actions";
import type { Room } from "@/lib/api/types";
import { withJosa } from "@/lib/display/korean";
import { roomPreviewQueryOptions } from "@/lib/room/queries";
import { INVITE_COPY, type RoomInvite, roomKakaoMessage, roomShareCopy, type ShareStage } from "@/lib/room/share-copy";
import { roomShareLink } from "@/lib/room/share-link";
import { cn } from "@/lib/utils";

const SENT_STAYS = "이미 보낸 미리보기는 나중에 바뀌지 않아요.";

/** 링크를 보낼 때 미리보기에 무엇이 보이는지. 카톡이 한 번 만든 미리보기는 고칠 수 없다는 것도 함께 알린다(#51). */
const HINTS: Record<Exclude<ShareStage, "collecting">, string> = {
  result: "카톡 미리보기에 지금 1위 역과 각자 시간이 보여요. 이미 보낸 미리보기는 나중에 바뀌지 않아요.",
  decided: "카톡 미리보기에 정한 역과 각자 시간이 보여요. 이미 보낸 미리보기는 나중에 바뀌지 않아요.",
};

/** 뽑기 방에서 뽑은 뒤의 결과 단계(#172): 카톡 미리보기에는 결과를 숨기고 이름만 보인다. */
const DRAW_TEASER_HINT =
  "카톡 미리보기에는 사다리 결과(누구 쪽인지, 1위 역, 각자 시간)를 숨기고 이름만 보여요. 받은 사람은 방에서 결과를 봐요. 이미 보낸 미리보기는 나중에 바뀌지 않아요.";

/**
 * 방장이 대신 넣은 칸이 있는 방(#227): 미리보기 그림·글과 공유 문구에 이름·출발역·각자 시간을 넣지 않는다(`roomShareCopy`).
 * 뽑기 전후에는 역도 넣지 않고, 정한 역은 역과 약속만 넣는다.
 */
const ENTERED_BY_HOST_HINTS: Record<Exclude<ShareStage, "collecting">, string> = {
  result:
    "카톡 미리보기에는 이름, 출발역, 각자 시간과 1위 역·사다리 결과를 넣지 않고 방에서 확인하라고만 보여요. 이미 보낸 미리보기는 나중에 바뀌지 않아요.",
  decided:
    "카톡 미리보기에는 정한 역과 약속만 보이고 이름, 출발역, 각자 시간은 넣지 않아요. 이미 보낸 미리보기는 나중에 바뀌지 않아요.",
};

/**
 * 모으는 중에 실제로 보낼 미리보기(#292)에 실리는 것. 미리보기 응답 전이거나 받지 못했으면 번호 없는 링크라 방 내용 없는 기본 초대다.
 */
function collectingHint(invite: RoomInvite | undefined): string {
  const shown = invite
    ? [
        invite.candidates ? "고른 후보 역 이름" : null,
        invite.when ? "약속 날짜" : null,
        invite.entered > 0 ? "출발역을 넣은 인원" : null,
        invite.canJoin ? null : "새로 들어올 수 없다는 안내",
      ].filter((item) => item !== null)
    : [];
  const what =
    shown.length === 0
      ? "카톡 미리보기에는 방 내용 없이 초대 문구만 보여요."
      : `카톡 미리보기에 ${withJosa(shown.join(", "), "이/가")} 보여요.`;
  return `${what} ${SENT_STAYS}`;
}

/**
 * 방 화면의 공유 칸(하나). 링크와 문구는 같은 미리보기(`roomShareCopy`)에서 나온다: 링크의 번호는 그 미리보기를 만든 방의 번호다.
 * 미리보기는 방의 공유 번호가 바뀔 때 미리 받아 둔다(버튼을 누른 뒤 네트워크를 기다리면 iOS가 공유 시트를 열어 주지 않는다).
 * 화면의 방과 번호가 같은 미리보기만 쓰고, 못 받았거나 받는 중이거나 번호가 다르면 번호 없는 링크와 초대 문구(서로 맞는 한 쌍)를 쓴다.
 * 카카오톡 공유 메시지도 같은 미리보기에서 만든다.
 */
export function RoomShareSection({ roomId, room }: { roomId: string; room: Room }) {
  const query = useQuery(roomPreviewQueryOptions(roomId, room.shareVersion));
  const preview = query.data?.room.shareVersion === room.shareVersion ? query.data : undefined;
  const copy = preview ? roomShareCopy(preview) : INVITE_COPY;
  const path = roomShareLink(roomId, preview?.room.shareVersion);
  const alone = room.participants.length < 2;
  const intro = alone
    ? room.candidates
      ? "친구가 링크로 들어와 자기 출발역을 넣으면 여기에 나타나요."
      : "친구가 링크로 들어와 자기 출발역을 넣으면 여기에 나타나요. 두 명 이상 모이면 결과를 볼 수 있어요."
    : null;
  const about =
    copy.stage === "collecting"
      ? collectingHint(copy.invite)
      : preview?.room.enteredByHost === true
        ? ENTERED_BY_HOST_HINTS[copy.stage]
        : copy.card?.teaser
          ? DRAW_TEASER_HINT
          : HINTS[copy.stage];
  const hint = intro ? `${intro} ${about}` : about;

  return (
    <section
      aria-labelledby="share-title"
      className={cn(
        "flex flex-col gap-3 rounded-2xl bg-surface p-5",
        alone ? "border-2 border-ink" : "border border-rule",
      )}
    >
      <h2 id="share-title" className="text-[18px] font-extrabold text-ink">
        {alone ? "친구에게 링크를 보내 주세요" : "링크 다시 보내기"}
      </h2>
      <p className="text-[14px] text-ink-soft">{hint}</p>
      <ShareActions
        path={path}
        title={copy.message.title}
        text={copy.message.text}
        button={copy.message.button}
        linkType="room"
        room={{ roomId, roomHash: room.roomHash, stage: copy.stage }}
        kakao={roomKakaoMessage(roomId, preview)}
      />
    </section>
  );
}
