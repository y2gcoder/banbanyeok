// iOS Safari는 여는 괄호류 바로 뒤에서 줄을 바꾼다(src/lib/text/paren-safe.tsx, 측정: scripts/ios-sim-line-break.ts).
// 화면 글자에 여는 괄호류가 있으면 parenSafe를 거쳐 말마디째 묶게 한다. 데스크톱 WebKit은 재현하지 못해 e2e 대신 이 규칙이 막는다.
// parenSafe의 OPEN_BRACKETS와 같은 글자다.
const OPEN_BRACKETS = /[(「『（［【〈《〔｛]/u;

const MESSAGE =
  "화면 글자의 여는 괄호류는 parenSafe(@/lib/text/paren-safe)로 감싼다. iOS Safari가 괄호 뒤에서 줄을 바꾼다. 줄바꿈이 없는 자리면 이유를 단 eslint-disable로 남긴다.";

const isJsxChild = (node) => node.parent?.type === "JSXElement" || node.parent?.type === "JSXFragment";

/**
 * 문자열 자식이 화면에 낼 수 있는 글자: `{"(선택)"}`, `{`(${n}명)`}`, `{a ? "(나)" : null}`, `{"(선택)" || b}`, `{label + " (선택)"}`.
 * 화면에 나올 수 있는 갈래를 모두 모은다. parenSafe(…) 같은 호출은 문자열이 아니므로 걸리지 않는다.
 */
function stringChildText(expression) {
  switch (expression.type) {
    case "Literal":
      return typeof expression.value === "string" ? expression.value : "";
    case "TemplateLiteral":
      return expression.quasis.map((quasi) => quasi.value.cooked ?? "").join("");
    case "ConditionalExpression":
      return stringChildText(expression.consequent) + stringChildText(expression.alternate);
    case "LogicalExpression":
      return stringChildText(expression.left) + stringChildText(expression.right);
    case "BinaryExpression":
      return expression.operator === "+" ? stringChildText(expression.left) + stringChildText(expression.right) : "";
    case "ArrayExpression":
      return expression.elements.map((element) => (element ? stringChildText(element) : "")).join("");
    case "SequenceExpression":
      return stringChildText(expression.expressions.at(-1));
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
      return stringChildText(expression.expression);
    default:
      return "";
  }
}

const rule = {
  meta: {
    type: "problem",
    docs: { description: "JSX 글자·문자열 자식의 여는 괄호류는 parenSafe를 거친다" },
    schema: [],
  },
  create(context) {
    return {
      JSXText(node) {
        if (OPEN_BRACKETS.test(node.value)) context.report({ node, message: MESSAGE });
      },
      JSXExpressionContainer(node) {
        if (!isJsxChild(node)) return;
        const text = stringChildText(node.expression);
        if (OPEN_BRACKETS.test(text)) context.report({ node, message: MESSAGE });
      },
    };
  },
};

export default { rules: { "paren-safe": rule } };
