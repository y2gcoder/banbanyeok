// 수화 전에 사용자가 서버 HTML에 넣은 입력을 알아보는 곳. 수화는 사용자가 바꾼 value·checked를 두고 defaultValue·defaultChecked만
// 서버 값으로 맞춘다. 그래서 둘이 다르면 사용자의 입력이다(#268, #275). 비교는 이 파일에만 둔다(eslint.config.mjs의 no-restricted-syntax).
// 결과 화면의 탭은 같은 폴더의 early-result-clicks가 받아 둔다. 모든 입력 칸·탭이 지켜지는지는 e2e/prehydration.spec.ts가 본다.

/** 이 칸이 수화 전에 사용자의 입력을 받았는지: 글자 칸은 값, 라디오·체크는 선택이 기본값과 다르다. */
export function changedBeforeHydration(input: HTMLInputElement): boolean {
  return input.type === "radio" || input.type === "checkbox"
    ? input.checked !== input.defaultChecked
    : input.value !== input.defaultValue;
}

/** `root` 안의 칸 하나라도 수화 전에 입력을 받았는지. 이름·검색어만이 아니라 추천 기준·날짜 같은 라디오 선택도 센다. */
export function hasInputBeforeHydration(root: HTMLElement): boolean {
  return Array.from(root.querySelectorAll("input")).some(changedBeforeHydration);
}
