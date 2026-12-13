/** 브라우저 쪽 보조 판단: 추적 신호 존중, 첫 방문 여부, 유입 경로 분류. 분석이 켜져 있을 때만 호출한다. */
import { ROOM_KEY_PREFIX } from "@/lib/room/tokens";
import type { EventProperties } from "./events.gen";

type ReferrerKind = EventProperties["link_opened"]["referrer_kind"];

const SEEN_KEY = "bby.analytics.seen";

const SEARCH_HOSTS = /(^|\.)(google\.[a-z.]+|search\.naver\.com|search\.daum\.net|bing\.com|duckduckgo\.com)$/;
const KAKAO_HOSTS = /(^|\.)kakao(talk)?\.com$/;

/**
 * 유입 경로 분류. 리퍼러 원문은 보내지 않고 이 분류만 보낸다.
 * 카카오톡 인앱 브라우저는 리퍼러가 비는 경우가 많아 사용자 에이전트도 본다.
 */
export function referrerKind(referrer: string, userAgent: string, ownHost: string): ReferrerKind {
  if (/KAKAOTALK/i.test(userAgent)) return "kakao";
  if (!referrer) return "direct";
  let host: string;
  try {
    host = new URL(referrer).hostname;
  } catch {
    return "other";
  }
  if (host === ownHost) return "direct";
  if (KAKAO_HOSTS.test(host)) return "kakao";
  return SEARCH_HOSTS.test(host) ? "search" : "other";
}

/** 브라우저의 추적 거부 신호(Do Not Track, Global Privacy Control). 하나라도 켜져 있으면 분석을 끈다. */
export function trackingDeclined(): boolean {
  if (typeof navigator === "undefined") return true;
  const gpc = (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  return gpc || navigator.doNotTrack === "1";
}

let firstVisit: boolean | undefined;

/**
 * 이 브라우저의 통계 식별자(PostHog distinct_id). PostHog가 localStorage에 둔 값을 읽을 뿐 SDK를 불러오지 않는다.
 * 개인정보 처리방침의 삭제 요청에 쓰도록 /privacy에서 **화면에만** 보여 준다. 어디에도 보내지 않는다. 없으면 null.
 */
export function readAnalyticsId(): string | null {
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) ?? "";
      if (!/^ph_.+_posthog$/.test(key)) continue;
      const record: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
      const id =
        typeof record === "object" && record !== null ? (record as { distinct_id?: unknown }).distinct_id : null;
      if (typeof id === "string" && id.length > 0) return id;
    }
  } catch {
    // 읽을 수 없으면 보여 줄 것이 없다.
  }
  return null;
}

/**
 * 동의를 철회할 때 이 기기의 통계 식별자를 지운다: PostHog가 만든 `ph_*` 키(익명 ID·SDK 상태·첫 진입 주소)와 첫 방문 표시.
 * PostHog의 옵트아웃 표시(`__ph_opt_in_out_*`)는 식별자가 아니고, 남아 있어야 이미 만든 SDK 객체가 계속 꺼져 있으므로 둔다.
 * 동의 기록(`bby.analytics.consent`)도 남긴다(다시 묻지 않기 위한 선택 기록).
 */
export function clearAnalyticsStorage(): void {
  firstVisit = undefined;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
      for (const key of keys) {
        if (/^ph_/.test(key) || key === SEEN_KEY) storage.removeItem(key);
      }
    } catch {
      // 저장소를 쓸 수 없으면 지울 것도 없다.
    }
  }
}

/** 이 페이지가 열렸을 때 이 기기의 첫 통계 방문이었는지. */
export function isFirstVisit(): boolean {
  if (firstVisit !== undefined) return firstVisit;
  try {
    return window.localStorage.getItem(SEEN_KEY) === null;
  } catch {
    return false;
  }
}

/** 통계 도구가 준비된 뒤 첫 방문을 한 번 확정한다. */
export function markFirstVisit(): boolean {
  if (firstVisit !== undefined) return false;
  try {
    firstVisit = isFirstVisit();
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    firstVisit = false;
  }
  return firstVisit;
}

function parsedRecord(raw: string | null): Record<string, unknown> {
  try {
    const record: unknown = JSON.parse(raw ?? "null");
    return typeof record === "object" && record !== null ? (record as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 지금 보고 있는 방 경로 `/r/<방 ID>`의 방 ID. */
const CURRENT_ROOM = /^\/r\/([0-9a-z]{10})(?:\/|$)/i;

/**
 * 이 기기가 아는 방 ID와 방 토큰: 보고 있는 방, 저장된 방 기록(`bby.room.<방 ID>`의 방 ID와 `…Token` 값). 오류·속도 이벤트를 보내기 직전에
 * 이 값들이 메시지·스택 어디에도 남지 않게 가리는 데만 쓴다(redact.ts). 이 목록 자체는 어디에도 보내지 않는다.
 */
export function deviceSecrets(): string[] {
  const found: string[] = [];
  try {
    const current = CURRENT_ROOM.exec(window.location.pathname)?.[1];
    if (current) found.push(current);
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) ?? "";
      if (!key.startsWith(ROOM_KEY_PREFIX)) continue;
      found.push(key.slice(ROOM_KEY_PREFIX.length));
      for (const [name, value] of Object.entries(parsedRecord(window.localStorage.getItem(key)))) {
        if (name.endsWith("Token") && typeof value === "string") found.push(value);
      }
    }
  } catch {
    // 저장소를 읽을 수 없으면 주소 규칙(redactText)만으로 가린다.
  }
  return found;
}
