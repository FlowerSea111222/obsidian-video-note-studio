// 构建：src/main.js（可读源码）→ main.js（压缩产物，社区分发用）
// 只做“压缩”不做“打包”：require("obsidian") 等一律保持原样，产物仍是单文件 CommonJS。
// 内嵌资源：asr_bridge（源码里就是 base64）+ pdf.js 阅读器（构建时从 pdfjs-bundle.b64 内联）。
// 注意：这里用 esbuild.build(stdin) 而不是 transform()——大输入时 transform 在 Windows 上
// 会因临时目录清理失败报 “Access is denied”。
import { readFileSync, writeFileSync, statSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import * as esbuild from "esbuild";

const SRC = "src/main.js";
const OUT = "main.js";
const BUNDLE_FILE = "pdfjs-bundle.b64";
const MARK = '"__PDFJS_BUNDLE_B64__"';
const BANNER = "/* Video Note Studio — 由 src/main.js 压缩生成，请勿直接编辑（源码见仓库 src/main.js） */";

if (!existsSync(BUNDLE_FILE)) {
  console.log("没有 " + BUNDLE_FILE + "，先生成…");
  execFileSync(process.execPath, ["tools/build-pdfjs-bundle.mjs"], { stdio: "inherit" });
}
const pdfjsB64 = readFileSync(BUNDLE_FILE, "utf8").trim();

let source = readFileSync(SRC, "utf8");
if (source.indexOf(MARK) < 0) {
  console.error("src/main.js 里找不到 PDFJS 占位符 " + MARK);
  process.exit(1);
}
source = source.replace(MARK, JSON.stringify(pdfjsB64));

const t0 = Date.now();
const result = await esbuild.build({
  stdin: { contents: source, loader: "js", sourcefile: "main.js", resolveDir: process.cwd() },
  write: false,
  minify: true,
  format: "cjs",
  target: "node18",
  platform: "node",
  legalComments: "inline",
  charset: "utf8",
  sourcemap: false,
});

const code = BANNER + "\n" + result.outputFiles[0].text;

// 产物自检
const asrB64 = /const ASR_BRIDGE_B64 = "([A-Za-z0-9+/=]{40})/.exec(source);
const asrHead = asrB64 ? asrB64[1] : "";
const pdfHead = pdfjsB64.slice(0, 64);
const checks = [
  ["module.exports", /module\.exports\s*=/.test(code)],
  ["内嵌转录脚本", asrHead.length > 0 && code.includes(asrHead)],
  ["内嵌 PDF 阅读器", pdfHead.length > 0 && code.includes(pdfHead)],
  ["PDF 阅读器路由", code.includes("/pdfjs/viewer.html")],
  ["协议处理器注册", code.includes("registerObsidianProtocolHandler")],
  ["插件生命周期", code.includes("onload") && code.includes("onunload")],
];
const bad = checks.filter(([, ok]) => !ok).map(([n]) => n);
if (bad.length) {
  console.error("构建产物校验失败：" + bad.join("、"));
  process.exit(1);
}

writeFileSync(OUT, code, "utf8");
const before = statSync(SRC).size;
const after = statSync(OUT).size;
const kb = (n) => (n / 1024).toFixed(1);
console.log(
  `构建完成：${SRC} ${kb(before)} KB + pdf.js ${kb(pdfjsB64.length)} KB(base64) → ${OUT} ${kb(after)} KB，${Date.now() - t0} ms`,
);
