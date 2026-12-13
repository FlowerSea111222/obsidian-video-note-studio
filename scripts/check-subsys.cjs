#!/usr/bin/env node
/**
 * 子系统模块的依赖注入检查（1.9.5）
 *
 * visual.js / asr.js / douyin-page.js 是 `require` 进来的独立模块，
 * 入口作用域里的函数（vnsNotice、favCountLabel…）它们拿不到，只能从 `SUBSYS_TOOLS` 注入。
 * 少注入一个，运行时就 `ReferenceError`——2026-12-13 就是这么把「读画面文字 / 字幕转写」整块搞坏的，
 * 而当时 372 条源码正则契约全绿。
 *
 * 做法：剥掉注释和字符串后，找模块里的「裸函数调用」（前面不是点号的 name( ），
 * 排除：模块内自己声明的（const/let/var/function/class、形参、从 h 解构出来的、require 的），
 * 剩下的如果「在入口/其他模块里确实定义过」，却没有注入，就是漏注入。
 *
 * 用法：
 *   node scripts/check-subsys.cjs            # 检查，违规退出码 1
 *   node scripts/check-subsys.cjs --self-test  # 自检：故意漏注入一个，必须被抓到
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const MODULES = ["src/visual.js", "src/asr.js", "src/douyin-page.js"];

const GLOBALS = new Set([
  "console", "JSON", "Math", "Date", "String", "Number", "Boolean", "Object", "Array", "Promise",
  "Set", "Map", "WeakMap", "WeakSet", "Error", "TypeError", "RangeError", "RegExp", "Buffer",
  "URL", "URLSearchParams", "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURIComponent",
  "decodeURIComponent", "setTimeout", "clearTimeout", "setInterval", "clearInterval",
  "require", "module", "exports", "process", "window", "document", "navigator", "fetch",
  "AbortController", "TextEncoder", "TextDecoder", "structuredClone", "queueMicrotask",
  "Uint8Array", "Int8Array", "Uint16Array", "Int32Array", "Uint32Array", "Float32Array",
  "ArrayBuffer", "DataView", "Blob", "File", "Image", "Audio", "requestAnimationFrame",
  "cancelAnimationFrame", "performance", "crypto", "atob", "btoa",
  // 语言关键字伪装成调用的形态
  "if", "for", "while", "switch", "catch", "return", "typeof", "new", "function", "await",
  "void", "delete", "in", "of", "do", "else", "try", "finally", "yield", "super", "this",
]);

const KEYWORDS = GLOBALS;

/** 去掉注释与字符串字面量，避免把注释/提示文案里的 name( 当成调用 */
function stripNoise(src) {
  return String(src)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n\r]*/g, " ")
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, "``")
    .replace(/'(?:\\[\s\S]|[^'\\\n])*'/g, "''")
    .replace(/"(?:\\[\s\S]|[^"\\\n])*"/g, '""');
}

/** 从 src/main.js 里取 SUBSYS_TOOLS 注入了哪些名字 */
function toolNamesFrom(mainSrc) {
  const start = mainSrc.indexOf("const SUBSYS_TOOLS = {");
  if (start < 0) throw new Error("src/main.js 里找不到 SUBSYS_TOOLS");
  const end = mainSrc.indexOf("};", start);
  const body = mainSrc.slice(start + "const SUBSYS_TOOLS = {".length, end);
  return new Set(
    body
      .split(/\r?\n/)
      .map((l) => l.replace(/\/\/.*$/, ""))
      .join(",")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => /^[A-Za-z_$][\w$]*$/.test(x)),
  );
}

/** 在入口/模块/lib 里「定义过」的顶层名字：这些才可能是漏注入的候选 */
function definedNames(sources) {
  const out = new Set();
  const cleaned = sources.map(stripNoise).join("\n");
  for (const re of [
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g,
    /\bclass\s+([A-Za-z_$][\w$]*)/g,
  ]) {
    for (const m of cleaned.matchAll(re)) out.add(m[1]);
  }
  return out;
}

/** 模块内部的局部名字：h 解构出来的 + 自己声明的 + 形参 + require 的 */
function localNames(modSrc) {
  const src = stripNoise(modSrc);
  const out = new Set();
  // 从 h 解构（可能跨行）
  for (const m of src.matchAll(/const\s*\{([\s\S]*?)\}\s*=\s*h\s*;/g)) {
    for (const part of m[1].split(",")) {
      const name = part.split(":")[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) out.add(name);
    }
  }
  // 自己声明
  for (const re of [
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g,
    /\bclass\s+([A-Za-z_$][\w$]*)/g,
    /\b(?:for|of)\s*\(\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)/g,
  ]) {
    for (const m of src.matchAll(re)) out.add(m[1]);
  }
  // 解构赋值：const { a, b } = x / const [a, b] = x
  for (const m of src.matchAll(/(?:const|let|var)\s*[\{\[](?![^}\]]*=\s*h\s*;)([\s\S]*?)[\}\]]\s*=/g)) {
    for (const part of m[1].split(",")) {
      const name = part.split(":")[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) out.add(name);
    }
  }
  // 形参：function x(a,b) / (a, b) => / foo(a, b) {
  for (const m of src.matchAll(/\(([^()]{0,200})\)\s*(?:=>|\{)/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().replace(/=.*$/, "").replace(/^\.\.\./, "").trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) out.add(name);
    }
  }
  // 单个参数的箭头函数：x => ...
  for (const m of src.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*=>/g)) out.add(m[1]);
  // require 的本地名
  for (const m of src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\s*\(/g)) out.add(m[1]);
  return out;
}

