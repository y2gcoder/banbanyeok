export const INTERNAL_ANALYTICS_KEY = "bby.analytics.internal-off";

export function isInternalAnalyticsExcluded(): boolean {
  try {
    return (
      (window.location.pathname === "/" && window.location.hash === "#internal-analytics=off") ||
      window.localStorage.getItem(INTERNAL_ANALYTICS_KEY) === "1"
    );
  } catch {
    return true;
  }
}

/** 주소의 프래그먼트는 서버로 가지 않는다. 저장한 뒤에는 공유 주소에도 붙지 않도록 지운다. */
export function applyInternalAnalyticsCommand(): boolean {
  const { pathname, search, hash } = window.location;
  if (pathname !== "/" || (hash !== "#internal-analytics=off" && hash !== "#internal-analytics=on")) return false;
  try {
    if (hash === "#internal-analytics=off") window.localStorage.setItem(INTERNAL_ANALYTICS_KEY, "1");
    else window.localStorage.removeItem(INTERNAL_ANALYTICS_KEY);
    window.history.replaceState(window.history.state, "", pathname + search);
  } catch {
    // 저장에 실패하면 주소를 남긴다. off 주소에서는 이 페이지의 수집이라도 막는다.
  }
  return true;
}
