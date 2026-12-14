/**
 * 수화 전 탭을 재생하지 않는 결과 화면 버튼(접근 가능한 이름)과 그 이유. 결과 화면의 다른 활성 버튼은 모두 `data-early-result-click` 키를
 * 가져야 한다(result-screen.early-keys.test.tsx, e2e/prehydration.spec.ts). 키를 붙이면 여기서 뺀다.
 */
export const RESULT_BUTTONS_WITHOUT_KEY: Readonly<Record<string, string>> = {
  "링크 복사":
    "클립보드 쓰기는 탭의 사용자 활성화가 필요하다. 수화가 늦으면 재생한 복사가 거절돼 링크 대화상자로 바뀌므로 #311에서 범위 밖으로 남겼다.",
};
