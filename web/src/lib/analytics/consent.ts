import { clearAnalyticsStorage } from "./visit";

/**
 * 통계 동의 상태(옵트인). 동의하기 전에는 PostHog를 불러오지도 초기화하지도 않는다.
 *
 * 동의는 **두 항목을 각각** 받는다(개인정보 보호법 제22조 구분 동의, 제28조의8①1호 국외 이전 별도 동의):
 * ① 이용 통계 수집·이용(`collect`), ② 통계 정보의 국외 이전(`transfer`, 미국 PostHog, Inc.). **둘 다 동의했을 때만** 통계를 켠다.
 *
 * - 저장: 이 기기의 localStorage에 `{ v, collect, transfer, at }`. `v`(CONSENT_VERSION)가 바뀌면 이전 선택은 무효이고 다시 묻는다
 *   (규칙: 법정 고지 사항(항목·목적·보유 기간·이전받는 자와 연락처·국가·시기와 방법·거부 권리와 불이익) 중 하나라도 실질적으로 바뀌면 올린다.
 *   문구·배치·보이는 층만 바뀌면 올리지 않는다. docs/adr/0001-consent-version-rule.md). 낡은 버전 기록을 만나면 그 기록과
 *   이 기기의 통계 식별자(`ph_*`)를 지운다(전송 없음). `at`은 선택한 시각(입증용, 기기에만 있다).
 * - 아무것도 고르지 않으면 미동의다("unset"은 수집하지 않는다).
 * - 브라우저의 추적 거부 신호(DNT·GPC)가 있으면 묻지 않고 미동의로 둔다.
 */
export const CONSENT_KEY = "bby.analytics.consent";
export const CONSENT_VERSION = 4;

export type StoredChoice = "granted" | "denied" | "unset";

/** 화면이 보는 상태. 같은 동의 기록에도 출처·설정이나 브라우저 상태에 따라 수집을 멈출 수 있다. */
export type ConsentState = "granted" | "denied" | "ask" | "browser-declined" | "unavailable" | "internal-excluded";

const CHANGED = "bby:analytics-consent";

export type ConsentScopes = { collect: boolean; transfer: boolean };

/**
 * 낡은 버전의 동의 기록을 만나면(문구가 바뀌어 무효) 그 기록과 이 기기의 통계 식별자(`ph_*`)를 지운다. 아무것도 전송하지 않는다.
 * 무효가 된 동의로 만든 식별자를 새 동의 없이 남겨 두지 않기 위해서다. 지우고 나면 기록이 없어 다시 지우지 않는다.
 */
function discardStaleRecord(): void {
  clearAnalyticsStorage();
  try {
    window.localStorage.removeItem(CONSENT_KEY);
  } catch {
    // 지울 수 없으면 다음 읽기에서 다시 시도한다.
  }
}

function readRecord(): ConsentScopes | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const record: unknown = JSON.parse(raw);
    if (typeof record !== "object" || record === null) return null;
    const { v, collect, transfer } = record as { v?: unknown; collect?: unknown; transfer?: unknown };
    if (typeof v === "number" && v < CONSENT_VERSION) discardStaleRecord();
    if (v !== CONSENT_VERSION || typeof collect !== "boolean" || typeof transfer !== "boolean") return null;
    return { collect, transfer };
  } catch {
    return null; // 저장소를 읽을 수 없으면 동의하지 않은 것으로 본다.
  }
}

/** 항목별 동의. 기록이 없거나 무효이면 둘 다 false. */
export function readScopes(): ConsentScopes {
  return readRecord() ?? { collect: false, transfer: false };
}

/** 저장된 선택. 두 항목에 모두 동의해야 "granted", 하나라도 아니면 "denied", 기록이 없으면 "unset". */
export function readChoice(): StoredChoice {
  const scopes = readRecord();
  if (!scopes) return "unset";
  return scopes.collect && scopes.transfer ? "granted" : "denied";
}

/** 선택을 저장하고 같은 탭의 구독자에게 알린다(다른 탭은 storage 이벤트로 안다). */
export function writeChoice(scopes: ConsentScopes, now: Date = new Date()): void {
  try {
    window.localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ v: CONSENT_VERSION, collect: scopes.collect, transfer: scopes.transfer, at: now.toISOString() }),
    );
  } catch {
    // 저장할 수 없으면 다음 방문에 다시 묻는다. 이번 탭에서는 아래 알림으로 반영한다.
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeConsent(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === CONSENT_KEY || event.key === null) onChange();
  };
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** 화면 상태. `available`=통계 키가 설정된 빌드인지, `declined`=브라우저 추적 거부 신호. */
export function consentState(available: boolean, declined: boolean): ConsentState {
  if (!available) return "unavailable";
  if (declined) return "browser-declined";
  const choice = readChoice();
  return choice === "unset" ? "ask" : choice;
}
