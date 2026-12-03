// 把 pdfjs-bundle.b64 解包到 %TEMP%\vns-pdfjs-6（供本地 Edge 测试；插件运行时也会做同样的事）
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

const b64 = fs.readFileSync("pdfjs-bundle.b64", "utf8").trim();
const tar = zlib.gunzipSync(Buffer.from(b64, "base64"));
const dir = path.join(os.tmpdir(), "vns-pdfjs-6");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
let off = 0;
let count = 0;
while (off + 512 <= tar.length) {
  const header = tar.subarray(off, off + 512);
  let zero = true;
  for (let i = 0; i < 512; i += 1) { if (header[i] !== 0) { zero = false; break; } }
  if (zero) break;
  const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
  const size = parseInt(header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim() || "0", 8) || 0;
  const start = off + 512;
  if (name && !name.includes("..")) {
    const target = path.join(dir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, tar.subarray(start, start + size));
    count += 1;
  }
  off = start + Math.ceil(size / 512) * 512;
}
console.log("unpacked", count, "files to", dir);
