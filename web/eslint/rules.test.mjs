// 저장소 ESLint 규칙이 막아야 하는 모양을 고정한다(#341). 규칙이 좁아지면 여기서 먼저 실패한다.
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";
import { hydrationInputRestrictions } from "./hydration-input.mjs";
import banbanyeok from "./paren-safe.mjs";

const linter = new Linter({ configType: "flat" });
const config = [
  {
    files: ["**/*.tsx"],
    languageOptions: { parser: tseslint.parser },
    plugins: { banbanyeok },
    rules: {
      "banbanyeok/paren-safe": "error",
      "no-restricted-syntax": ["error", ...hydrationInputRestrictions],
    },
  },
];
const ruleIds = (code) => linter.verify(code, config, "x.tsx").map((m) => m.ruleId);

describe("banbanyeok/paren-safe", () => {
  it.each([
    ["JSX 글자", "const a = <p>이름 (선택)</p>;"],
    ["문자열 자식", 'const a = <p>{"(선택)"}</p>;'],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: 린트할 소스 문자열이다.
    ["템플릿 자식", "const a = <p>{`${n}명 (최대)`}</p>;"],
    ["조건식 갈래", 'const a = <p>{x ? "(나)" : null}</p>;'],
    ["논리식 오른쪽", 'const a = <p>{x && "(선택)"}</p>;'],
    ["논리식 왼쪽", 'const a = <p>{"(선택)" || fallback}</p>;'],
    ["문자열 연결", 'const a = <p>{label + " (선택)"}</p>;'],
    ["배열", 'const a = <p>{[label, "(선택)"]}</p>;'],
    ["as 단언", 'const a = <p>{"(선택)" as string}</p>;'],
    ["꺾쇠·전각", "const a = <p>「개인정보 （전각）</p>;"],
  ])("%s: 막는다", (_, code) => {
    expect(ruleIds(code)).toContain("banbanyeok/paren-safe");
  });

  it.each([
    ["parenSafe 호출", 'const a = <p>{parenSafe("(선택)")}</p>;'],
    ["괄호 없는 글자", "const a = <p>이름 선택</p>;"],
    ["닫는 괄호만", "const a = <p>끝)</p>;"],
    ["속성 값", 'const a = <input aria-label="이름 (선택)" />;'],
  ])("%s: 두고", (_, code) => {
    expect(ruleIds(code)).not.toContain("banbanyeok/paren-safe");
  });
});

describe("수화 전 입력 비교 제한", () => {
  it.each([
    ["점 접근", "const a = input.value !== input.defaultValue;"],
    ["대괄호 접근", 'const a = input.checked !== input["defaultChecked"];'],
    ["템플릿 대괄호 접근", "const a = input[`defaultValue`];"],
    ["구조 분해", "const { defaultChecked } = input;"],
    ["문자열 키 구조 분해", 'const { "defaultValue": d } = input;'],
  ])("%s: 막는다", (_, code) => {
    expect(ruleIds(code)).toContain("no-restricted-syntax");
  });

  it.each([
    ["JSX 기본값 속성", "const a = <input defaultValue={x} defaultChecked />;"],
    ["객체 리터럴", "const a = { defaultValue: 1 };"],
  ])("%s: 두고", (_, code) => {
    expect(ruleIds(code)).not.toContain("no-restricted-syntax");
  });
});
