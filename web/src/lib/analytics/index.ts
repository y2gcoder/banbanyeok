/**
 * 사용 통계(PostHog) 진입점. 이벤트 이름·속성은 contracts/events.json이 원천이고, 타입은 events.gen.ts가 강제한다.
 *
 * 키(NEXT_PUBLIC_POSTHOG_KEY)가 없으면 아무것도 하지 않는다. 출발역·별칭·방 ID는 어떤 속성에도 넣지 않는다(타입이 막는다).
 * 설계와 개인정보 설정은 docs/setup/p7-notes.md.
 */

import { maxMinutesBucket, responseTimeBucket } from "./buckets";
import { appVersion, publicAnalyticsConfig } from "./config";
import {
  type ConsentScopes,
  type ConsentState,
  consentState,
  readChoice,
  readScopes,
  subscribeConsent as subscribeStoredConsent,
  writeChoice,
} from "./consent";
import type { EventProperties } from "./events.gen";
import { applyInternalAnalyticsCommand, INTERNAL_ANALYTICS_KEY, isInternalAnalyticsExcluded } from "./internal";
import { type RoomRef, roomHashOf, roomHashProperty } from "./room";
import { createTracker, type PostHogClient } from "./tracker";
import {
  clearAnalyticsStorage,
  deviceSecrets,
  isFirstVisit,
  markFirstVisit,
  readAnalyticsId,
  referrerKind,
  trackingDeclined,
} from "./visit";

const READY = "bby:analytics-ready";
const INTERNAL_CHANGED = "bby:analytics-internal";

const config =
  process.env.NODE_ENV === "production" &&
  typeof window !== "undefined" &&
  window.location.origin === "https://banbanyeok.app"
    ? publicAnalyticsConfig()
    : null;

const tracker = createTracker({
  config,
  appVersion: appVersion(),
  declined: () => trackingDeclined() || isInternalAnalyticsExcluded(),
  consented: () => readChoice() === "granted",
  clearStorage: clearAnalyticsStorage,
  onReady: () => {
    if (markFirstVisit()) tracker.track("first_visit", {});
    window.dispatchEvent(new Event(READY));
  },
  secrets: deviceSecrets,
  // `no-external`: 녹화·설문·원격 스크립트를 내려받지 않는 빌드. 그래서 켜는 두 기능(오류 추적·웹 바이탈)의 확장은 SDK가 PostHog CDN에서
  // 받는 대신 우리 번들에서 같이 불러 둔다(init 전에 `__PosthogExtensions__`에 등록된다). 웹 바이탈은 원인 요소를 끈 기본 판(`web-vitals`).
  loadPostHog: async () => {
    const [posthog] = await Promise.all([
      import("posthog-js/no-external"),
      import("posthog-js/dist/exception-autocapture"),
      import("posthog-js/dist/web-vitals"),
    ]);
    return posthog.default as PostHogClient;
  },
});

function applyInternalCommand() {
  if (applyInternalAnalyticsCommand()) window.dispatchEvent(new Event(INTERNAL_CHANGED));
}

if (config) {
  subscribeConsent(() => {
    if (isInternalAnalyticsExcluded() || readChoice() !== "granted") tracker.revoke();
    else tracker.start();
  });
  window.addEventListener("hashchange", applyInternalCommand);
}

/**
 * 페이지를 열 때(Providers) 부른다. 이미 동의한 기기면 PostHog를 불러와 오류 추적·웹 바이탈을 시작하고, 아니면 아무것도 하지 않는다.
 */
export function startAnalytics(): void {
  if (config) applyInternalCommand();
  tracker.start();
}

/** 화면용 동의 상태. 브라우저에서만 의미가 있다(서버 렌더링에서는 부르지 않는다). */
export function currentConsentState(): ConsentState {
  const declined = trackingDeclined();
  if (config && !declined && isInternalAnalyticsExcluded()) return "internal-excluded";
  return consentState(config !== null, declined);
}

export { type RoomRef, roomHashProperty, secondsSinceRoomCreated } from "./room";

