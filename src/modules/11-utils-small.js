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
