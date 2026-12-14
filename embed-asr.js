// 把 asr_bridge.py 重新嵌入 src/modules/00-constants.js 的 ASR_BRIDGE_B64（改了 asr_bridge.py 之后跑一次，再 build）
const fs = require("fs");
const path = require("path");
const dir = __dirname;
const py = fs.readFileSync(path.join(dir, "asr_bridge.py"));
const b64 = py.toString("base64");
const file = path.join(dir, "src", "modules", "00-constants.js");
let src = fs.readFileSync(file, "utf8");
const re = /const ASR_BRIDGE_B64 = "[^"]*";/;
if (!re.test(src)) throw new Error("ASR_BRIDGE_B64 没找到");
src = src.replace(re, `const ASR_BRIDGE_B64 = "${b64}";`);
fs.writeFileSync(file, src);
console.log("embedded", py.length, "bytes ->", b64.length, "b64 chars");
