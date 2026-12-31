import { api, getActiveTab, getTab, openOptionsPage, isRestrictedUrl } from "../lib/browser.js";
import {
  SITE_PROFILES,
  siteForUrl,
  siteDisplayLabel,
  cookieDomainsFor,
} from "../lib/sites.js";
import {
  requestSitePermissions,
  readSiteCookies,
  defaultSelectedKeys,
  cookieKey,
  selectedCookies,
  toCookieHeader,
  groupCookiesByDomain,
  formatExpiry,
  cookieSummary,
  resolveCookieStoreId,
  isUsefulLoginCookie,
  isTruncatedCookie,
  detectLoginState,
  cookiePartitionKey,
} from "../lib/cookies.js";
import { getSettings, saveSettings } from "../lib/settings.js";
import { getBridgeStatus, pairBridge, sendCookies, openNote, subscribeBridgeEvents } from "../lib/bridge.js";

const $ = (id) => document.getElementById(id);

const state = {
  settings: null,
  tab: null,
  site: null,
  selection: "",
  view: "main",
  bridge: null,
  events: null,
  eventsPort: 0,
  capture: null,
  loading: false,
  result: null,
};

function toast(message, type = "ok") {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast show${type === "error" ? " error" : ""}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    el.className = "toast";
  }, 2600);
}

function show(el, visible) {
  if (!el) return;
  el.classList.toggle("hidden", !visible);
}

function setPageError(message) {
  const box = $("pageError");
  if (!message) {
    show(box, false);
    return;
  }
  $("pageErrorText").textContent = message;
  show(box, true);
}

function setCookieError(message) {
  const box = $("cookieError");
  if (!message) {
    show(box, false);
    return;
  }
  $("cookieErrorText").textContent = message;
  show(box, true);
}

function setConnectionError(message) {
  const box = $("connectionError");
  if (!message) {
    show(box, false);
    return;
  }
  $("connectionErrorText").textContent = message;
  show(box, true);
}

function setClipBusy(busy) {
  $("clipBtn").disabled = busy;
  $("clipSelectionBtn").disabled = busy;
  if (busy) {
    $("clipBtn").textContent = "正在提取页面…";
  } else {
    $("clipBtn").textContent = "剪藏为笔记";
  }
}

async function renderBridge() {
  const pill = $("statusBtn");
  const text = $("statusText");
  text.textContent = "检测中";
  pill.className = "status-pill";
  let status;
  try {
    status = await getBridgeStatus(state.settings);
  } catch (e) {
    status = { connected: false, paired: false, bridge: null, error: e.code || "ERROR" };
  }
  state.bridge = status;
  if (status.connected) {
    text.textContent = "已连接";
    pill.className = "status-pill ok";
    const who = status.status && status.status.client && status.status.client.name ? ` · 会话：${status.status.client.name}` : "";
    pill.title = `已连接 Video Note Studio（端口 ${status.port}${status.status && status.status.version ? ` · v${status.status.version}` : ""}${who}）`;
    show($("connectionPanel"), false);
  } else {
    text.textContent = status.bridge ? (status.paired ? "连接失效" : "未配对") : "插件未运行";
    pill.className = "status-pill warn";
    pill.title = status.bridge ? "发现本机插件，但还没有配对" : "没有发现本机 Video Note Studio 插件";
    show($("connectionPanel"), true);
    if (status.bridge) {
      $("connectionTitle").textContent = status.paired ? "重新连接 Video Note Studio" : "连接 Video Note Studio";
      $("connectionSub").textContent = `已发现本机插件（端口 ${status.port}）。复制插件设置里的配对码，粘贴到下面。`;
    } else {
      $("connectionTitle").textContent = "连接 Video Note Studio";
      $("connectionSub").textContent = "没有发现本机插件。请确认 Obsidian 正在运行，并开启插件的「浏览器扩展桥接」。";
    }
  }
  renderRecent();
  updateSendState();
  syncBridgeEvents(status);
}

// Live push instead of periodic polling: one SSE stream per popup, re-opened
// only when the port/token changes; closed with the popup so it cannot leak.
function syncBridgeEvents(status) {
  if (state.events && (!status.connected || state.eventsPort !== status.port)) {
    try { state.events.close(); } catch { /* already closed */ }
    state.events = null;
    state.eventsPort = 0;
  }
  if (!status.connected || !state.settings || !state.settings.bridgeToken || state.events) return;
  const stream = subscribeBridgeEvents(status.port, state.settings.bridgeToken, (type) => {
    if (type === "revoked") { state.events = null; renderBridge(); return; }
    if (type === "clip-saved") renderRecent();
  });
  state.events = stream;
  state.eventsPort = stream ? status.port : 0;
}

