import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", ".github/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // 在严格项目中仍保留可读性，不做格式类约束（格式交给 Prettier）
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      eqeqeq: ["error", "always"],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
  {
    // 命令行脚本就是要打印
    files: ["scripts/**/*.ts"],
    rules: { "no-console": "off" },
  },
  {
    // 测试里用 `!` 断言夹具必然存在，缺失会直接让用例失败
    files: ["**/*.test.ts", "src/test/**/*.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
);
