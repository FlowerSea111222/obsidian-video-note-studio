// ESLint 配置：扩展源码（src/）按浏览器 + WebExtension 环境检查，
// 脚本与测试（scripts/、tests/）按 Node 22 环境检查。
// 规则：eslint:recommended + no-undef + no-unused-vars，不针对文件整段禁用。
// 运行: npm run lint（已接进 npm test）
import js from "@eslint/js";
import globals from "globals";

const RECOMMENDED = {
  ...js.configs.recommended.rules,
  "no-undef": "error",
  "no-unused-vars": "error",
};

export default [
  {
    ignores: ["dist/**", "node_modules/**", "store/**", "docs/**"],
  },
  {
    files: ["src/**/*.js"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.browser, ...globals.webextensions },
    },
    rules: RECOMMENDED,
  },
  {
    files: ["scripts/**/*.mjs", "tests/**/*.mjs", "eslint.config.mjs"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: RECOMMENDED,
  },
  {
    // Playwright 端到端脚本：page.evaluate() 回调在扩展页面里执行，
    // 回调内部用的是浏览器的 chrome / document，不是 Node 环境。
    files: ["scripts/e2e.mjs", "scripts/e2e-real.mjs", "scripts/cookie-qa.mjs"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser, ...globals.webextensions },
    },
  },
];
