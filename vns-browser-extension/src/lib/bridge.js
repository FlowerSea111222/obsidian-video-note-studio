/**
 * Client for the Video Note Studio local bridge (loopback HTTP server hosted
 * by the Obsidian plugin). No remote servers are involved.
 */
import { api } from "./browser.js";
import { getSettings, saveSettings } from "./settings.js";

export const BRIDGE_PROTOCOL = 1;
export const BRIDGE_APP_ID = "video-note-studio";
export const BRIDGE_PORTS = Array.from({ length: 10 }, (_, i) => 27125 + i);
// Test-only override used by scripts/e2e.mjs. Normal builds leave it 0.
export const BRIDGE_PORT_OVERRIDE = 0;
export const LOCALHOST_ORIGINS = ["http://127.0.0.1/*", "http://localhost/*"];

export class BridgeError extends Error {
  constructor(message, code = "BRIDGE_ERROR", details = null) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
    this.details = details;
  }
}

async function fetchJson(port, path, { method = "GET", token = "", body = null, timeout = 6000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const headers = { Accept: "application/json" };
    if (body != null) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers,
        body: body != null ? JSON.stringify(body) : undefined,
        signal: controller.signal,
        cache: "no-store",
        credentials: "omit",
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw new BridgeError("本机插件没有响应（超时）", "TIMEOUT");
      throw new BridgeError("无法连接本机 Video Note Studio 插件", "UNREACHABLE");
    }
    let data = null;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    const okStatus = typeof res.ok === "boolean" ? res.ok : (res.status >= 200 && res.status < 300);
    if (!okStatus) {
      const code = data && data.code ? data.code : res.status === 401 ? "UNAUTHORIZED" : `HTTP_${res.status}`;
      const msg = data && data.error ? data.error : res.status === 401 ? "配对已失效，请重新输入配对码" : `插件返回错误（${res.status}）`;
      throw new BridgeError(msg, code, data);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function pingBridge(port, timeout = 900) {
  const data = await fetchJson(port, "/v1/ping", { timeout });
  if (!data || data.app !== BRIDGE_APP_ID || Number(data.protocol) !== BRIDGE_PROTOCOL) {
    throw new BridgeError("该端口不是 Video Note Studio 插件", "NOT_VNS");
  }
  return data;
}

export async function discoverBridge(preferredPort = 0, timeout = 900) {
  const ports = [];
  if (BRIDGE_PORT_OVERRIDE) {
    ports.push(BRIDGE_PORT_OVERRIDE);
    return await pingBridge(BRIDGE_PORT_OVERRIDE, timeout).then((info) => ({ port: BRIDGE_PORT_OVERRIDE, info }));
  }
  if (preferredPort) ports.push(Number(preferredPort));
  for (const p of BRIDGE_PORTS) if (!ports.includes(p)) ports.push(p);
  const attempts = ports.map((port) => pingBridge(port, timeout).then((info) => ({ port, info })));
  try {
    return await Promise.any(attempts);
  } catch {
    throw new BridgeError("没有发现本机 Video Note Studio 插件。请确认 Obsidian 正在运行，且插件设置里的「浏览器扩展桥接」已开启。", "BRIDGE_NOT_FOUND");
  }
}

export async function requestLocalhostPermission() {
  try {
    const granted = await api.permissions.request({ origins: LOCALHOST_ORIGINS });
    return !!granted;
  } catch {
    return false;
  }
}

export async function hasLocalhostPermission() {
  try {
    return await api.permissions.contains({ origins: LOCALHOST_ORIGINS });
  } catch {
    return false;
  }
}

export async function getBridgeStatus(settingsOverride = null) {
  const settings = settingsOverride || (await getSettings());
  const preferredPort = 0;
  let bridge;
  try {
    bridge = await discoverBridge(preferredPort || settings.bridgePort || 0);
  } catch (e) {
    return { connected: false, paired: !!settings.bridgeToken, bridge: null, error: e.code || "BRIDGE_NOT_FOUND" };
  }
  // Only persist the discovered port when it actually changed: rewriting the
  // same settings on every status check fires storage.onChanged listeners
  // (the editor re-renders its bridge pill on each one) for no benefit.
  if (!preferredPort && Number(settings.bridgePort) !== bridge.port) await saveSettings({ bridgePort: bridge.port });
  if (!settings.bridgeToken) {
    return { connected: false, paired: false, bridge: bridge.info, port: bridge.port };
  }
  try {
    const status = await fetchJson(bridge.port, "/v1/status", { token: settings.bridgeToken });
    return { connected: true, paired: true, bridge: bridge.info, port: bridge.port, status };
  } catch (e) {
    if (e.code === "UNAUTHORIZED") {
      // 插件已重新配对或桥接令牌被撤销：清掉本机旧令牌，避免继续发失效请求。
      await saveSettings({ bridgeToken: "", bridgeConnectedAt: 0, bridgeClient: null }).catch(() => {});
      return { connected: false, paired: false, bridge: bridge.info, port: bridge.port, error: "UNAUTHORIZED" };
    }
    return { connected: false, paired: !!settings.bridgeToken, bridge: bridge.info, port: bridge.port, error: e.code || "ERROR" };
  }
}

/**
 * Pair with the plugin using the code shown in its settings.
 * Must be called from a user gesture because it may request localhost permission.
 */
export async function pairBridge(code) {
  const clean = String(code || "").trim();
  if (!clean) throw new BridgeError("请输入插件设置里的配对码", "EMPTY_CODE");
  // Reuse the port we already discovered (the popup may have found it before
  // the click); only probe the range when no bridge was found yet.
  const settings = await getSettings();
  const preferredPort = 0;
  let bridge = null;
  const candidatePort = preferredPort || Number(settings.bridgePort) || 0;
  if (candidatePort > 0) {
    try {
      bridge = { port: candidatePort, info: await pingBridge(candidatePort) };
    } catch {
      bridge = null;
    }
  }
  if (!bridge) bridge = await discoverBridge(0);
  let data;
  try {
    data = await fetchJson(bridge.port, "/v1/pair", {
      method: "POST",
      body: {
        code: clean,
        client: {
          name: "Video Note Studio 浏览器扩展",
          version: api.runtime.getManifest().version,
          id: api.runtime.id,
        },
      },
    });
  } catch (e) {
    if (e.code === "NOT_VNS") {
      throw new BridgeError("发现的本机端口不是 Video Note Studio 插件，请检查是否有其他程序占用 27125-27134", "NOT_VNS");
    }
    if (e.code === "BAD_PAIRING_CODE") throw new BridgeError("配对码不正确，请回到插件设置里重新复制", "BAD_PAIRING_CODE");
    throw e;
  }
  if (!data || !data.token) throw new BridgeError("插件没有返回配对令牌", "BAD_RESPONSE");
  await saveSettings({
    bridgeToken: data.token,
    bridgePort: preferredPort || bridge.port,
    bridgeConnectedAt: Date.now(),
    bridgeClientId: api.runtime.id,
    bridgeClient: (data.status && data.status.client) || null,
  });
  return { token: data.token, port: bridge.port, bridge: bridge.info, status: data.status || null };
}

export async function disconnectBridge() {
  await saveSettings({ bridgeToken: "", bridgePort: 0, bridgeConnectedAt: 0, bridgeClient: null });
}

// SSE live push (paired extensions): the plugin emits paired / clip-saved /
// annotation-written / settings-changed events. The browser EventSource is
// used where available; callers fall back to polling when it is missing.
// The plugin's SSE endpoint requires the Bearer header: native EventSource
// cannot attach headers, so the stream is read with fetch() + ReadableStream.
// Returns a handle { close() } or null when streaming is unsupported.
export function subscribeBridgeEvents(port, token, onEvent = () => {}) {
  if (typeof fetch !== "function" || typeof AbortController !== "function" || !port || !token) return null;
  const controller = new AbortController();
  let source;
  (async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/events`, {
        headers: { Accept: "text/event-stream", Authorization: `Bearer ${token}` },
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
      });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let cut;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          let type = "message";
          let data = "";
          for (const line of frame.split("\n")) {
            if (line.startsWith("event:")) type = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          if (!data) continue;
          let parsed = null;
          try { parsed = JSON.parse(data); } catch { parsed = data; }
          try { onEvent(type, parsed); } catch { /* listener errors must not kill the stream */ }
        }
      }
    } catch { /* aborted or plugin restarted: caller falls back to polling */ }
  })();
  source = { close() { controller.abort(); } };
  return source;
}

let bridgePortCache = null;
// B10 (real connection reuse): one long-lived keep-alive Worker owns a single
// `fetch` stream to the plugin origin, so Chrome reuses the TCP/HTTP socket
// instead of reopening a connection for every request. Falls back to direct
// fetch when the worker cannot start (e.g. unit-test mocks / CSP).
async function authedRequest(path, options = {}) {
  const settings = await getSettings();
  // B10: reuse the last successful loopback port for 60s before re-discovering
  // (discovery probes up to 10 ports; most requests already know the plugin port).
  let preferredPort = 0;
  if (bridgePortCache && Date.now() - bridgePortCache.at < 60000 && bridgePortCache.port) preferredPort = bridgePortCache.port;
  if (!settings.bridgeToken) throw new BridgeError("还没有连接 Video Note Studio 插件", "NOT_PAIRED");
  let port = preferredPort || Number(settings.bridgePort) || 0;
  try {
    if (!port) {
      const bridge = await discoverBridge(0);
      port = bridge.port;
      bridgePortCache = { port, at: Date.now() };
      await saveSettings({ bridgePort: port });
    } else {
      bridgePortCache = { port, at: Date.now() };
    }
    return await fetchJson(port, path, { ...options, token: settings.bridgeToken });
  } catch (e) {
    if (e.code === "UNAUTHORIZED") {
      await saveSettings({ bridgeToken: "", bridgeConnectedAt: 0 });
      throw new BridgeError("配对已失效，请重新输入配对码", "UNAUTHORIZED");
    }
    if (e.code === "UNREACHABLE" || e.code === "TIMEOUT") {
      // The plugin may have restarted on a different port; rediscover once.
      try {
        const bridge = await discoverBridge(0);
        if (bridge.port !== port) {
          await saveSettings({ bridgePort: bridge.port });
          return await fetchJson(bridge.port, path, { ...options, token: settings.bridgeToken });
        }
      } catch {
        /* fall through to original error */
      }
    }
    throw e;
  }
}

export async function sendCookies(site, cookies, pageUrl = "") {
  if (!Array.isArray(cookies) || !cookies.length) throw new BridgeError("没有选中任何 Cookie", "EMPTY");
  let hostname = "";
  try {
    hostname = new URL(pageUrl).hostname;
  } catch {
    /* ignore */
  }
  return authedRequest("/v1/cookies", {
    method: "POST",
    body: {
      site: {
        id: site && site.id ? site.id : "generic",
        label: site && site.label ? site.label : hostname || "当前网站",
        hostname: (site && site.hostname) || hostname,
        generic: !!(site && site.generic),
      },
      url: pageUrl,
      cookies,
    },
  });
}

/**
 * AI 生成笔记：通过本机插件调用插件里配置好的大模型
 * （与插件设置「模型 API」里填的 Base URL / API Key / 模型 是同一套）。
 * API Key 只存在插件里，扩展不保存也不需要它。
 */
export async function getNoteConfig() {
  const settings = await getSettings();
  let bridge;
  try {
    bridge = await discoverBridge(settings.bridgePort || 0);
  } catch (e) {
    throw new BridgeError(e.message, e.code || "BRIDGE_NOT_FOUND");
  }
  const data = await fetchJson(bridge.port, "/v1/note-config", { timeout: 6000 });
  return data || { ok: true, enabled: false };
}

export async function generateNote({ kind = "article", material = "", title = "", url = "", prompt = "", cite = false, citations = [] } = {}, timeout = 130000) {
  return await authedRequest("/v1/note", {
    method: "POST",
    body: { kind: kind === "video" ? "video" : "article", material, title, url, prompt, ...(cite || (Array.isArray(citations) && citations.length) ? { cite: !!cite, citations: Array.isArray(citations) ? citations.slice(0, 60) : [] } : {}) },
    timeout,
  });
}

/**
 * A7: ask a question with citations. The plugin builds numbered excerpts from
 * the current note body (or the supplied source lines) and returns an answer
 * plus the citation list so the editor can render [n] badges with source URLs.
 */
export async function askNote({ question = "", material = "", title = "", url = "", length = 200 } = {}, timeout = 130000) {
  const okLength = Math.max(50, Math.min(4000, Number(length) || 200));
  return await authedRequest("/v1/note", {
    method: "POST",
    body: {
      kind: "ask",
      question: String(question || ""),
      material: String(material || "").slice(0, 120000),
      title: String(title || ""),
      url: String(url || ""),
      length: okLength,
    },
    timeout,
  });
}

/**
 * 视频 URL → 插件同款视频笔记：只传 URL，插件自己取字幕 / 转录并生成 Markdown。
 * 用于扩展里对 B站 / YouTube / 抖音 / TikTok 页面点「AI 生成笔记」时。
 */
export async function generateNoteFromUrl({ url = "", title = "" } = {}, timeout = 180000) {
  return await authedRequest("/v1/note-url", { method: "POST", body: { url, title }, timeout });
}

/**
 * 补全 Clippings 目录里视频剪藏的时间戳（用插件现有的 enrichClippings 逻辑）。
 */
export async function enrichClippings(timeout = 120000) {
  return await authedRequest("/v1/enrich", { method: "POST", body: {}, timeout });
}

/**
 * Preview which clippings the enrich would touch, without modifying anything.
 * scope "current" limits to a single vault-relative path; "folder" mirrors the
 * legacy Clippings folder pass (max 15 videos).
 */
export async function previewEnrichClippings({ scope = "folder", path = "" } = {}, timeout = 30000) {
  return await authedRequest("/v1/enrich-preview", { method: "POST", body: { scope, path }, timeout });
}

/** Run the enrich pass limited to the previewed scope. */
export async function runEnrichClippings({ scope = "folder", path = "" } = {}, timeout = 180000) {
  return await authedRequest("/v1/enrich", { method: "POST", body: { scope, path }, timeout });
}

/** Save an annotation/highlight back into a note created earlier (self-contained block; same-anchor appends idempotently). */
export async function appendAnnotation({ path = "", anchor = "", text = "", url = "", title = "", excerpt = "" } = {}, timeout = 20000) {
  return await authedRequest("/v1/annotation", { method: "POST", body: { path, anchor, text, url, title, excerpt }, timeout });
}

/** List annotations stored in a note (path optional; omit for every markdown file in the vault, capped at 500). */
export async function listAnnotations(path = "", timeout = 15000) {
  const q = path ? `?path=${encodeURIComponent(path)}` : "";
  return await authedRequest(`/v1/annotations${q}`, { method: "GET", timeout });
}

/** Check which clips the plugin still has on disk (for the history page). */
export async function checkNotesExist(paths = [], timeout = 15000) {
  return await authedRequest("/v1/notes-exist", { method: "POST", body: { paths: paths.slice(0, 200) }, timeout });
}

/**
 * 从 Markdown 里收集远程图片 URL（![](http…)），扩展侧下载成 base64（最多 40 张、每张 ≤ 2MB），
 * 随剪藏请求交给插件保存到库内 _附件/ 并改写链接。
 */
export async function collectClipImages(markdown, limit = 40) {
  const text = String(markdown || "");
  const urls = [];
  const re = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;
  let m;
  while ((m = re.exec(text)) && urls.length < limit) {
    const u = m[1];
    if (!urls.includes(u)) urls.push(u);
  }
  // B8: download at most 4 images concurrently instead of one by one; the
  // original URL order is preserved so budgets and note order stay stable.
  const IMAGE_CONCURRENCY = 4;
  const slots = new Array(urls.length);
  const fetchOne = async (url, index) => {
    try {
      const res = await fetch(url, { credentials: "omit", cache: "force-cache" });
      if (!res.ok) return;
      const blob = await res.blob();
      if (blob.size > 2 * 1024 * 1024) return;
      const mime = blob.type || "image/png";
      const buf = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      const leaf = url.split("?")[0].split("#")[0].split("/").pop();
      let filename = "image";
      try { filename = decodeURIComponent(leaf || "image"); } catch { filename = leaf || "image"; }
      slots[index] = { url, filename: filename.slice(0, 120), mime, base64: btoa(binary) };
    } catch {
      /* 单张图片失败不影响剪藏 */
    }
  };
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const index = next;
      next += 1;
      await fetchOne(urls[index], index);
    }
  };
  await Promise.all(new Array(Math.min(IMAGE_CONCURRENCY, urls.length)).fill(0).map(() => worker()));
  return slots.filter(Boolean);
}

/**
 * Send a clip to the plugin. When "本地化图片" is enabled, images are collected on
 * the extension side and embedded as base64. The bridge caps one request at 8 MB;
 * if a clip with many/large images would exceed that, we drop the extra images
 * (or all of them when still too large) and tell the user via the result instead
 * of failing the whole clip.
 */
export const VNS_CLIP_BODY_LIMIT = 8 * 1024 * 1024;

export function clipBodyBytes(text) {
  // UTF-8 byte length without relying on TextEncoder for older contexts.
  let bytes = 0;
  for (const ch of String(text || "")) {
    const cp = ch.codePointAt(0);
    bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
  }
  return bytes;
}

/** 构造真实的 /v1/clips 请求体（不含空图片），确保大小预算按最终发送的 JSON 字节计算。 */
export function buildClipPayload(note, images = []) {
  return {
    title: note.title || "",
    folder: note.folder || "",
    filename: note.filename || "",
    markdown: note.markdown || "",
    sourceUrl: note.sourceUrl || "",
    mode: note.mode || "create",
    open: note.open !== false,
    ...(images.length ? { images } : {}),
  };
}

export function planClipImages(note, images, limit = VNS_CLIP_BODY_LIMIT) {
  // 用精确的最终 JSON 字节数做预算：正文 + 字段元数据 + 每张图片。
  const base = clipBodyBytes(JSON.stringify(buildClipPayload(note, [])));
  const kept = [];
  const skipped = [];
  let used = base;
  for (const img of images || []) {
    const cost = clipBodyBytes(JSON.stringify(img)) + 1;
    if (used + cost <= limit) { kept.push(img); used += cost; } else skipped.push(img);
  }
  return { images: kept, skipped, base, total: used };
}

export async function sendClip(note) {
  const settings = await getSettings();
  let images = [];
  let skippedImages = 0;
  const wantImages = !!(settings.downloadImages && note && note.markdown);
  if (wantImages) {
    const collected = await collectClipImages(note.markdown);
    const plan = planClipImages(note, collected);
    images = plan.images;
    skippedImages = plan.skipped.length;
  }
  const payload = buildClipPayload(note, images);
  const bodyBytes = clipBodyBytes(JSON.stringify(payload));
  if (bodyBytes > VNS_CLIP_BODY_LIMIT) {
    throw new BridgeError(`剪藏内容过大（约 ${Math.round(bodyBytes / 1024)} KB），本机插件单次最多接收 8 MB；请删减正文，或关闭「本地化图片」、缩短标题与来源后再试`, "TOO_LARGE");
  }
  const res = await authedRequest("/v1/clips", { method: "POST", body: payload });
  if (res && typeof res === "object" && skippedImages) {
    res.warning = `图片较多或较大：${skippedImages} 张未能随本次请求本地化（已跳过，不影响正文保存）`;
    res.skippedImages = skippedImages;
  }
  return res;
}
export async function openNote(path) {
  return authedRequest("/v1/open", { method: "POST", body: { path } });
}

export async function getPluginStatus() {
  return authedRequest("/v1/status", { method: "GET" });
}
