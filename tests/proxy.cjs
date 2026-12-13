// 本机媒体服务的行为测试（真的起服务 + 真的发请求），不是对源码做正则。
// 目标：令牌缺失/错误 → 403；Host 不是回环 → 403；网页来源 → 403；未登记路径 → 403；路径穿越 → 404。
const fs = require("fs");
const path = require("path");
const http = require("http");

// 模块化之后函数可能住在 src/modules/*.js 里：按构建同样的顺序拼出「逻辑源码」
const modDir = path.join(__dirname, "..", "src", "modules");
const modFiles = fs.existsSync(modDir)
  ? fs.readdirSync(modDir).filter((f) => f.endsWith(".js")).sort().sort((a, b) => (a === "00a-imports.js" ? -1 : b === "00a-imports.js" ? 1 : 0))
  : [];
const src = modFiles.map((f) => fs.readFileSync(path.join(modDir, f), "utf8")).join("\n")
  + "\n" + fs.readFileSync(path.join(__dirname, "..", "src", "main.js"), "utf8").replace(/\r\n/g, "\n")
  + "\n" + fs.readFileSync(path.join(__dirname, "..", "src", "douyin-page.js"), "utf8").replace(/\r\n/g, "\n");

function sliceBraced(from) {
  const open = src.indexOf("{", from);
  if (open < 0) return "";
  let d = 0;
  for (let j = open; j < src.length; j += 1) {
    if (src[j] === "{") d += 1;
    else if (src[j] === "}") { d -= 1; if (!d) return src.slice(from, j + 1); }
  }
  return "";
}

function sliceMethod(name) {
  const re = new RegExp(`\\n  (async )?${name}\\s*\\(`, "m");
  const m = re.exec(src);
  if (!m) return "";
  const body = sliceBraced(m.index + 1).replace(/^\s+/, "");
  // 类里的方法简写要转成独立函数声明才能 eval
  return body.replace(new RegExp(`^(async )?${name}`), (s, a) => (a ? "async function " : "function ") + name);
}

function sliceFunction(name) {
  const re = new RegExp(`\\nfunction ${name}\\s*\\(`, "m");
  const m = re.exec(src);
  if (!m) return "";
  return sliceBraced(m.index + 1).replace(/^\s+/, "");
}

const mimeFn = sliceFunction("mimeForPath");
const proxyFn = sliceMethod("ensureMediaProxy");
if (!mimeFn || !proxyFn) { console.error("抽不到 mimeForPath / ensureMediaProxy"); process.exit(2); }

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; failures.push(name + (extra ? ` | ${extra}` : "")); console.log(`FAIL ${name}${extra ? " | " + extra : ""}`); }
}

const factory = new Function(
  "require", "console", "nodeFs", "nodePath", "nodeOs",
  `${mimeFn}\n${proxyFn}\nreturn function(){ return ensureMediaProxy.call(this); };`,
);
const plugin = {
  _localAllowed: new Set(),
  _pdfjsDir: path.join(__dirname, "..", "pdfjs-nonexistent"),
  register() {},
  manifest: { id: "video-note-studio" },
};
// 源码已把 fs/path/os 提升为顶层常量，这里同步注入（原来只注入 require）
const runProxy = factory(require, { debug() {}, log() {}, error: console.error }, fs, path, require("os"));

function get(port, pathAndQuery, headers) {
  return new Promise((resolve) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: pathAndQuery, method: "GET", headers: headers || {} },
      (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); },
    );
    req.on("error", () => resolve(0));
    req.end();
  });
}

(async () => {
  const port = await runProxy.call(plugin);
  const token = plugin._proxyToken;
  ok("S1 服务只监听 127.0.0.1 且有 48 位令牌", port > 0 && /^[0-9a-f]{48}$/.test(token), `${port} / ${token && token.length}`);

  ok("S2 无令牌访问 /local → 403", (await get(port, "/local?p=" + encodeURIComponent(__filename))) === 403);
  ok("S3 错令牌访问 /local → 403", (await get(port, "/local?p=x&t=" + "0".repeat(48))) === 403);
  ok("S4 带令牌但路径未登记 → 403", (await get(port, "/local?p=" + encodeURIComponent(__filename) + "&t=" + token)) === 403);

  plugin._localAllowed.add(__filename.toLowerCase());
  ok("S5 登记过的路径 + 正确令牌 → 200", (await get(port, "/local?p=" + encodeURIComponent(__filename) + "&t=" + token)) === 200);
  ok("S6 同样的路径去掉令牌 → 403", (await get(port, "/local?p=" + encodeURIComponent(__filename))) === 403);

  ok("S7 Host 不是回环 → 403", (await get(port, "/local?t=" + token, { Host: "evil.example.com" })) === 403);
  ok("S8 网页来源 Origin → 403", (await get(port, "/local?t=" + token, { Origin: "https://evil.example.com" })) === 403);
  ok("S9 本机回环 Origin → 非 403", (await get(port, "/local?t=" + token, { Origin: "app://obsidian.md" })) !== 403);

  ok("S10 非 GET/HEAD 方法 → 405", (await new Promise((resolve) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/local?t=" + token, method: "POST", headers: { "Content-Length": 0 } },
      (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    req.on("error", () => resolve(0));
    req.end();
  })) === 405);

  ok("S11 /pdfjs 无令牌段 → 403", (await get(port, "/pdfjs/pdf.min.mjs")) === 403);
  ok("S12 /pdfjs 编码穿越 → 404", (await get(port, "/pdfjs/" + token + "/..%2f..%2fsrc/main.js")) === 404);
  ok("S12b /pdfjs 裸穿越不会拿到源码", (await get(port, "/pdfjs/" + token + "/../../src/main.js")) >= 400);

  const noTokenMedia = await get(port, "/media?u=" + encodeURIComponent("https://x.bilivideo.com/a.mp4"));
  ok("S13 /media 无令牌 → 403", noTokenMedia === 403);

  // 关闭后端口必须释放
  plugin._mediaProxy.closeAllConnections?.();
  plugin._mediaProxy.close();
  await new Promise((r) => setTimeout(r, 120));
  const after = await get(port, "/local?t=" + token);
  ok("S14 close 之后端口不再提供服务", after === 0, String(after));

  try { fs.rmSync(plugin._pdfjsDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  console.log(`\n${pass} passed / ${fail} failed  (共 ${pass + fail} 项)`);
  if (fail) { console.log("失败项：\n" + failures.join("\n")); process.exit(1); }
  process.exit(0);
})().catch((e) => { console.error("异常：", e && e.stack ? e.stack : e); process.exit(2); });