export function subscribeConsent(onChange: () => void): () => void {
  const off = subscribeStoredConsent(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === INTERNAL_ANALYTICS_KEY) onChange();
  };
  window.addEventListener(INTERNAL_CHANGED, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    off();
    window.removeEventListener(INTERNAL_CHANGED, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** 이 브라우저의 통계 식별자(화면 표시 전용, 어디에도 보내지 않는다). 없으면 null. */
export const currentAnalyticsId = readAnalyticsId;

/** 동의 상태나 식별자가 바뀔 때 알린다(식별자는 PostHog 초기화 직후에 생긴다). */
export function subscribeAnalytics(onChange: () => void): () => void {
  const off = subscribeConsent(onChange);
  window.addEventListener(READY, onChange);
  return () => {
    off();
    window.removeEventListener(READY, onChange);
  };
}

/** 이벤트를 보낸다(꺼져 있으면 아무것도 하지 않는다). */
export const track = tracker.track;

/** 항목별 동의를 화면 구독용 문자열("00"~"11": 수집·이용, 국외 이전)로 돌려준다. 값이 같으면 같은 문자열이라 구독이 안정적이다. */
export function currentConsentScopes(): string {
  const { collect, transfer } = readScopes();
  return `${collect ? 1 : 0}${transfer ? 1 : 0}`;
}

/**
 * 항목별 동의를 저장한다. **두 항목 모두 동의해야** 통계가 켜진다. 하나라도 해제하면(철회·거부 포함) 저장 즉시 PostHog를 끄고
 * 저장된 식별자를 지운다. 두 항목 모두 동의한 상태로 바뀌는 순간 `analytics_consent_changed`를 한 번 보낸다(동의한 사실의 기록).
 * 거부·철회는 보내지 않는다: 동의하지 않은 사람에게서는 아무것도 보내지 않는다.
 */
export function setAnalyticsConsent(scopes: ConsentScopes): void {
  const wasGranted = readChoice() === "granted";
  writeChoice(scopes);
  if (!wasGranted && readChoice() === "granted") track("analytics_consent_changed", { granted: true });
}

type Mode = EventProperties["mode_switched"]["from_mode"];

export type ResultViewedInput = {
  participantCount: number;
  mode: Mode;
  /** 1위 후보의 최장 소요시간(표시 분). 후보가 없으면 없다. */
  topMaxMinutes: number | undefined;
  candidateCount: number;
  /** 1위 만날 역 코드(장소이므로 허용). */
  topStationCode: string | undefined;
  dataVersion: string;
  /** 이 화면을 위해 서버를 실제로 부른 시간(밀리초). 캐시에서 바로 보였다면 없다. */
  responseMs: number | undefined;
  /** 방 결과면 그 방(통계에는 서버가 준 `room_hash`만 간다). 혼자 입력한 결과는 없다. */
  room?: RoomRef;
};

/** 추천 결과 표시. 모드·후보 수·서버 응답 시간 구간만 보낸다. */
export function trackResultViewed(input: ResultViewedInput): void {
  tracker.setDataVersion(input.dataVersion);
  const properties: EventProperties["result_viewed"] = {
    participant_count: input.participantCount,
    mode: input.mode,
    candidate_count: input.candidateCount,
  };
  if (input.topMaxMinutes !== undefined) properties.max_minutes_bucket = maxMinutesBucket(input.topMaxMinutes);
  if (input.responseMs !== undefined) properties.response_time_bucket = responseTimeBucket(input.responseMs);
  if (input.topStationCode) properties.top1_station_code = input.topStationCode;
  track("result_viewed", { ...properties, ...(input.room ? roomHashProperty(input.room) : {}) });
}

type LinkEntry = "url_state" | RoomRef;

/** 받은 링크를 기록했으면 true. 방 초대는 서버가 준 방 해시가 있을 때만 기록한다. */
export function trackLinkOpened(entry: LinkEntry): boolean {
  if (!tracker.enabled()) return false;
  const roomHash = entry === "url_state" ? undefined : roomHashOf(entry);
  if (entry !== "url_state" && !roomHash) return false;
  track("link_opened", {
    link_type: entry === "url_state" ? "url_state" : "room",
    is_first_visit: isFirstVisit(),
    referrer_kind: referrerKind(document.referrer, navigator.userAgent, window.location.hostname),
    ...(roomHash ? { room_hash: roomHash } : {}),
  });
  return true;
}
