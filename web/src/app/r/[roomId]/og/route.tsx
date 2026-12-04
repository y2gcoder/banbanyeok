import { InviteCard } from "@/components/og/invite-card";
import { ogImageResponse } from "@/components/og/og-response";
import { SharedCard } from "@/components/og/shared-card";
import { isRoomId, normalizeRoomId } from "@/lib/room/id";
import {
  INVITE_IMAGE_DATA_VERSION,
  ROOM_PREVIEW_LAST_TRAIN,
  roomPreviewImagePath,
  roomShareCopy,
} from "@/lib/room/share-copy";
import { parseDataVersion, parseShareVersion, SHARE_VERSION_PARAM } from "@/lib/room/share-link";
import { loadRoomPreview } from "@/lib/seo/room-preview";

// 방 링크별 미리보기 그림. 방 상태마다 달라 요청 때 그린다.
export const dynamic = "force-dynamic";

/**
 * `sv`(공유 번호)와 `dv`(데이터 버전)가 둘 다 지금 값과 같을 때만 방 카드를 그리고 하루 캐시한다. 주소의 번호와 다른 내용을 그 주소로
 * 캐시하지 않으려는 규칙이다: 오래된 번호·다른 데이터 버전·서버 실패는 사이트 기본 그림(짧은 캐시)이다. 모으는 중은 `dv`가
 * `INVITE_IMAGE_DATA_VERSION`일 때만 초대 그림(#292)을 그린다(이 단계 응답에는 데이터 버전이 없고, 그리는 인원·약속·잠금은 `sv`가 가른다).
 * 주소의 `iv`(그림 버전, `roomImagePath`)는 읽지 않는다: 그리는 코드가 바뀌었을 때 주소를 달리해 캐시를 비켜 가는 값일 뿐이다.
 * 다만 하루 캐시는 지금 방의 정규 그림 주소(`roomPreviewImagePath`)로 온 요청만 한다. 옛 `iv`·`pv`나 덧붙은 쿼리로 온 요청도 같은 그림을
 * 받지만 1분만 캐시해, 전체 주소를 키로 쓰는 공유 캐시에 하루짜리 항목이 주소마다 늘지 않게 한다.
 * 서버가 막 떠서 막차 표를 아직 읽는 중이면(`lastTrainPending`) 막차 줄 없는 카드를 짧게만 캐시한다(`/s/og`와 같은 규칙, #102).
 */
export async function GET(request: Request, { params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const url = new URL(request.url);
  const search = url.searchParams;
  const sv = parseShareVersion(search.get(SHARE_VERSION_PARAM));
  const dv = parseDataVersion(search);
  return ogImageResponse(async (signal) => {
    if (sv === null || dv === null || !isRoomId(roomId)) return null;
    const preview = await loadRoomPreview(normalizeRoomId(roomId), signal);
    if (!preview || preview.room.shareVersion !== sv) return null;
    const nonCanonical = `${url.pathname}${url.search}` !== roomPreviewImagePath(roomId, preview);
    if (preview.stage === "collecting") {
      const invite = dv === INVITE_IMAGE_DATA_VERSION ? roomShareCopy(preview).invite : undefined;
      return invite ? { element: <InviteCard invite={invite} />, provisional: nonCanonical } : null;
    }
    if (preview.dataVersion !== dv) return null;
    const card = roomShareCopy(preview).card;
    if (!card) return null;
    const provisional = ROOM_PREVIEW_LAST_TRAIN && preview.lastTrainPending === true;
    return { element: <SharedCard data={card} />, provisional: provisional || nonCanonical };
  });
}
