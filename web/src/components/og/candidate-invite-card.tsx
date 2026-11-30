import { OG_COLORS, OG_TEXT } from "@/lib/copy/og-text";
import { OgFrame } from "./frame";

/** 후보 이름 칩의 글자 크기. 이름이 길거나 많으면 줄인다(두 줄 안에 들어가게). Bold 한글은 대략 글자당 0.95em. */
function chipSize(names: readonly string[]): number {
  const letters = names.reduce((sum, name) => sum + Array.from(name).length, 0);
  return Math.max(40, Math.min(72, Math.floor(1900 / (letters * 0.95 + names.length * 2.4))));
}

/**
 * 후보 비교 방이 모으는 중일 때의 링크 그림(#286 결정 8). 방장이 고른 후보 이름(만날 역, 공개 역 이름)만 그린다. 사람 이름·출발역·시간은 없다.
 */
export function CandidateInviteCard({ names }: { names: readonly string[] }) {
  const size = chipSize(names);
  return (
    <OgFrame>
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
        <div style={{ display: "flex", fontSize: 36, color: OG_COLORS.inkSoft }}>{OG_TEXT.inviteHint}</div>
      </div>
    </OgFrame>
  );
}
