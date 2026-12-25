const fs = require("fs");
const F = "src/main.js";
let s = fs.readFileSync(F, "utf8");
const crlf = s.indexOf("\r\n") >= 0;
if (crlf) s = s.replace(/\r\n/g, "\n");
const fails = [];
const rep = (name, a, b) => {
  const n = s.split(a).length - 1;
  if (n !== 1) { fails.push(name + ": " + n); return; }
  s = s.split(a).join(b);
  console.log("ok " + name);
};

/* 1) 工具栏加「复制本页」「复制全文」 */
rep("copy buttons", `    mkBtn("适宽", () => { state.fit = "width"; draw(); }, "适合宽度");
    mkBtn("整页", () => { state.fit = "page"; draw(); }, "整页显示");`, `    mkBtn("适宽", () => { state.fit = "width"; draw(); }, "适合宽度");
    mkBtn("整页", () => { state.fit = "page"; draw(); }, "整页显示");
    const copyBtn = mkBtn("复制本页", () => copyPage(), "把本页文字复制到剪贴板");
    mkBtn("复制全文", () => copyAll(), "把整份 PDF 的文字复制到剪贴板");`);

/* 2) 文本提取 + 复制实现（放在 draw 之前） */
rep("copy impl", `    const draw = async () => {`, `    const pageText = async (p) => {
      const page = await state.doc.getPage(p);
      const tc = await page.getTextContent();
      let out = "";
      for (const it of tc.items || []) {
        out += it.str || "";
        if (it.hasEOL) out += "\\n";
      }
      return out;
    };
    const doCopy = async (text, what) => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
        else throw new Error("no clipboard api");
        new Notice(\`已复制\${what}（\${text.length} 字）\`, 4000);
      } catch (e) {
        // 兜底：临时 textarea + execCommand
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.cssText = "position:fixed;left:-9999px";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          if (!ok) throw new Error("execCommand 失败");
          new Notice(\`已复制\${what}（\${text.length} 字）\`, 4000);
        } catch (e2) {
          new Notice("复制失败：" + ((e2 && e2.message) || e2), 8000);
        }
      }
    };
    const copyPage = async () => {
      if (!state.doc) return;
      try {
        copyBtn.disabled = true;
        const text = (await pageText(state.page)).trim();
        if (!text) { new Notice("这一页没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, \`第 \${state.page} 页文字\`);
      } finally { copyBtn.disabled = false; }
    };
    const copyAll = async () => {
      if (!state.doc) return;
      try {
        let text = "";
        for (let p = 1; p <= state.doc.numPages; p += 1) {
          text += (await pageText(p)) + "\\n\\n";
        }
        text = text.trim();
        if (!text) { new Notice("这份 PDF 没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, \`全文（\${state.doc.numPages} 页）\`);
      } finally { /* ignore */ }
    };

    const draw = async () => {`);

if (fails.length) { console.error("FAILED:\n" + fails.join("\n")); process.exit(1); }
fs.writeFileSync(F, crlf ? s.replace(/\n/g, "\r\n") : s, "utf8");
console.log("WROTE", s.length);
