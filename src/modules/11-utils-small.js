/* 小型纯工具函数（自动搬出，函数体无 this.） */

function isRealPlayUrl(u) {
  return typeof u === "string" && /^https?:/i.test(u) && u.indexOf("douyin-pc-web/") < 0 && u.indexOf("/uuu_") < 0;
}

function raceTimeout(p, ms, fallback) {
  return Promise.race([
    Promise.resolve(p).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

function escapeHtml(t) {
  return String(t || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isEncryptedSecret(value) {
  return typeof value === "string" && value.startsWith(SECRET_PREFIX);
}

/** 笔记长度 → max_tokens。默认 standard 等于老版本写死的 6000，选别的才有差别 */
function noteMaxTokens(settings) {
  const map = { short: 2500, standard: 6000, deep: 9000 };
  return map[String((settings && settings.noteLen) || "standard")] || 6000;
}

/** 笔记温度：钳到 0–1，非法值回到 0.25（老版本写死的值） */
function noteTemperature(settings) {
  const t = Number(settings && settings.noteTemp);
  if (!isFinite(t)) return 0.25;
  return Math.max(0, Math.min(1, t));
}

function cheapModel(settings, fallback) {
  if (!settings.magpieEnabled) return fallback;
  const m = String(settings.cheapModel || "").trim();
  return m || fallback;
}

function frameHashDistance(a, b) {
  if (!a || !b || !a.length || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) d += 1;
  return d;
}

function killAllProcs() {
  for (const p of LIVE_PROCS) { try { p.kill(); } catch (e) { /* ignore */ } }
  LIVE_PROCS.clear();
}
