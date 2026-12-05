/** 역 검색 칸에 입력하고 자동완성 목록에서 고른다. 초성(ㅎㄷㅇㄱ)도 된다. */
export async function pickStation(page, field, query, option) {
  await page.getByRole("combobox", { name: field }).fill(query);
  await page.getByRole("option", { name: option }).click();
}

/** 화면이 수화되면 웹이 서버를 깨운다(/api/healthz). 그 뒤에 입력해야 next dev의 첫 수화 전에 누른 입력이 사라지지 않는다. */
export async function gotoHydrated(page, path) {
  const warmUp = page.waitForRequest((req) => req.url().endsWith("/api/healthz"));
  await page.goto(path);
  await warmUp;
}

export const ROOM_URL = /\/r\/([0-9a-hjkmnp-tv-z]{10})$/;
export const roomIdOf = (page) => new URL(page.url()).pathname.split("/").pop();
export const ROOM_PREVIEW_URL = /\/api\/v1\/rooms\/[0-9a-hjkmnp-tv-z]{10}\/preview(?:\?.*)?$/;

/** 링크 HTML의 OG 메타 값(엔터티를 푼 값). */
export function ogMeta(html, property) {
  const raw = new RegExp(`property="${property}" content="([^"]*)"`).exec(html)?.[1];
  return raw === undefined
    ? null
    : raw
        .replaceAll("&quot;", '"')
        .replaceAll("&#x27;", "'")
        .replaceAll("&#39;", "'")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&");
}

/** og:image는 사이트 주소(설정의 origin)를 쓰므로 경로와 쿼리만 꺼내 이 실행의 웹에서 연다. */
export function ogImagePath(html) {
  const raw = ogMeta(html, "og:image");
  if (!raw) return null;
  const url = new URL(raw);
  return `${url.pathname}${url.search}`;
}
