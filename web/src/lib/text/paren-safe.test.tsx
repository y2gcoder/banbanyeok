// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parenSafe } from "./paren-safe";

describe("parenSafe", () => {
  it("괄호가 없으면 문자열 그대로다", () => {
    expect(parenSafe("괄호 없는 문장입니다.")).toBe("괄호 없는 문장입니다.");
  });

  it("여는 괄호부터 다음 공백 앞까지를 한 덩어리로 묶고 글자는 그대로 둔다", () => {
    const { container } = render(<p>{parenSafe("모두 외국 회사 (미국·싱가포르)입니다 (7항).")}</p>);
    expect(container.textContent).toBe("모두 외국 회사 (미국·싱가포르)입니다 (7항).");
    const groups = [...container.querySelectorAll("[data-paren-safe]")].map((el) => el.textContent);
    expect(groups).toEqual(["(미국·싱가포르)입니다", "(7항)."]);
  });

  it("여는 괄호가 든 말마디 전체를 묶는다(앞 글자가 붙어 있어도 단어가 쪼개지지 않는다). 공백이 든 괄호는 첫 말마디만 묶는다", () => {
    const { container } = render(<p>{parenSafe("호스팅 회사(Cloudflare, Inc.) 및 (보호법 제22조)")}</p>);
    expect(container.textContent).toBe("호스팅 회사(Cloudflare, Inc.) 및 (보호법 제22조)");
    const groups = [...container.querySelectorAll("[data-paren-safe]")].map((el) => el.textContent);
    expect(groups).toEqual(["회사(Cloudflare,", "(보호법"]);
  });

  it("앞 글자가 붙은 괄호는 단어째 묶는다(서울(asia-northeast3))", () => {
    const { container } = render(<p>{parenSafe("Google Cloud 서울(asia-northeast3)에 저장")}</p>);
    const groups = [...container.querySelectorAll("[data-paren-safe]")].map((el) => el.textContent);
    expect(groups).toEqual(["서울(asia-northeast3)에"]);
  });

  it("짧은 말마디는 nowrap, 긴 말마디(주소)는 접힐 수 있게 word-break만 준다. 모두 인라인이다", () => {
    const url = "(https://support.example.com/very/long/address/path)";
    const { container } = render(<p>{parenSafe(`짧음 (7항) 긴 ${url}`)}</p>);
    const [short, long] = [...container.querySelectorAll("[data-paren-safe]")];
    expect(short?.className).toContain("whitespace-nowrap");
    expect(long?.className).not.toContain("whitespace-nowrap");
    expect(long?.className).toContain("word-break:normal");
    for (const el of [short, long]) expect(el?.className).not.toContain("inline-block");
  });

  it("여는 꺾쇠 「 『 와 전각 괄호도 말마디째 묶는다(iOS Safari에서 줄 끝에 홀로 남지 않게). 글자는 그대로다", () => {
    const text = "개인정보보호위원회 「개인정보 처리방침 작성지침」(2026. 4.) 또는 『책』 （전각） ［대괄호］";
    const { container } = render(<p>{parenSafe(text)}</p>);
    expect(container.textContent).toBe(text);
    const groups = [...container.querySelectorAll("[data-paren-safe]")].map((el) => el.textContent);
    expect(groups).toEqual(["「개인정보", "작성지침」(2026.", "『책』", "（전각）", "［대괄호］"]);
  });

  it("닫는 꺾쇠만 있는 말마디는 묶지 않는다", () => {
    expect(parenSafe("처리방침 작성지침」을 따른다")).toBe("처리방침 작성지침」을 따른다");
  });
});

/** 괄호류·공백·한글·영문이 섞인 임의 문자열. 괄호 묶음이 자주 생기도록 글자를 고른다. */
const bracketText = fc.string({
  unit: fc.oneof(
    fc.constantFrom(..."(「『（［【〈《〔｛)」』）］】〉》〕｝"),
    fc.constantFrom(" ", "\n", "\t", "\u00a0"),
    fc.constantFrom(..."가나다회사서울"),
    fc.string({ minLength: 1, maxLength: 1 }),
    fc.string({ unit: "grapheme", minLength: 1, maxLength: 1 }),
  ),
  maxLength: 60,
});

function renderParenSafe(text: string) {
  const { container } = render(<p>{parenSafe(text)}</p>);
  const html = container.innerHTML;
  const textContent = container.textContent;
  cleanup();
  return { html, textContent };
}

describe("parenSafe 성질", () => {
  it("어떤 문자열이든 렌더한 글자는 입력과 같다", () => {
    fc.assert(
      fc.property(bracketText, (text) => {
        expect(renderParenSafe(text).textContent).toBe(text);
      }),
      { numRuns: 500 },
    );
  });

  it("렌더한 글자에 다시 적용해도 결과가 같다", () => {
    fc.assert(
      fc.property(bracketText, (text) => {
        const once = renderParenSafe(text);
        expect(renderParenSafe(once.textContent).html).toBe(once.html);
      }),
      { numRuns: 500 },
    );
  });
});
