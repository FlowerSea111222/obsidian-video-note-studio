// 诊断日志：把插件里被 catch 吞掉的错误留一份环形缓冲，设置页可以查看/复制。
// 用法：main.js 顶部 require 一次并 install()；不用改任何 console.debug 调用点。
const CAP = 200;

const ring = [];
let seq = 0;
let installed = false;
let restore = null;

function safe(v) {
  if (typeof v === "string") return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try { return JSON.stringify(v); } catch (e) { return String(v); }
}

function push(level, msg) {
  seq += 1;
  const t = new Date();
  ring.push({
    n: seq,
    at: t.toTimeString().slice(0, 8),
    level,
    msg: String(msg).slice(0, 400),
  });
  if (ring.length > CAP) ring.shift();
}

function recent(n) { return ring.slice(-(n || 30)); }
function clear() { ring.length = 0; }
function dump(n) { return recent(n).map((x) => `${x.at} ${x.level.toUpperCase()} ${x.msg}`).join("\n"); }

/**
 * 接管 console.debug/warn/error：只记录带 [vns] 前缀的，其余原样放行。
 * 卸载时 restore() 还原，不影响 Obsidian 自己的日志。
 */
function install() {
  if (installed) return;
  const orig = { debug: console.debug, warn: console.warn, error: console.error };
  const wrap = (level) => function (...args) {
    try {
      const s = args.map(safe).join(" ");
      if (s.indexOf("[vns]") >= 0) push(level, s.replace(/\[vns\]\s*/g, ""));
    } catch (e) { /* 记录失败不能影响主流程 */ }
    return orig[level].apply(console, args);
  };
  console.debug = wrap("debug");
  console.warn = wrap("warn");
  console.error = wrap("error");
  installed = true;
  restore = () => {
    console.debug = orig.debug;
    console.warn = orig.warn;
    console.error = orig.error;
    installed = false;
    restore = null;
  };
}

function uninstall() { if (restore) restore(); }

module.exports = { install, uninstall, push, recent, clear, dump, CAP };
