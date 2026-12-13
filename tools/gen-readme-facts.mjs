#!/usr/bin/env node
/**
 * README 事实块生成器（1.9.5）
 *
 * 背景：README 曾长期写着「视觉模型」「分发包 3.7 MB / pdf.js 内嵌」这些早就变了的事实，
 * 因为体积、版本、设置项数量全靠手写。这里把它们从**代码与构建产物**里算出来，
 * 写进 README 的 <!-- vns:facts:start/end --> 区块；`--check` 用来在测试里守「文档没漂移」。
 *
 * 用法：
 *   node tools/gen-readme-facts.mjs --write   # 重写事实块
 *   node tools/gen-readme-facts.mjs --check   # 只校验，过期退出码 1
 */
import { readFileSync, existsSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const START = "<!-- vns:facts:start -->";
const END = "<!-- vns:facts:end -->";

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;

function countMatches(text, re) {
  return (text.match(re) || []).length;
}

/** 从源码/产物算出 README 事实块里要写的所有数字 */
export function buildFacts() {
  const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  const constants = readFileSync(join(ROOT, "src/modules/00-constants.js"), "utf8");

  // 产物体积（构建后才有；没构建时标注未知而不是写错数）
  const artifacts = [
    ["main.js", "插件主文件"],
    ["styles.css", "样式"],
    ["pdfjs.pack", "PDF 引擎包（必需）"],
    ["hls.light.min.js", "老内核 HLS 退路（可选）"],
  ].map(([f, note]) => {
    const p = join(ROOT, f);
    const size = existsSync(p) ? statSync(p).size : 0;
    return { file: f, note, size, text: size ? (size >= 1024 * 1024 ? mb(size) : kb(size)) : "（未构建）" };
  });
  const required = artifacts.filter((a) => a.file !== "hls.light.min.js").reduce((n, a) => n + a.size, 0);
  const all = artifacts.reduce((n, a) => n + a.size, 0);

  // 设置项 / 命令 / 平台
  const settingsBlock = constants.slice(constants.indexOf("const DEFAULT_SETTINGS"), constants.indexOf("};", constants.indexOf("const DEFAULT_SETTINGS")));
  const settingsCount = countMatches(settingsBlock, /^\s{2}[A-Za-z_$][\w$]*:/gm);
  const mainSrc = readFileSync(join(ROOT, "src/main.js"), "utf8");
  const modulesDir = join(ROOT, "src/modules");
  const moduleSrcs = existsSync(modulesDir)
    ? readFileSync(join(modulesDir, "00-constants.js"), "utf8")
    : "";
  const commandCount = countMatches(mainSrc + moduleSrcs, /\bcmd\("/g);

  // 测试规模：数脚本个数（断言数受循环影响，静态数不准；具体数字由 npm test 运行时打印）
  const testsDir = join(ROOT, "tests");
  const testSuites = existsSync(testsDir)
    ? readdirSync(testsDir).filter((f) => f.endsWith(".cjs") && f !== "logical-src.cjs" && f !== "harness.cjs").length
    : 0;

  return {
    version: manifest.version,
    artifacts,
    required,
    all,
    settingsCount,
    commandCount,
    testSuites,
  };
}

/** 把事实块渲染成 markdown（表格形式，便于人读） */
export function renderFacts(facts) {
  const lines = [];
  lines.push(START);
  lines.push(`> 下面这些数字由 \`tools/gen-readme-facts.mjs\` 从 \`manifest.json\` 与构建产物算出来，`);
  lines.push(`> \`npm test\` 会校验它没过期（改体积/版本/设置项数量后记得跑 \`npm run facts\`）。`);
  lines.push("");
  lines.push("| 事实 | 数值 |");
  lines.push("|---|---|");
  lines.push(`| 版本 | \`${facts.version}\` |`);
  lines.push(`| 必需分发文件 | ${kb(facts.required)}（${facts.artifacts.filter((a) => a.file !== "hls.light.min.js").map((a) => `\`${a.file}\` ${a.text}`).join(" + ")}） |`);
  lines.push(`| 含可选文件的完整分发 | ${mb(facts.all)}（另含 \`hls.light.min.js\`） |`);
  lines.push(`| 设置项 | ${facts.settingsCount} 个 |`);
  lines.push(`| 命令面板条目 | ${facts.commandCount} 条 |`);
  lines.push(`| 测试套件 | ${facts.testSuites} 个（契约 / 行为 / 冒烟 / 抽帧 / proxy / 渲染 / 加载 / 构建） |`);
  lines.push(END);
  return lines.join("\n");
}

/** 用新事实块替换 README 里的旧块（没有就插在「## 更新日志」之前） */
export function applyFacts(readme, block) {
  const s = String(readme);
  const i = s.indexOf(START);
  const j = s.indexOf(END);
  if (i >= 0 && j > i) return s.slice(0, i) + block + s.slice(j + END.length);
  const anchor = "## 更新日志";
  const at = s.indexOf(anchor);
  if (at < 0) throw new Error("README 里既没有事实块也没有「## 更新日志」");
  return s.slice(0, at) + block + "\n\n" + s.slice(at);
}

/* ---------------- CLI ---------------- */
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const mode = process.argv.includes("--check") ? "check" : "write";
  const p = join(ROOT, "README.md");
  const readme = readFileSync(p, "utf8");
  const block = renderFacts(buildFacts());
  if (mode === "check") {
    const i = readme.indexOf(START);
    const j = readme.indexOf(END);
    const current = i >= 0 && j > i ? readme.slice(i, j + END.length) : "";
    if (current === block) {
      console.log("PASS README 事实块与代码/产物一致");
      process.exit(0);
    }
    console.error("FAIL README 事实块过期：跑 `npm run facts` 重新生成");
    process.exit(1);
  }
  const next = applyFacts(readme, block);
  if (next !== readme) {
    writeFileSync(p, next);
    console.log("README 事实块已更新");
  } else {
    console.log("README 事实块已是最新");
  }
}