/** 找裸函数调用（前面不是 . 或标识符字符） */
function bareCalls(modSrc) {
  const src = stripNoise(modSrc);
  const calls = new Set();
  for (const m of src.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
    const name = m[1];
    if (KEYWORDS.has(name)) continue;
    calls.add(name);
  }
  return calls;
}

/** 返回 [{ file, name }] */
function checkModule(modRel, { tools, defined, sources }) {
  const modSrc = fs.readFileSync(path.join(ROOT, modRel), "utf8");
  const local = localNames(modSrc);
  const violations = [];
  for (const name of bareCalls(modSrc)) {
    if (local.has(name) || tools.has(name) || GLOBALS.has(name)) continue;
    // 只有在入口/其它模块里确实定义过的才算「漏注入」，避免把浏览器/Electron 注入的全局误报
    if (!defined.has(name)) continue;
    violations.push({ file: modRel, name });
  }
  return violations;
}

function run({ quiet } = {}) {
  // 老版本自检在 process.exit 前没删临时文件，这里清一下历史残留
  try { fs.unlinkSync(path.join(ROOT, ".tmp-subsys-fixture.js")); } catch (e) { /* 没有就算了 */ }
  const mainSrc = fs.readFileSync(path.join(ROOT, "src/main.js"), "utf8");
  const libDir = path.join(ROOT, "src", "lib");
  const sources = [
    mainSrc,
    ...fs.readdirSync(path.join(ROOT, "src", "modules")).filter((f) => f.endsWith(".js"))
      .map((f) => fs.readFileSync(path.join(ROOT, "src", "modules", f), "utf8")),
    ...(fs.existsSync(libDir) ? fs.readdirSync(libDir).filter((f) => f.endsWith(".js"))
      .map((f) => fs.readFileSync(path.join(libDir, f), "utf8")) : []),
  ];
  const tools = toolNamesFrom(mainSrc);
  const defined = definedNames(sources);
  const all = [];
  for (const m of MODULES) all.push(...checkModule(m, { tools, defined, sources }));
  if (!quiet) {
    for (const v of all) console.log(`FAIL ${v.file} 调用了 ${v.name}()，但它不在 SUBSYS_TOOLS 里（运行时会 ReferenceError）`);
    console.log(`${all.length ? "FAIL" : "PASS"} 子系统依赖注入检查：${MODULES.length} 个模块，注入 ${tools.size} 个名字，漏注入 ${all.length} 个`);
  }
  return all;
}

/* ---------------- CLI ---------------- */
if (require.main === module) {
  const selfTest = process.argv.includes("--self-test");
  if (selfTest) {
    // 自检：构造一个「模块里调用了入口函数但没注入」的假样本，检查器必须抓到
    const tools = new Set(["ensureFolder"]);
    const defined = new Set(["ensureFolder", "vnsNotice", "favCountLabel"]);
    const fake = `module.exports = function build(h) {
      const { ensureFolder } = h;
      return {
        async demo() {
          ensureFolder(1);
          vnsNotice("x");        // ← 漏注入
          this.favCountLabel(1); // 带 this 的不算裸调用
        },
      };
    };`;
    const tmp = path.join(ROOT, ".tmp-subsys-fixture.js");
    fs.writeFileSync(tmp, fake);
    let violations = [];
    try {
      violations = checkModule(".tmp-subsys-fixture.js", { tools, defined, sources: [fake] });
    } finally {
      // 注意：不能在这个 try 里 process.exit——finally 会来不及跑，临时文件就留下了
      try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    }
    const caught = violations.some((v) => v.name === "vnsNotice");
    const noFalsePositive = !violations.some((v) => v.name === "ensureFolder" || v.name === "favCountLabel");
    if (caught && noFalsePositive) {
      console.log("PASS 自检：漏注入的 vnsNotice 被抓到，带 this 的调用没误报");
      process.exit(0);
    }
    console.error("FAIL 自检：caught=" + caught + " noFalsePositive=" + noFalsePositive, JSON.stringify(violations));
    process.exit(1);
  }
  const violations = run();
  process.exit(violations.length ? 1 : 0);
}

module.exports = { toolNamesFrom, definedNames, localNames, bareCalls, checkModule, run, stripNoise };
