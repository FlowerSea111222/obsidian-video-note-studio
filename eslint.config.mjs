// ESLint 预设：开启 no-undef / 结构类规则（error），no-unused-vars 只用于独立文件。
// 注意：src/main.js 与 src/modules/*.js 在构建时按顺序拼进同一个作用域（共享顶层声明），
// 所以 eslint 要把它们互相声明的顶层名字当成 globals，否则跨文件引用会误报 no-undef；
// no-unused-vars 对它们也关掉（跨文件用到的名字看不出被谁用）。
// 运行: npm run lint:js
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import obsidianmd from "eslint-plugin-obsidianmd";

// 独立文件（测试/脚本/工具/构建脚本、mixin、lib）在基础结构规则之外再启用 eslint:recommended；
// 拼接进同一作用域的模块（src/modules/*.js、src/main.js）因共享顶层声明，仍只用最小预设 + 注入 globals。
const RECOMMENDED = js.configs.recommended.rules;

const ROOT = dirname(fileURLToPath(import.meta.url));
const MOD_DIR = join(ROOT, "src", "modules");

function moduleFiles() {
  let all = [];
  try { all = readdirSync(MOD_DIR).filter((f) => f.endsWith(".js")).sort(); } catch (e) { return []; }
  const FIRST = "00a-imports.js";
  return all.filter((f) => f === FIRST).concat(all.filter((f) => f !== FIRST));
}

