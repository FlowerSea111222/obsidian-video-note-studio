// 生成 src/modules/05-asr-bridge-data.js：把 asr_bridge.py 内联成 ASR_BRIDGE_B64
// 用法: node scripts/gen-asr.mjs [--check]
//   --check 只校验「生成结果与磁盘文件一致」，不一致 exit 1（测试与 CI 用）
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const PY = "asr_bridge.py";
const OUT = "src/modules/05-asr-bridge-data.js";
const HEAD = "/* 由 scripts/gen-asr.mjs 从 asr_bridge.py 生成（勿手改；改了 python 跑一次 npm run build） */\n";

if (!existsSync(PY)) { console.error("缺少 " + PY); process.exit(1); }
const b64 = readFileSync(PY).toString("base64");
const expected = `${HEAD}const ASR_BRIDGE_B64 = "${b64}";\n`;

if (process.argv.includes("--check")) {
  const cur = existsSync(OUT) ? readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
  if (cur === expected) { console.log("PASS 内嵌 asr_bridge.py 与源文件一致"); process.exit(0); }
  console.error("FAIL 内嵌 asr_bridge.py 与源文件不一致：请运行 node scripts/gen-asr.mjs");
  process.exit(1);
}
writeFileSync(OUT, expected);
console.log("embedded", PY, "->", OUT, `(${b64.length} b64 chars)`);
