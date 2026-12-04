import { OG_COLORS, OG_TEXT } from "@/lib/copy/og-text";
import { MAX_PEOPLE } from "@/lib/link/codec";
import { enteredText, type RoomInvite } from "@/lib/room/share-copy";
import { OgFrame, personHex } from "./frame";

/** 후보 이름 칩의 글자 크기. 이름이 길거나 많으면 줄인다(두 줄 안에 들어가게). Bold 한글은 대략 글자당 0.95em. */
function chipSize(names: readonly string[]): number {
  const letters = names.reduce((sum, name) => sum + Array.from(name).length, 0);
  return Math.max(40, Math.min(72, Math.floor(1900 / (letters * 0.95 + names.length * 2.4))));
}

/**
 * 자리 점과 "2명이 출발역을 넣었어요". 넣은 사람은 사람 색으로 채우고, 들어올 수 있으면 남은 자리를 빈 점으로 그린다(들어올 수 없는 방은
 * 빈 자리를 그리지 않고, 아무도 없으면 줄 전체를 그리지 않는다). 이름·출발역은 없다.
 */
function Seats({ invite, size }: { invite: RoomInvite; size: number }) {
  if (invite.entered === 0 && !invite.canJoin) return null;
  const empty = invite.canJoin ? Math.max(0, MAX_PEOPLE - invite.entered) : 0;
  const seats = Array.from({ length: invite.entered + empty }, (_, index) => ({
    id: `seat-${index}`,
    color: index < invite.entered ? personHex(index) : null,
  }));
  const dot = size * 0.9;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.4 }}>
      <div style={{ display: "flex", gap: dot * 0.3 }}>
        {seats.map((seat) => (
          <div
            key={seat.id}
            style={{
              display: "flex",
              width: dot,
              height: dot,
              borderRadius: dot,
              border: `${Math.round(dot / 6)}px solid ${seat.color ?? OG_COLORS.rule}`,
              backgroundColor: seat.color ?? OG_COLORS.surface,
            }}
          />
        ))}
      </div>
      <div style={{ display: "flex", fontSize: size }}>
        {invite.entered > 0 ? enteredText(invite.entered) : OG_TEXT.inviteFirst}
      </div>
    </div>
  );
}

/** 후보 비교 방(#286 결정 8): 후보 이름 칩과 질문. 약속·인원이 있거나 들어올 수 없으면 아래 안내 줄 자리에 그것을 그린다. */
function CandidateInvite({ invite, names }: { invite: RoomInvite; names: readonly string[] }) {
  const size = chipSize(names);
  const status = invite.when !== null || invite.entered > 0 || !invite.canJoin;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", gap: 26 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
        {names.map((name) => (
          <div
            key={name}
            style={{
              display: "flex",
              fontSize: size,
              lineHeight: 1.1,
              letterSpacing: -2,
              padding: "10px 26px",
              borderRadius: 999,
              border: `6px solid ${OG_COLORS.ink}`,
              backgroundColor: OG_COLORS.surface,
            }}
          >
            {name}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", fontSize: 76, letterSpacing: -2 }}>{OG_TEXT.inviteQuestion}</div>
      {status ? (
        <div style={{ display: "flex", alignItems: "center", gap: 24, fontSize: 36, color: OG_COLORS.inkSoft }}>
          {invite.when ? <span>{`${invite.when}${OG_TEXT.inviteWhenSuffix}`}</span> : null}
          <Seats invite={invite} size={36} />
        </div>
      ) : (
        <div style={{ display: "flex", fontSize: 36, color: OG_COLORS.inkSoft }}>{OG_TEXT.inviteHint}</div>
      )}
      {invite.canJoin ? null : (
        <div style={{ display: "flex", fontSize: 36, color: OG_COLORS.inkSoft }}>{OG_TEXT.inviteClosed}</div>
      )}
    </div>
  );
}

/** 모으는 중의 초대(#292): 약속 줄, "어디서 만날까요?", 자리 줄, 맨 아래 안내. */
function PlainInvite({ invite }: { invite: RoomInvite }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", gap: 24 }}>
      {invite.when ? (
        <div style={{ display: "flex", fontSize: 56, letterSpacing: -1, color: OG_COLORS.inkSoft }}>{invite.when}</div>
      ) : null}
      <div style={{ display: "flex", fontSize: 104, lineHeight: 1.1, letterSpacing: -3 }}>{OG_TEXT.inviteWhere}</div>
      <Seats invite={invite} size={44} />
      <div style={{ display: "flex", fontSize: 36, color: OG_COLORS.inkSoft }}>
        {invite.canJoin ? OG_TEXT.invitePlainHint : OG_TEXT.inviteClosed}
      </div>
    </div>
  );
}

/**
 * 모으는 중의 링크 그림. 미리보기 응답에 있는 값(후보 이름, 약속, 넣은 인원, 들어올 수 있는지)만 그린다. 사람 이름·출발역·시간은 없다.
 */
export function InviteCard({ invite }: { invite: RoomInvite }) {
  return (
    <OgFrame>
      {invite.candidates ? (
        <CandidateInvite invite={invite} names={invite.candidates} />
      ) : (
        <PlainInvite invite={invite} />
      )}
    </OgFrame>
  );
}
