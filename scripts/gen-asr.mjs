// 生成 src/modules/05-asr-bridge-data.js：把 asr_bridge.py 先 gzip 再 base64 内联成 ASR_BRIDGE_B64
//   （原样 base64 约 45KB；gzip 后约 15KB，main.js 体积明显变小；运行时用 zlib.gunzipSync 解回）
// 用法: node scripts/gen-asr.mjs [--check]
//   --check 只校验「磁盘上的内嵌数据解压后与 asr_bridge.py 逐字节一致」，不一致 exit 1（测试与 CI 用）
//   不比对压缩后的字节：不同 Node / zlib 版本压缩结果可能略有差异，语义一致才算数
import fs from "node:fs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";

const PY = "asr_bridge.py";
const OUT = "src/modules/05-asr-bridge-data.js";
const HEAD = "/* 由 scripts/gen-asr.mjs 从 asr_bridge.py 生成（勿手改；改了 python 跑一次 npm run build） */\n";

if (!existsSync(PY)) { console.error("缺少 " + PY); process.exit(1); }
const pyBuf = readFileSync(PY);

if (process.argv.includes("--check")) {
  const cur = existsSync(OUT) ? readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
  const m = cur.match(/^const ASR_BRIDGE_B64 = "([A-Za-z0-9+/=]+)";$/m);
  let same = false;
  if (m && cur.indexOf(HEAD.trim()) === 0) {
    try { const wm = cur.match(/^const WHISPER_CPP_ENGINE_B64 = "([A-Za-z0-9+/=]+)";$/m); same = gunzipSync(Buffer.from(m[1], "base64")).equals(pyBuf) && !!wm && gunzipSync(Buffer.from(wm[1], "base64")).equals(fs.existsSync("whisper_cpp_engine.py") ? fs.readFileSync("whisper_cpp_engine.py") : Buffer.alloc(0)); } catch (e) { same = false; }
  }
  if (same) { console.log("PASS 内嵌 asr_bridge.py 与源文件一致"); process.exit(0); }
  console.error("FAIL 内嵌 asr_bridge.py 与源文件不一致：请运行 node scripts/gen-asr.mjs");
  process.exit(1);
}
const gz = gzipSync(pyBuf, { level: 9 });
const b64 = gz.toString("base64");
const wsrc = "whisper_cpp_engine.py";
const wbuf = existsSync(wsrc) ? readFileSync(wsrc) : Buffer.alloc(0);
const wgz = gzipSync(wbuf, { level: 9 });
const wb64 = wgz.toString("base64");
const expected = `${HEAD}const ASR_BRIDGE_B64 = "${b64}";\nconst WHISPER_CPP_ENGINE_B64 = "${wb64}";\n`;
writeFileSync(OUT, expected);
console.log("embedded", PY, "+", wsrc, "->", OUT, `(${b64.length}+${wb64.length} b64 chars)`);