function renderSupport() {
  const wrap = $("supportChips");
  wrap.textContent = "";
  for (const site of SITE_PROFILES) {
    const chip = document.createElement("span");
    chip.className = "support-chip";
    const mark = document.createElement("i");
    mark.textContent = site.short;
    mark.style.background = site.accent;
    const label = document.createElement("span");
    label.textContent = site.label;
    chip.append(mark, label);
    wrap.appendChild(chip);
  }
}

function renderRecent() {
  const card = $("recentCard");
  const list = $("recentList");
  const recent = Array.isArray(state.settings.recentClips) ? state.settings.recentClips : [];
  if (!recent.length) {
    show(card, false);
    return;
  }
  show(card, true);
  list.textContent = "";
  for (const item of recent.slice(0, 5)) {
    const row = document.createElement("div");
    row.className = "recent-item";
    const main = document.createElement("div");
    main.className = "recent-main";
    const title = document.createElement("div");
    title.className = "recent-title";
    title.textContent = item.title || "未命名剪藏";
    const path = document.createElement("div");
    path.className = "recent-path";
    path.textContent = item.path || "";
    main.append(title, path);
    const btn = document.createElement("button");
    btn.className = "btn ghost small";
    btn.type = "button";
    btn.textContent = "打开";
    btn.title = state.bridge && state.bridge.connected ? "在 Obsidian 中打开" : "连接插件后可在 Obsidian 中打开";
    btn.disabled = !(state.bridge && state.bridge.connected);
    btn.addEventListener("click", async () => {
      if (!item.path) return;
      btn.disabled = true;
      try {
        await openNote(item.path);
        toast("已在 Obsidian 中打开");
      } catch (e) {
        toast(e.message || "打开失败", "error");
      } finally {
        btn.disabled = false;
      }
    });
    row.append(main, btn);
    list.appendChild(row);
  }
}

