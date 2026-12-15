// 수화 전 입력 감지(value·checked를 기본값과 비교)는 src/lib/hydration에만 둔다. 화면마다 따로 쓰면 빠뜨린 칸이 생긴다(#268, #275).
// 점 접근만이 아니라 대괄호 접근(`input["defaultValue"]`)과 구조 분해(`const { defaultChecked } = input`)도 막는다.
const NAME = "/^default(Value|Checked)$/";
const message = "수화 전 입력은 @/lib/hydration/initial-input의 changedBeforeHydration으로 확인한다.";

export const hydrationInputRestrictions = [
  `MemberExpression[computed=false][property.name=${NAME}]`,
  `MemberExpression[computed=true][property.value=${NAME}]`,
  `MemberExpression[computed=true][property.quasis.length=1][property.quasis.0.value.cooked=${NAME}]`,
  `ObjectPattern > Property[computed=false][key.name=${NAME}]`,
  `ObjectPattern > Property[key.value=${NAME}]`,
].map((selector) => ({ selector, message }));
