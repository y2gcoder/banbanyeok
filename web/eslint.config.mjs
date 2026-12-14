// ESLint는 Biome가 못 하는 **타입 인식 규칙**만 맡는다(포맷·일반 린트는 Biome).
import tseslint from "typescript-eslint";
import banbanyeok from "./eslint/paren-safe.mjs";

export default tseslint.config(
  {
    ignores: [
      ".next/**",
      ".cloudflare/**",
      ".vinext/**",
      "dist/**",
      ".open-next/**",
      "node_modules/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
      "src/lib/api/schema.gen.ts",
    ],
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "@typescript-eslint": tseslint.plugin },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: false }],
    },
  },
  {
    files: ["worker.ts", "vinext/worker-assets.ts"],
    languageOptions: {
      parserOptions: { projectService: false, project: "./vinext/tsconfig.worker.json" },
    },
  },
  {
    // 서버 호출은 src/lib/api만 한다(dependency-cruiser가 import를, 이 규칙이 전역 fetch를 막는다).
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/api/**", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-globals": ["error", { name: "fetch", message: "서버 호출은 src/lib/api를 거친다." }],
    },
  },
  {
    // 수화 전 입력 감지(value·checked를 기본값과 비교)는 src/lib/hydration에만 둔다. 화면마다 따로 쓰면 빠뜨린 칸이 생긴다(#268, #275).
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/hydration/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name=/^default(Value|Checked)$/]",
          message: "수화 전 입력은 @/lib/hydration/initial-input의 changedBeforeHydration으로 확인한다.",
        },
      ],
    },
  },
  {
    files: ["src/**/*.tsx"],
    ignores: ["src/**/*.test.tsx"],
    plugins: { banbanyeok },
    rules: { "banbanyeok/paren-safe": "error" },
  },
);
