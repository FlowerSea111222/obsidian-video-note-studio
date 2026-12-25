const fs = require("fs");
const F = "styles.css";
let s = fs.readFileSync(F, "utf8");
const fails = [];
const rep = (name, a, b) => {
  const n = s.split(a).length - 1;
  if (n !== 1) { fails.push(name + ": " + n); return; }
  s = s.split(a).join(b);
  console.log("ok " + name);
};

/* 允许在 PDF 页面上选中文字（Obsidian 的界面默认 user-select: none，会连带禁掉文本层） */
rep("page selectable", `.vns-pdf-page {
  position: relative;
  background: #fff;`, `.vns-pdf-page {
  position: relative;
  background: #fff;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;`);

rep("textlayer selectable", `.vns-pdf-page .textLayer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  line-height: 1;
  opacity: 1;
  text-size-adjust: none;
  transform-origin: 0 0;
}`, `.vns-pdf-page .textLayer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  line-height: 1;
  opacity: 1;
  text-size-adjust: none;
  transform-origin: 0 0;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}`);

rep("span selectable", `.vns-pdf-page .textLayer span,
.vns-pdf-page .textLayer br {
  color: transparent;
  position: absolute;
  white-space: pre;
  cursor: text;
  transform-origin: 0% 0%;
}`, `.vns-pdf-page .textLayer span,
.vns-pdf-page .textLayer br {
  color: transparent;
  position: absolute;
  white-space: pre;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;
  transform-origin: 0% 0%;
}`);

if (fails.length) { console.error("FAILED:\n" + fails.join("\n")); process.exit(1); }
fs.writeFileSync(F, s, "utf8");
console.log("ok styles");
