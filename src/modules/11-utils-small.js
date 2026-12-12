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
/* 材料预算：超长材料按「头 30% + 均匀抽样 + 尾 30%」裁剪，保住开头结论与结尾结论 */
function budgetMaterial(text, budget) {
  const s = String(text || "");
  const max = Number(budget) > 0 ? Math.max(4000, Math.min(200000, Math.round(Number(budget)))) : 26000;
  if (s.length <= max) return { text: s, trimmed: false, omitted: 0 };
  const headLen = Math.floor(max * 0.3);
  const tailLen = Math.floor(max * 0.3);
  const midBudget = max - headLen - tailLen;
  const head = s.slice(0, headLen);
  const tail = s.slice(s.length - tailLen);
  const mid = s.slice(headLen, s.length - tailLen);
  const paras = mid.split(/\n{2,}/).filter((x) => x.trim());
  const total = paras.reduce((a, x) => a + x.length + 2, 0);
  const stride = Math.max(1, Math.round(total / Math.max(1, midBudget)));
  const kept = [];
  let used = 0;
  for (let k = 0; k < paras.length; k++) {
    if (k % stride !== 0) continue;
    const x = paras[k];
    if (used + x.length + 2 > midBudget) break;
    kept.push(x);
    used += x.length + 2;
  }
  const midText = kept.length ? kept.join("\n\n") : mid.slice(0, midBudget);
  if (!kept.length) used = midText.length;
  const omitted = Math.max(0, s.length - head.length - tail.length - used);
  return { text: head + "\n\n［已省略约 " + omitted + " 字］\n\n" + midText + "\n\n" + tail, trimmed: true, omitted };
}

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
