// 构建：src/main.js（可读源码）→ main.js（压缩产物，社区分发用）
// 只做“压缩”不做“打包”：require("obsidian") 等一律保持原样，产物仍是单文件 CommonJS。
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { transform } from "esbuild";

const SRC = "src/main.js";
const OUT = "main.js";
const BANNER = "/* Video Note Studio — 由 src/main.js 压缩生成，请勿直接编辑（源码见仓库 src/main.js） */";

const source = readFileSync(SRC, "utf8");
const t0 = Date.now();
const result = await transform(source, {
  loader: "js",
  format: "cjs",
  target: "node18",
  platform: "node",
  minify: true,
  minifySyntax: true,
  minifyWhitespace: true,
  minifyIdentifiers: true,
  legalComments: "inline",
  charset: "utf8",
  sourcemap: false,
});

// 压缩后必须仍然导出插件类，且内嵌资源完整，否则直接失败
const code = BANNER + "\n" + result.code;
const b64 = /const ASR_BRIDGE_B64 = "([A-Za-z0-9+/=]{40})/.exec(source);
const b64Head = b64 ? b64[1] : "";
const checks = [
  ["module.exports", /module\.exports\s*=/.test(code)],
  ["内嵌转录脚本", b64Head.length > 0 && code.includes(b64Head)],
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
console.log(`构建完成：${SRC} ${kb(before)} KB → ${OUT} ${kb(after)} KB（-${((1 - after / before) * 100).toFixed(1)}%），${Date.now() - t0} ms`);