async function detectSelection() {
  if (!state.tab || state.tab.id == null || isRestrictedUrl(state.tab.url)) return "";
  try {
    const results = await api.scripting.executeScript({
      target: { tabId: state.tab.id },
      func: () => {
        const sel = window.getSelection ? window.getSelection() : null;
        return sel ? String(sel.toString() || "").replace(/\s+/g, " ").trim().slice(0, 600) : "";
      },
    });
    const value = results && results[0] ? results[0].result : "";
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

function renderCookieIntro() {
  const site = state.site;
  const intro = $("cookieIntro");
  show(intro, true);
  show($("cookieConfirm"), false);
  show($("cookieSuccess"), false);
  show($("cookieLoading"), false);
  setCookieError("");
  if (!site) {
    $("cookieSiteLine").textContent = "当前页面不可用";
    $("cookieDomains").textContent = "";
    $("cookieNames").textContent = "";
    $("cookieSiteNote").textContent = "";
    $("captureBtn").disabled = true;
    return;
  }
  $("captureBtn").disabled = false;
  $("cookieSiteLine").textContent = `当前网站：${siteDisplayLabel(site)}`;
  $("cookieDomains").textContent = "";
  for (const d of cookieDomainsFor(site, state.tab.url)) {
    const chip = document.createElement("span");
    chip.className = "domain-chip";
    chip.textContent = d;
    $("cookieDomains").appendChild(chip);
  }
  const names = Array.isArray(site.loginNames) && site.loginNames.length
    ? site.loginNames
    : ["session*", "*token*", "sid*", "*auth*", "csrf*", "uid*"];
  $("cookieNames").textContent = "";
  for (const name of names.slice(0, 12)) {
    const chip = document.createElement("span");
    chip.className = "name-chip";
    chip.textContent = name;
    $("cookieNames").appendChild(chip);
  }
  if (names.length > 12) {
    const more = document.createElement("span");
    more.className = "name-chip";
    more.textContent = `+${names.length - 12}`;
    $("cookieNames").appendChild(more);
  }
  $("cookieSiteNote").textContent = site.note || "";
  const last = state.settings.lastCookieCapture;
  if (last && last.siteId === site.id) {
    $("cookieCountBadge").textContent = `上次 ${last.names.length} 个`;
    $("cookieCountBadge").className = "badge accent";
  } else {
    $("cookieCountBadge").textContent = "未抓取";
    $("cookieCountBadge").className = "badge";
  }
}

/** A1: show how many highlights this page has and provide a one-click clear. */
async function renderHighlightsSummary() {
  const box = $("hlSummary");
  if (!box) return;
  const tab = state.tab;
  if (!tab || tab.id == null || isRestrictedUrl(tab.url)) {
    show(box, false);
    return;
  }
  try {
    const res = await api.runtime.sendMessage({ type: "vns.highlights.list", pageUrl: tab.url || "" });
    const list = Array.isArray(res && res.list) ? res.list : [];
    if (!list.length) { show(box, false); return; }
    $("hlSummaryCount").textContent = String(list.length);
    $("hlSummaryPreview").textContent = list.slice(0, 2).map((h) => (h.text || "").slice(0, 40)).join(" · ") + (list.length > 2 ? " …" : "");
    show(box, true);
  } catch {
    show(box, false);
  }
}

async function renderPage() {
  const tab = state.tab;
  if (!tab || tab.id == null) {
    $("pageTitle").textContent = "没有可用的标签页";
    $("pageUrl").textContent = "";
    $("siteBadge").textContent = "—";
    $("siteBadge").style.background = "var(--surface-3)";
    $("siteBadge").style.color = "var(--muted)";
    setPageError("请从普通网页的工具栏图标打开本面板。");
    $("clipBtn").disabled = true;
    $("cookieBtn").disabled = true;
    $("captureBtn").disabled = true;
    return;
  }
  $("pageTitle").textContent = tab.title || "当前页面";
  $("pageUrl").textContent = tab.url || "";
  if (isRestrictedUrl(tab.url)) {
    $("siteBadge").textContent = "—";
    $("siteBadge").style.background = "var(--surface-3)";
    $("siteBadge").style.color = "var(--muted)";
    $("clipBtn").disabled = true;
    $("cookieBtn").disabled = true;
    state.site = null;
    renderCookieIntro();
    setPageError("浏览器内部页面、扩展商店、本地文件和 PDF 阅读器不能剪藏或读取 Cookie。请切换到普通网页。");
    return;
  }
  state.site = siteForUrl(tab.url);
  const site = state.site;
  $("siteBadge").textContent = site ? site.short : "—";
  $("siteBadge").style.background = site ? site.accent : "var(--surface-3)";
  $("siteBadge").style.color = site && site.id === "tiktok" ? "#0b1b1c" : "#fff";
  $("clipBtn").disabled = false;
  $("cookieBtn").disabled = false;
  state.selection = await detectSelection();
  if (state.selection) {
    show($("selectionRow"), true);
    $("selectionPreview").textContent = state.selection;
    show($("clipSelectionBtn"), true);
  } else {
    show($("selectionRow"), false);
    show($("clipSelectionBtn"), false);
  }
  renderCookieIntro();
}

async function clipAllTabs() {
  const btn = $("clipAllTabsBtn");
  if (btn.disabled) return;
  if (!(state.bridge && state.bridge.connected)) {
    toast("批量剪藏需要先连接 Video Note Studio 插件（输入配对码）", "error");
    show($("connectionPanel"), true);
    $("pairingCode").focus();
    return;
  }
  btn.disabled = true;
  btn.textContent = "批量剪藏中…";
  setPageError("");
  try {
    const summarize = !!($("batchSummaryCheck") && $("batchSummaryCheck").checked);
    const summaryPrompt = ($("batchSummaryPrompt") && $("batchSummaryPrompt").value.trim()) || "";
    // B9/A6: the background runs a concurrent queue (2 workers, per-job cancel/retry)
    // and persists progress; we poll its state until the batch finishes. A
    // stop button cancels the remaining jobs.
    const started = await api.runtime.sendMessage({ type: "vns.clip.all", async: true, summarize, summaryPrompt });
    if (!started || started.ok === false) throw new Error((started && started.error) || "批量剪藏失败");
    const hash = started.id || "";
    if (hash) {
      btn.textContent = "停止批量剪藏";
      btn.disabled = false;
      btn.dataset.cancelling = "0";
      const onStop = async () => {
        if (btn.dataset.cancelling === "1") return;
        btn.dataset.cancelling = "1";
        btn.textContent = "正在取消…";
        await api.runtime.sendMessage({ type: "vns.clip.all.cancel", jobId: "" });
      };
      btn.addEventListener("click", onStop, { once: true });
    }
    let res = null;
    const startedAt = Date.now();
    for (;;) {
      const state = await api.runtime.sendMessage({ type: "vns.clip.all.state" });
      if (state && state.id === hash && state.state && state.state !== "running" && state.state !== "queued") {
        res = state;
        break;
      }
      if (hash && (!state || state.id !== hash)) {
        // queue settled without a matching id (e.g. finished between polls)
        res = state && state.id === hash ? state : { total: 0, saved: 0, failed: 0, skipped: 0, items: [], state: "done", _hash: hash };
        break;
      }
      if (Date.now() - startedAt > 10 * 60 * 1000) throw new Error("批量剪藏超时，请查看选项页中的进度");
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!res || (res.ok === false)) throw new Error((res && res.error) || "批量剪藏失败");
    // Queue items carry state "saved" | "failed" | "cancelled" (not ok:boolean).
    const failed = (res.items || []).filter((it) => it.state === "failed");
    const prefix = res.state === "cancelled" ? "批量剪藏已取消" : "批量剪藏完成";
    const msg = `${prefix}：成功 ${res.saved} 篇${res.failed ? `，失败 ${res.failed} 个` : ""}${res.skipped ? `，跳过 ${res.skipped} 个受限页面` : ""}`;
    toast(msg);
    if (res && res.summary) {
      if (res.summary.ok) toast(`已生成批量摘要：${res.summary.path || ""}`);
      else if (!res.summary.skipped) setPageError(`批量摘要失败：${res.summary.reason || ""}`);
    }
    if (failed.length) setPageError(msg + `。失败示例：${failed[0].title || failed[0].url} — ${failed[0].error || ""}`);
    $("recentCard") && renderRecent();
  } catch (e) {
    const msg = String((e && e.message) || e || "批量剪藏失败");
    setPageError(msg);
    toast(msg, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "批量剪藏本窗口标签页";
  }
}

async function pickElement() {
  if (!state.tab || state.tab.id == null) return;
  const btn = $("pickElementBtn");
  btn.disabled = true;
  btn.textContent = "等待点击页面…";
  setPageError("");
  try {
    // 需要先让面板收起在页面上点选，弹窗会失焦但消息会继续等待页面点击。
    const res = await api.runtime.sendMessage({ type: "vns.pickElement", tabId: state.tab.id });
    if (!res || !res.ok) {
      if (res && res.cancelled) toast("已取消选择");
      else throw new Error((res && res.error) || "选择页面区域失败");
      return;
    }
    window.close();
  } catch (e) {
    const msg = String((e && e.message) || e || "选择页面区域失败");
    setPageError(msg);
    toast(msg, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "选择页面区域";
  }
}

async function clip(selectionOnly) {
  if (!state.tab || state.tab.id == null) return;
  setPageError("");
  setClipBusy(true);
  try {
    const res = await api.runtime.sendMessage({
      type: "vns.clipPage",
      tabId: state.tab.id,
      selectionOnly: !!selectionOnly,
    });
    if (!res || !res.ok) throw new Error((res && res.error) || "剪藏失败");
    window.close();
  } catch (e) {
    setPageError(String((e && e.message) || e || "剪藏失败"));
    toast("剪藏失败", "error");
  } finally {
    setClipBusy(false);
  }
}

function updateSendState() {
  if (!state.capture) return;
  const selected = selectedCookies(state.capture.cookies, state.capture.selected);
  const btn = $("sendCookiesBtn");
  const usable = selected.filter((c) => !isTruncatedCookie(c)).length;
  btn.disabled = usable === 0 || !(state.bridge && state.bridge.connected);
  btn.textContent = usable === selected.length
    ? `发送 ${selected.length} 个 Cookie 到插件`
    : `发送 ${usable} 个 Cookie 到插件（另有 ${selected.length - usable} 个超限已跳过）`;
  const connected = !!(state.bridge && state.bridge.connected);
  $("sendHint").textContent = connected
    ? `将发送到本机 Video Note Studio（端口 ${state.bridge.port}）。未勾选的 Cookie 不会发送。`
    : "尚未连接插件：先在上方输入配对码；也可以复制 Cookie 请求头，手动粘贴到插件。";
}

function renderCookieList() {
  const capture = state.capture;
  if (!capture) return;
  const list = $("cookieList");
  list.textContent = "";
  const groups = groupCookiesByDomain(capture.cookies);
  let index = 0;
  const idxByKey = new Map(capture.cookies.map((c, i) => [cookieKey(c), i]));
  for (const group of groups) {
    const groupEl = document.createElement("div");
    groupEl.className = "cookie-group";
    const head = document.createElement("div");
    head.className = "cookie-group-head";
    const name = document.createElement("span");
    name.textContent = group.domain;
    const count = document.createElement("span");
    count.textContent = `${group.cookies.length} 个`;
    head.append(name, count);
    groupEl.appendChild(head);
    for (const c of group.cookies) {
      index = idxByKey.has(cookieKey(c)) ? idxByKey.get(cookieKey(c)) : index;
      const login = isUsefulLoginCookie(c.name, capture.site);
      const row = document.createElement("label");
      row.className = `cookie-row${login ? "" : " other"}`;
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = capture.selected.has(cookieKey(c)) && !isTruncatedCookie(c);
      cb.disabled = isTruncatedCookie(c);
      cb.dataset.index = String(index);
      cb.setAttribute("aria-label", `Cookie ${c.name}`);
      const main = document.createElement("span");
      main.className = "cookie-main";
      const nm = document.createElement("span");
      nm.className = "cookie-name";
      nm.textContent = c.name;
      const meta = document.createElement("span");
      meta.className = "cookie-meta";
      const bits = [];
      if (c.path) bits.push(c.path);
      bits.push(`到期 ${formatExpiry(c)}`);
      if (c.httpOnly) bits.push("HttpOnly");
      if (c.secure) bits.push("Secure");
      const partKey = cookiePartitionKey(c);
      if (partKey) bits.push("分区");
      meta.textContent = bits.join(" · ");
      main.append(nm, meta);
      const flags = document.createElement("span");
      flags.className = "cookie-flags";
      if (isTruncatedCookie(c)) {
        const f = document.createElement("span");
        f.className = "cookie-flag warn";
        f.textContent = "超长·跳过";
        f.title = `值超过 ${String(c.value.length)} 字符上限（${32768}），不发送截断后的值`;
        flags.appendChild(f);
      } else if (login) {
        const f = document.createElement("span");
        f.className = "cookie-flag login";
        f.textContent = "登录";
        flags.appendChild(f);
      }
      row.append(cb, main, flags);
      groupEl.appendChild(row);
    }
    list.appendChild(groupEl);
  }
  const full = capture.allCookies || capture.cookies;
  const summary = cookieSummary(full, capture.site);
  const selected = selectedCookies(full, capture.selected);
  const usefulCount = capture.usefulCount != null ? capture.usefulCount : summary.login;
  const noiseCount = capture.noiseCount || 0;
  $("confirmTitle").textContent = `已抓取 ${usefulCount} 个有用登录 Cookie`;
  $("confirmSub").textContent = `${siteDisplayLabel(capture.site)} · ${summary.domains} 个域名 · 共 ${full.length} 个可用 Cookie · ${summary.login} 个登录相关 · ${summary.httpOnly} 个 HttpOnly`;
  $("onlyLoginCheck").checked = !!capture.onlyLogin;
  const noiseNote = noiseCount > 0 ? `已自动忽略 ${noiseCount} 个分析 / 实验 / 广告等无用 Cookie；` : "";
  // 登录态判定：命中核心登录 Cookie 即可发；没命中时提示缺哪些，方便用户先登录再抓。
  const loginState = capture.loginState || detectLoginState(full, capture.site);
  const stateBadge = $("loginStateBadge");
  const stateNote = $("loginStateNote");
  if (stateBadge) {
    stateBadge.textContent = loginState.loggedIn ? "已检测到登录态" : "未检测到登录态";
    stateBadge.className = `badge ${loginState.loggedIn ? "ok" : "warn"}`;
  }
  if (stateNote) {
    if (loginState.loggedIn) {
      stateNote.textContent = `命中核心登录 Cookie：${loginState.matched.slice(0, 6).join("、")}${loginState.matched.length > 6 ? " 等" : ""}。${loginState.expired && loginState.expired.length ? `另有已过期的：${loginState.expired.slice(0, 4).join("、")}，以实际网页为准。` : ""}可以发送到插件。`;
    } else if (loginState.missing.length) {
      stateNote.textContent = `没有找到有效的核心登录 Cookie，缺少：${loginState.missing.slice(0, 8).join("、")}${loginState.missing.length > 8 ? " 等" : ""}${loginState.expired && loginState.expired.length ? `（已过期：${loginState.expired.slice(0, 6).join("、")}）` : ""}。请先在网页里登录该网站并刷新，然后重新抓取。`;
    } else {
      stateNote.textContent = "没有匹配到登录相关 Cookie；通用网站会按 session / token / sid / auth 等名称判断。请确认当前页面已登录。";
    }
    stateNote.className = `small ${loginState.loggedIn ? "ok-text" : "warn-text"}`;
  }
  const truncatedCount = full.filter(isTruncatedCookie).length;
  const truncNote = truncatedCount > 0 ? `有 ${truncatedCount} 个 Cookie 的值超过 ${32768} 字符长度上限，已标为「超长·跳过」且不会发送（截断后的票据是无效值）；可改用「复制请求头」手动处理。` : "";
  $("cookieListNote").textContent = `${capture.onlyLogin
    ? `${noiseNote}当前显示 ${usefulCount} 个登录 Cookie，已选中 ${selected.length} 个。取消勾选「只选登录相关」可查看其余 ${Math.max(0, full.length - usefulCount)} 个非登录 Cookie。`
    : `${noiseNote}当前显示全部 ${full.length} 个 Cookie，已选中 ${selected.length} 个。`}${truncNote ? " " + truncNote : ""}`;
  updateSendState();
}

function showConfirm() {
  show($("cookieIntro"), false);
  show($("cookieLoading"), false);
  show($("cookieSuccess"), false);
  show($("cookieConfirm"), true);
  $("cookiePanel").classList.add("active");
  renderCookieList();
}

async function capture() {
  if (state.loading || !state.site || !state.tab) return;
  state.loading = true;
  setCookieError("");
  show($("cookieIntro"), false);
  show($("cookieConfirm"), false);
  show($("cookieSuccess"), false);
  show($("cookieLoading"), true);
  try {
    // Must be the first await inside this click handler: Chrome only shows the
    // host-permission prompt while the user gesture is still active.
    const permission = await requestSitePermissions(state.site, state.tab.url);
    if (!permission.granted) {
      state.loading = false;
      show($("cookieLoading"), false);
      show($("cookieIntro"), true);
      setCookieError("没有获得该站点的 Cookie 访问权限。请再点一次「抓取」，并在浏览器弹窗里选择「允许」。");
      return;
    }
    const storeId = state.tab.cookieStoreId || await resolveCookieStoreId(state.tab.id);
    const res = await readSiteCookies(state.site, state.tab.url, { storeId });
    state.loading = false;
    show($("cookieLoading"), false);
    if (!res.total) {
      show($("cookieIntro"), true);
      setCookieError("没有读到 Cookie。请先在浏览器里登录该网站并刷新页面，然后再试。");
      return;
    }
    const fullCookies = res.cookies;
    const usefulCookies = res.usefulCookies || fullCookies.filter((c) => isUsefulLoginCookie(c.name, state.site));
    const defaultUseful = state.settings.preferLoginCookies && usefulCookies.length > 0;
    state.capture = {
      cookies: defaultUseful ? usefulCookies : fullCookies,
      allCookies: fullCookies,
      usefulCount: usefulCookies.length,
      noiseCount: res.noiseCount || 0,
      truncated: !!res.truncated,
      truncatedCount: res.truncatedCount || 0,
      totalFound: res.totalFound || fullCookies.length,
      loginState: res.loginState || detectLoginState(fullCookies, state.site),
      domains: res.domains,
      site: state.site,
      url: state.tab.url,
      selected: defaultSelectedKeys(fullCookies, state.site, state.settings.preferLoginCookies),
      onlyLogin: state.settings.preferLoginCookies,
      showAll: !defaultUseful,
    };
    showConfirm();
  } catch (e) {
    state.loading = false;
    show($("cookieLoading"), false);
    show($("cookieIntro"), true);
    setCookieError(String((e && e.message) || e || "读取 Cookie 失败"));
  }
}

async function sendSelectedCookies() {
  if (!state.capture) return;
  const selected = selectedCookies(state.capture.allCookies || state.capture.cookies, state.capture.selected).filter((c) => !isTruncatedCookie(c));
  if (!selected.length) return;
  const btn = $("sendCookiesBtn");
  btn.disabled = true;
  btn.textContent = "正在发送…";
  setCookieError("");
  try {
    const res = await sendCookies(state.capture.site, selected, state.capture.url);
    state.result = res;
    const names = selected.map((c) => c.name);
    const siteLabel = siteDisplayLabel(state.capture.site);
    state.settings = await saveSettings({
      lastCookieCapture: {
        siteId: state.capture.site.id,
        siteLabel,
        names: names.slice(0, 60),
        at: Date.now(),
      },
    });
    $("successTitle").textContent = "已发送到 Video Note Studio";
    $("successSub").textContent = `${siteLabel} · 已保存 ${res && res.stored ? res.stored : selected.length} 个 Cookie${res && res.platform ? ` · ${res.platform}` : ""}`;
    const wrap = $("successNames");
    wrap.textContent = "";
    for (const n of names) {
      const chip = document.createElement("span");
      chip.className = "sent-name";
      chip.textContent = n;
      wrap.appendChild(chip);
    }
    show($("cookieConfirm"), false);
    show($("cookieSuccess"), true);
    $("cookiePanel").classList.remove("active");
    $("cookieCountBadge").textContent = `上次 ${names.length} 个`;
    $("cookieCountBadge").className = "badge ok";
    toast(`已发送 ${names.length} 个 Cookie`);
  } catch (e) {
    const msg = String((e && e.message) || e || "发送失败");
    setCookieError(msg);
    if (e && (e.code === "NOT_PAIRED" || e.code === "UNAUTHORIZED")) {
      show($("connectionPanel"), true);
      renderBridge();
    }
  } finally {
    btn.disabled = false;
    updateSendState();
  }
}

async function copySelectedHeader() {
  if (!state.capture) return;
  const selected = selectedCookies(state.capture.allCookies || state.capture.cookies, state.capture.selected);
  if (!selected.length) {
    toast("没有选中任何 Cookie", "error");
    return;
  }
  const header = toCookieHeader(selected);
  try {
    await navigator.clipboard.writeText(header);
    toast(`已复制 ${selected.length} 个 Cookie 的请求头（含敏感值）`);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = header;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      toast(`已复制 ${selected.length} 个 Cookie 的请求头（含敏感值）`);
    } catch {
      toast("复制失败，请手动选择", "error");
    }
    ta.remove();
  }
}

function resetCapture() {
  state.capture = null;
  state.result = null;
  state.loading = false;
  show($("cookieConfirm"), false);
  show($("cookieSuccess"), false);
  show($("cookieLoading"), false);
  show($("cookieIntro"), true);
  $("cookiePanel").classList.remove("active");
  setCookieError("");
  renderCookieIntro();
}

async function pair() {
  const input = $("pairingCode");
  const code = input.value.trim();
  if (!code) {
    setConnectionError("请输入插件设置里的配对码");
    input.focus();
    return;
  }
  const btn = $("pairBtn");
  btn.disabled = true;
  btn.textContent = "连接中…";
  setConnectionError("");
  try {
    await pairBridge(code);
    state.settings = await getSettings();
    input.value = "";
    await renderBridge();
    toast("已连接 Video Note Studio");
    if (state.capture) updateSendState();
  } catch (e) {
    setConnectionError(String((e && e.message) || e || "连接失败"));
    toast("连接失败", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "连接";
  }
}

function bindEvents() {
  $("settingsBtn").addEventListener("click", () => openOptionsPage());
  $("optionsLink").addEventListener("click", () => openOptionsPage());
  $("statusBtn").addEventListener("click", async () => {
    if (state.bridge && state.bridge.connected) {
      await openOptionsPage();
      return;
    }
    show($("connectionPanel"), true);
    $("connectionPanel").scrollIntoView({ block: "nearest" });
    $("pairingCode").focus();
  });
  $("pairBtn").addEventListener("click", pair);
  $("pairingCode").addEventListener("keydown", (e) => {
    if (e.key === "Enter") pair();
  });
  $("clipBtn").addEventListener("click", () => clip(false));
  $("clipSelectionBtn").addEventListener("click", () => clip(true));
  $("clipAllTabsBtn").addEventListener("click", clipAllTabs);
  $("pickElementBtn").addEventListener("click", pickElement);
  $("hlClearBtn") && $("hlClearBtn").addEventListener("click", async () => {
    if (!state.tab || state.tab.id == null) return;
    const tab = await getTab(state.tab.id);
    await api.runtime.sendMessage({ type: "vns.highlights.clear", pageUrl: (tab && tab.url) || "" });
    toast("本页高亮已清空");
    renderHighlightsSummary();
  });
  $("cookieBtn").addEventListener("click", () => {
    $("cookiePanel").scrollIntoView({ block: "start" });
    if (!state.capture) $("captureBtn").focus();
  });
  $("captureBtn").addEventListener("click", capture);
  $("onlyLoginCheck").addEventListener("change", (e) => {
    if (!state.capture) return;
    state.capture.onlyLogin = !!e.target.checked;
    const full = state.capture.allCookies || state.capture.cookies;
    const useful = full.filter((c) => isUsefulLoginCookie(c.name, state.capture.site));
    state.capture.cookies = state.capture.onlyLogin && useful.length ? useful : full;
    state.capture.showAll = !(state.capture.onlyLogin && useful.length);
    state.capture.selected = defaultSelectedKeys(full, state.capture.site, state.capture.onlyLogin);
    saveSettings({ preferLoginCookies: state.capture.onlyLogin }).then((s) => { state.settings = s; }).catch(() => {});
    renderCookieList();
  });
  $("selectAllBtn").addEventListener("click", () => {
    if (!state.capture) return;
    state.capture.selected = new Set((state.capture.allCookies || state.capture.cookies).map(cookieKey));
    renderCookieList();
  });
  $("selectNoneBtn").addEventListener("click", () => {
    if (!state.capture) return;
    state.capture.selected = new Set();
    renderCookieList();
  });
  $("cookieList").addEventListener("change", (e) => {
    if (!state.capture) return;
    const cb = e.target;
    if (!cb || cb.type !== "checkbox") return;
    const idx = Number(cb.dataset.index);
    const c = state.capture.cookies[idx];
    if (!c) return;
    const key = cookieKey(c);
    if (cb.checked) state.capture.selected.add(key);
    else state.capture.selected.delete(key);
    updateSendState();
    const full = state.capture.allCookies || state.capture.cookies;
    const selected = selectedCookies(full, state.capture.selected);
    const shown = state.capture.cookies.length;
    const noiseCount = state.capture.noiseCount || 0;
    const noiseNote = noiseCount > 0 ? `已自动忽略 ${noiseCount} 个分析 / 实验 / 广告等无用 Cookie；` : "";
    $("cookieListNote").textContent = state.capture.onlyLogin
      ? `${noiseNote}当前显示 ${shown} 个登录 Cookie，已选中 ${selected.length} 个。取消勾选「只选登录相关」可查看其余 ${Math.max(0, full.length - shown)} 个非登录 Cookie。`
      : `${noiseNote}当前显示全部 ${full.length} 个 Cookie，已选中 ${selected.length} 个。`;
  });
  $("sendCookiesBtn").addEventListener("click", sendSelectedCookies);
  $("copyHeaderBtn").addEventListener("click", copySelectedHeader);
  $("cancelCookiesBtn").addEventListener("click", resetCapture);
  $("againCookiesBtn").addEventListener("click", () => {
    resetCapture();
    capture();
  });
  $("doneCookiesBtn").addEventListener("click", resetCapture);
}

async function init() {
  state.settings = await getSettings();
  const params = new URLSearchParams(location.search);
  state.view = params.get("view") || "main";
  if (state.view === "cookies") document.body.classList.add("popup-window");
  const tabId = params.get("tabId");
  state.tab = tabId ? await getTab(tabId) : await getActiveTab();
  $("versionText").textContent = api.runtime.getManifest().version;
  renderSupport();
  bindEvents();
  // B5: bridge probing and page/selection detection are independent; run them
  // concurrently so the popup does not wait for one before starting the other.
  await Promise.all([renderBridge(), renderPage()]);
  window.addEventListener("beforeunload", () => {
    if (state.events) { try { state.events.close(); } catch { /* already closed */ } }
  });
  if (state.view === "cookies") {
    if (!(state.bridge && state.bridge.connected)) {
      show($("connectionPanel"), true);
      $("connectionPanel").scrollIntoView({ block: "start" });
      $("pairingCode").focus();
    } else {
      $("cookiePanel").scrollIntoView({ block: "start" });
      $("captureBtn").focus();
    }
  }
}

init().catch((e) => {
  console.error("[vns] popup init failed", e);
  toast("面板初始化失败", "error");
});