/** 拼接后的源码作用域里所有顶层声明名（const / let / var / function / class） */
function sharedTopLevelNames() {
  const files = moduleFiles().map((f) => join(MOD_DIR, f));
  files.push(join(ROOT, "src", "main.js"));
  const names = {};
  for (const f of files) {
    let s = "";
    try { s = readFileSync(f, "utf8"); } catch (e) { continue; }
    for (const m of s.matchAll(/^(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/gm)) names[m[1]] = "writable";
    for (const m of s.matchAll(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) names[m[1]] = "writable";
    for (const m of s.matchAll(/^const\s*\{([^}]+)\}\s*=/gm)) {
      for (const part of m[1].split(",")) {
        const n = part.split(":").pop().trim();
        if (/^[A-Za-z_$][\w$]*$/.test(n)) names[n] = "writable";
      }
    }
  }
  return names;
}

const SHARED = sharedTopLevelNames();

const BROWSER_AND_NODE = {
  // Node / CommonJS
  require: "readonly", module: "writable", exports: "writable", process: "readonly", Buffer: "readonly",
  __dirname: "readonly", __filename: "readonly", console: "readonly",
  setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly", clearInterval: "readonly",
  setImmediate: "readonly", queueMicrotask: "readonly", URL: "readonly", URLSearchParams: "readonly",
  TextEncoder: "readonly", TextDecoder: "readonly", AbortController: "readonly", AbortSignal: "readonly",
  // Browser / Obsidian renderer
  window: "readonly", document: "readonly", navigator: "readonly", location: "readonly",
  localStorage: "readonly", sessionStorage: "readonly", fetch: "readonly", Headers: "readonly",
  Request: "readonly", Response: "readonly", Blob: "readonly", File: "readonly", FileReader: "readonly",
  FormData: "readonly", DOMParser: "readonly", XMLSerializer: "readonly", Image: "readonly",
  MutationObserver: "readonly", IntersectionObserver: "readonly", ResizeObserver: "readonly",
  getComputedStyle: "readonly", matchMedia: "readonly", requestAnimationFrame: "readonly",
  cancelAnimationFrame: "readonly", CustomEvent: "readonly", Event: "readonly", Node: "readonly",
  CSSStyleSheet: "readonly", HTMLElement: "readonly", HTMLInputElement: "readonly", HTMLTextAreaElement: "readonly",
  HTMLVideoElement: "readonly", HTMLAudioElement: "readonly", HTMLCanvasElement: "readonly",
  CanvasRenderingContext2D: "readonly", OffscreenCanvas: "readonly", ImageData: "readonly",
  AudioContext: "readonly", WebAssembly: "readonly", crypto: "readonly", performance: "readonly",
  structuredClone: "readonly", alert: "readonly", confirm: "readonly", prompt: "readonly",
  MouseEvent: "readonly", KeyboardEvent: "readonly", PointerEvent: "readonly", DragEvent: "readonly",
  WheelEvent: "readonly", FocusEvent: "readonly", InputEvent: "readonly", MessageEvent: "readonly",
  DOMException: "readonly", Element: "readonly", HTMLDivElement: "readonly", HTMLButtonElement: "readonly",
  HTMLAnchorElement: "readonly", SVGElement: "readonly", Range: "readonly", Selection: "readonly",
  CSS: "readonly", DOMMatrix: "readonly", Path2D: "readonly", WebGLRenderingContext: "readonly",
  WebSocket: "readonly", TextDecoderStream: "readonly", TransformStream: "readonly", ReadableStream: "readonly",
};

export default [
  {
    ignores: [
      "node_modules/**", "main.js", "styles.css", "pdfjs/**", ".vns/**", "pdfjs-bundle.b64",
      "vns-browser-extension/node_modules/**", "vns-browser-extension/dist/**",
      "src/modules/00-constants.js", "src/modules/01-qrcode.js", "src/modules/05-prompts-data.js",
      "src/modules/05-asr-bridge-data.js", "tools/oneoff/**",
    ],
  },
  // 独立文件：测试 / 脚本 / 工具 / 构建脚本 —— 开 no-undef + no-unused-vars
  {
    files: ["tests/**/*.cjs", "scripts/**/*.cjs", "scripts/**/*.mjs", "tools/**/*.mjs", "tools/**/*.cjs", "build.mjs", "deploy.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "script",
      globals: BROWSER_AND_NODE,
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      ...RECOMMENDED,
      "no-undef": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-duplicate-case": "error",
      "no-unreachable": "warn",
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-cond-assign": ["warn", "except-parens"],
      "no-constant-condition": ["warn", { checkLoops: false }],
      "no-self-assign": "warn",
      "no-unused-vars": ["error", { args: "none", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
    },
  },
  // 拼接进同一作用域的源码：modules → main（互相引用顶层声明）
  {
    files: ["src/modules/*.js", "src/main.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "script",
      globals: { ...BROWSER_AND_NODE, ...SHARED },
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "no-undef": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-duplicate-case": "error",
      "no-unreachable": "warn",
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-cond-assign": ["warn", "except-parens"],
      "no-constant-condition": ["warn", { checkLoops: false }],
      "no-self-assign": "warn",
      "no-unused-vars": "off",
    },
  },
  // 独立 mixin / 库（require 进来的单文件）：各自是完整作用域
  {
    files: ["src/douyin-page.js", "src/asr.js", "src/visual.js", "src/log.js", "src/lib/*.js"],
    languageOptions: { ecmaVersion: "latest", sourceType: "script", globals: BROWSER_AND_NODE },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      ...RECOMMENDED,
      "no-undef": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-duplicate-case": "error",
      "no-unreachable": "warn",
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-cond-assign": ["warn", "except-parens"],
      "no-constant-condition": ["warn", { checkLoops: false }],
      "no-self-assign": "warn",
      "no-unused-vars": ["warn", { args: "none", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
    },
  },
  // 插件源码再叠加 Obsidian 官方规则集（eslint-plugin-obsidianmd）：校验设置页 API、禁用 DOM、
  // 动态样式收口等 error 级规则保持开启；下面三条因与既有实现/测试桩冲突而关闭，理由写在行尾。
  {
    files: ["src/modules/*.js", "src/main.js", "src/asr.js", "src/visual.js", "src/douyin-page.js", "src/lib/*.js"],
    plugins: { obsidianmd },
    rules: {
      ...obsidianmd.ruleConfigs.recommended,
      // 定时器统一裸写 setTimeout：src/douyin-page.js 是注入网页上下文的脚本，且离线测试桩只提供裸定时器
      "obsidianmd/prefer-window-timers": "off",
      // 设置页是自绘 UI（兼容旧版 Obsidian），不迁移到 1.13+ 的声明式 getSettingDefinitions API
      "obsidianmd/settings-tab/prefer-setting-definitions": "off",
      // 大量调用点位于注入页面脚本与离线沙箱（无 activeDocument），统一主窗口 document 是有意选择
      "obsidianmd/prefer-active-doc": "off",
    },
  },
  {
    files: ["**/*.mjs"],
    languageOptions: { sourceType: "module", globals: { ...BROWSER_AND_NODE, console: "readonly", process: "readonly" } },
  },
];
