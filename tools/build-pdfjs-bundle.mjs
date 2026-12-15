// 把 pdf.js（含完整 viewer 依赖）打包成「tar → gzip → base64」，供 build.mjs 内联进 main.js
// 用法：node tools/build-pdfjs-bundle.mjs
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, relative, dirname } from "node:path";

const ROOT = process.cwd();
const PDFJS = join(ROOT, "node_modules", "pdfjs-dist");
const VIEWER = join(ROOT, "pdf-viewer");
const OUT = join(ROOT, "pdfjs-bundle.b64");

if (!existsSync(PDFJS)) {
  console.error("没装 pdfjs-dist，先 npm i -D pdfjs-dist");
  process.exit(1);
}

const entries = [];
function add(abs, name) {
  const st = statSync(abs);
  if (!st.isFile()) return;
  entries.push({ name, data: readFileSync(abs), mode: 0o644 });
}
function addDir(absDir, prefix) {
  let list = [];
  try { list = readdirSync(absDir, { withFileTypes: true }); } catch (e) { return; }
  // 按名字排序：目录枚举顺序随文件系统而变，不排序会让 tar/gzip/base64 在 Linux 与 Windows 上生成不同字节的 pdfjs.pack（CI 三平台 facts 校验因此漂移）
  list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of list) {
    const abs = join(absDir, e.name);
    const name = `${prefix}/${e.name}`;
    if (e.isDirectory()) addDir(abs, name);
    else add(abs, name);
  }
}

// 自己写的阅读器外壳
add(join(VIEWER, "viewer.html"), "viewer.html");
add(join(VIEWER, "viewer.js"), "viewer.js");
add(join(VIEWER, "viewer.css"), "viewer.css");

// pdf.js 核心
add(join(PDFJS, "build", "pdf.min.mjs"), "pdf.min.mjs");
add(join(PDFJS, "build", "pdf.worker.min.mjs"), "pdf.worker.min.mjs");
add(join(PDFJS, "web", "pdf_viewer.mjs"), "pdf_viewer.mjs");
add(join(PDFJS, "web", "pdf_viewer.css"), "pdf_viewer.css");
// 中文等 CID 字体需要 cmaps；缺失会显示空白
addDir(join(PDFJS, "cmaps"), "cmaps");
addDir(join(PDFJS, "standard_fonts"), "standard_fonts");
// JBIG2 / JPEG2000 / ICC 需要 wasm，缺了会出现「图片/色块缺失」
addDir(join(PDFJS, "wasm"), "wasm");
addDir(join(PDFJS, "iccs"), "iccs");

// ---- 极简 tar 写入 ----
function tarHeader(name, size, mode) {
  const buf = Buffer.alloc(512, 0);
  buf.write(name, 0, 100, "utf8");
  buf.write(mode.toString(8).padStart(7, "0") + "\0", 100, 8, "ascii");
  buf.write("0000000\0", 108, 8, "ascii");
  buf.write("0000000\0", 116, 8, "ascii");
  buf.write(size.toString(8).padStart(11, "0") + "\0", 124, 12, "ascii");
  buf.write("00000000000\0", 136, 12, "ascii");
  buf.write("        ", 148, 8, "ascii");
  buf.write("0", 156, 1, "ascii");
  buf.write("ustar\0", 257, 6, "ascii");
  buf.write("00", 263, 2, "ascii");
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += buf[i];
  buf.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
  return buf;
}

const parts = [];
for (const e of entries) {
  if (e.data.length > 8 * 1024 * 1024) { console.error("文件太大：" + e.name); process.exit(1); }
  parts.push(tarHeader(e.name, e.data.length, e.mode));
  parts.push(e.data);
  const pad = (512 - (e.data.length % 512)) % 512;
  if (pad) parts.push(Buffer.alloc(pad, 0));
}
parts.push(Buffer.alloc(1024, 0));
const tar = Buffer.concat(parts);
const gz = gzipSync(tar, { level: 9 });
const b64 = gz.toString("base64");

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, b64, "utf8");

const mb = (n) => (n / 1048576).toFixed(2) + " MB";
console.log(`文件 ${entries.length} 个`);
console.log(`tar ${mb(tar.length)} → gzip ${mb(gz.length)} → base64 ${mb(b64.length)}`);
console.log(`已写入 ${relative(ROOT, OUT)}`);
