/* ============================ 浏览器扩展桥接 ============================
 * 给配套浏览器扩展（Chrome / Firefox）用的本机 HTTP 桥：
 *   - 只监听 127.0.0.1，端口从 27125 起尝试最多 10 个
 *   - 除 ping/pair 外所有接口都要 Bearer 令牌；令牌来自插件设置里的配对码
 *   - 只允许 chrome-extension:// / moz-extension:// 来源的跨域请求
 *   - Cookie 值只存在插件设置里（saveSettings 走 safeStorage 加密）
 *   - 日志只打印站点和数量，绝不打印 Cookie 值或令牌
 * ====================================================================== */

const VNS_EXT_BRIDGE_PROTOCOL = 1;
const VNS_EXT_BRIDGE_BASE_PORT = 27125;
const VNS_EXT_BRIDGE_PORT_TRIES = 10;
const VNS_EXT_BRIDGE_APP = "video-note-studio";
const VNS_EXT_PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const VNS_EXT_COOKIE_MAX = 500;
const VNS_EXT_COOKIE_VALUE_MAX = 32768;
const VNS_EXT_CLIP_MAX_BYTES = 8 * 1024 * 1024;
const VNS_EXT_COOKIE_MAX_BYTES = 2 * 1024 * 1024;
// 扩展「AI 生成笔记」：把网页正文交给插件里配置好的大模型（与插件自己的笔记用同一套
// 提示词/模型设置）。请求体上限 2MB，单次调用超时 120s。
const VNS_EXT_NOTE_MAX_BYTES = 2 * 1024 * 1024;
const VNS_EXT_NOTE_TIMEOUT_MS = 120000;

// 批注 / 时间戳补全：只改 vault 里已存在的剪藏笔记，范围由调用方明确指定（当前笔记或 Clippings 下的前 15 篇）。
const VNS_EXT_ANNOTATION_MAX_BYTES = 64 * 1024;
const VNS_EXT_ANNOTATION_MAX_TEXT = 8000;
const VNS_EXT_ANNOTATION_MAX_PER_NOTE = 200;
const VNS_EXT_ENRICH_LIMIT = 15;
const VNS_EXT_HISTORY_MAX = 500;

/** 给批注生成稳定的锚点：基于引用文本的短哈希，FHV1 块里保存它便于幂等追加。 */
function vnsExtAnchorHash(text) {
  let h = 0x811c9dc5;
  const s = String(text || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ("0000000" + h.toString(16)).slice(-8);
}

function vnsExtCleanAnnotationText(raw, max = VNS_EXT_ANNOTATION_MAX_TEXT) {
  return String(raw == null ? "" : raw)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/<!--/g, "&lt;!--")
    .replace(/-->/g, "--&gt;")
    .trim()
    .slice(0, max);
}

function vnsExtAnnotationBlocks(markdown) {
  const out = [];
  const re = /\n?<!-- vns:annotation:start anchor="([^"]*)" path="([^"]*)" ts="([^"]*)" -->[\s\S]*?<!-- vns:annotation:end -->/g;
  let m;
  while ((m = re.exec(String(markdown || ""))) !== null) out.push({ match: m[0], anchor: m[1], path: m[2], ts: m[3], index: m.index });
  return out;
}

/** 构造一个自包含的批注块（HTML 注释只在源码可见；Obsidian 把它当普通 Markdown 引用块渲染）。 */
function vnsExtBuildAnnotationBlock({ anchor, path, ts, text, url, title, excerpt }) {
  const head = `<!-- vns:annotation:start anchor="${anchor}" path="${path}" ts="${ts}" -->`;
  const lines = ["", head, "", `> [!quote] 我的批注`, `> ${text.replace(/\n/g, "\n> ")}`, ""];
  if (excerpt) lines.push(`> — 摘自：${excerpt}`, "");
  const label = (title || "").trim() || (url || "").trim() || "我的批注";
  const link = url ? (/[?#]/.test(url) ? url : `${url}#vns-anchor-${anchor}`) : "";
  lines.push(`[${label}](${link})`, "<!-- vns:annotation:end -->", "");
  return lines.join("\n");
}

/** 已存在同锚点的批注块：把新内容追加到块内最后一个 end 标记之前。 */
function vnsExtAppendAnnotation(markdown, block, { anchor, text, excerpt }) {
  const src = String(markdown || "");
  const blocks = vnsExtAnnotationBlocks(src).filter((b) => b.anchor === anchor);
  if (!blocks.length) {
    const sep = src.endsWith("\n") ? "\n" : "\n\n";
    return { markdown: `${src}${sep}${block.trimEnd()}\n`, appended: "new" };
  }
  const last = blocks[blocks.length - 1];
  const inner = [`> ${text.replace(/\n/g, "\n> ")}`];
  if (excerpt) inner.push(`> — 摘自：${excerpt}`);
  const updated = last.match.replace(/\n?<!-- vns:annotation:end -->\s*$/, "\n\n" + inner.join("\n") + "\n<!-- vns:annotation:end -->");
  return { markdown: src.slice(0, last.index) + updated + src.slice(last.index + last.match.length), appended: "same-block" };
}

const VNS_EXT_PLATFORM_DOMAINS = {
  youtube: ["youtube.com", "google.com"],
  bilibili: ["bilibili.com"],
  douyin: ["douyin.com", "iesdouyin.com"],
  tiktok: ["tiktok.com"],
  zhihu: ["zhihu.com"],
  baidu: ["baidu.com", "baidupcs.com"],
  weixin: ["weixin.qq.com", "mp.weixin.qq.com"],
  weibo: ["weibo.com", "weibo.cn"],
  xiaohongshu: ["xiaohongshu.com"],
  x: ["x.com", "twitter.com"],
};

function vnsExtNormalizePairingCode(raw) {
  return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function vnsExtNewPairingCode() {
  const crypto = require("crypto");
  let s = "";
  for (let i = 0; i < 10; i += 1) s += VNS_EXT_PAIR_ALPHABET[crypto.randomInt(0, VNS_EXT_PAIR_ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

function vnsExtSafeEqual(a, b) {
  const crypto = require("crypto");
  const x = Buffer.from(String(a == null ? "" : a), "utf8");
  const y = Buffer.from(String(b == null ? "" : b), "utf8");
  if (!x.length || x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(x, y); } catch (e) { return false; }
}

function vnsExtDomainMatch(hostname, domain) {
  const h = String(hostname || "").toLowerCase().replace(/^\./, "");
  const d = String(domain || "").toLowerCase().replace(/^\./, "");
  if (!h || !d) return false;
  return h === d || h.endsWith(`.${d}`);
}

function vnsExtCookieHeader(cookies) {
  const seen = new Set();
  const pairs = [];
  for (const c of cookies || []) {
    const n = String((c && c.name) || "").trim();
    if (!n || seen.has(n)) continue;
    seen.add(n);
    pairs.push(`${n}=${c && c.value != null ? c.value : ""}`);
  }
  return pairs.join("; ");
}

function vnsExtSortCookieEntries(map) {
  return Object.values(map || {})
    .filter((e) => e && Array.isArray(e.cookies))
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

/** Cookies captured by the browser extension for a platform (YouTube/TikTok/...). */
function vnsExtExtensionCookiesFor(settings, platform) {
  const map = (settings && settings.extensionCookies) || {};
  const domains = VNS_EXT_PLATFORM_DOMAINS[platform] || [];
  const out = [];
  const seen = new Set();
  for (const entry of vnsExtSortCookieEntries(map)) {
    const bySite = entry.siteId === platform;
    for (const c of entry.cookies) {
      if (!c || !c.name) continue;
      const domainHit = domains.some((d) => vnsExtDomainMatch(c.domain, d) || vnsExtDomainMatch(d, c.domain));
      if (!bySite && !domainHit) continue;
      const key = `${c.name}\u0000${c.domain || ""}\u0000${c.path || "/"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
  }
  return out;
}

/** Cookie header for a URL, using extension cookies whose domain matches the host. */
function vnsExtExtensionCookieHeaderForUrl(settings, url) {
  let host = "";
  try { host = new URL(String(url || "")).hostname; } catch (e) { return ""; }
  if (!host) return "";
  const map = (settings && settings.extensionCookies) || {};
  const seen = new Set();
  const picked = [];
  for (const entry of vnsExtSortCookieEntries(map)) {
    for (const c of entry.cookies) {
      if (!c || !c.name) continue;
      if (!vnsExtDomainMatch(host, c.domain)) continue;
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      picked.push(c);
    }
  }
  return vnsExtCookieHeader(picked);
}

function vnsExtSanitizeSegment(raw, max = 80) {
  return String(raw == null ? "" : raw)
    .replace(/[\\/:*?"<>|#^\[\]\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function vnsExtSanitizeFolder(raw, fallback) {
  const segs = [];
  for (const part of String(raw == null ? "" : raw).replace(/\\/g, "/").split("/")) {
    const s = vnsExtSanitizeSegment(part, 80);
    if (!s || s === "." || s === "..") continue;
    segs.push(s);
    if (segs.length >= 8) break;
  }
  return segs.join("/") || fallback || "Clippings";
}

function vnsExtSanitizeFilename(raw, fallback) {
  let s = String(raw == null ? "" : raw).replace(/\.md$/i, "");
  s = vnsExtSanitizeSegment(s, 120);
  if (!s || s === "." || s === "..") s = vnsExtSanitizeSegment(fallback, 120) || "未命名剪藏";
  return s;
}

function vnsExtStripFrontmatter(markdown) {
  const s = String(markdown || "");
  const m = s.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
  return m ? s.slice(m[0].length).trim() : s.trim();
}

function vnsExtCleanCookie(c) {
  if (!c || typeof c !== "object") return null;
  const name = String(c.name || "").trim().slice(0, 256);
  if (!name) return null;
  const value = String(c.value == null ? "" : c.value);
  if (value.length > VNS_EXT_COOKIE_VALUE_MAX) return null;
  const domain = String(c.domain || "").trim().toLowerCase().slice(0, 253);
  let path = String(c.path || "/").trim().slice(0, 512) || "/";
  if (!path.startsWith("/")) path = `/${path}`;
  const sameSite = ["unspecified", "no_restriction", "lax", "strict", "none"].includes(c.sameSite) ? c.sameSite : "unspecified";
  const exp = Number(c.expirationDate);
  const out = {
    name,
    value,
    domain,
    path,
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite,
    session: !!c.session || !Number.isFinite(exp),
    expirationDate: Number.isFinite(exp) ? exp : null,
  };
  if (c.partitionKey && typeof c.partitionKey === "object" && c.partitionKey.topLevelSite) {
    out.partitionKey = { topLevelSite: String(c.partitionKey.topLevelSite).slice(0, 253), hasCrossSiteAncestor: !!c.partitionKey.hasCrossSiteAncestor };
  }
  if (c.firstPartyDomain) out.firstPartyDomain = String(c.firstPartyDomain).slice(0, 253);
  if (c.storeId) out.storeId = String(c.storeId).slice(0, 120);
  return out;
}

class VnsExtensionBridge {
  constructor(plugin) {
    this.plugin = plugin;
    this.server = null;
    this.port = 0;
    this._starting = null;
    this._pairFailures = new Map();
    // Live push to paired extensions (SSE) + visible session info.
    this._events = new Set();
    this._eventSeq = 0;
  }

  get enabled() {
    // 必须显式开启：老版本存过 true 的用户保持开启，新用户默认不监听端口
    return !!(this.plugin && this.plugin.settings && this.plugin.settings.extensionBridgeEnabled === true);
  }

  getPairingCode() {
    return String((this.plugin && this.plugin.settings && this.plugin.settings.extensionPairingCode) || "");
  }

  status() {
    return {
      running: !!this.server,
      port: this.port,
      enabled: this.enabled,
      code: this.getPairingCode(),
    };
  }

  async start() {
    if (this.server) return this.port;
    if (this._starting) return this._starting;
    this._starting = this._start().finally(() => { this._starting = null; });
    return this._starting;
  }

  async _start() {
    if (!this.enabled) return 0;
    await this._ensureSecrets();
    const httpMod = require("http");
    const server = httpMod.createServer((req, res) => {
      this._handle(req, res).catch((e) => {
        try {
          if (!res.headersSent) this._sendJson(res, 500, { error: "内部错误", code: "INTERNAL" });
          else res.end();
        } catch (e2) { /* ignore */ }
        console.warn("[vns] 浏览器扩展桥接请求失败：", e && e.message);
      });
    });
    server.keepAliveTimeout = 5000;
    const base = Math.min(65535, Math.max(1024, Number(this.plugin.settings.extensionBridgePort) || VNS_EXT_BRIDGE_BASE_PORT));
    let lastErr = null;
    for (let i = 0; i < VNS_EXT_BRIDGE_PORT_TRIES; i += 1) {
      const port = base + i;
      if (port > 65535) break;
      try {
        await new Promise((resolve, reject) => {
          const onError = (err) => { server.removeListener("listening", onListening); reject(err); };
          const onListening = () => { server.removeListener("error", onError); resolve(); };
          server.once("error", onError);
          server.once("listening", onListening);
          server.listen(port, "127.0.0.1");
        });
        this.server = server;
        this.port = port;
        server.on("error", (e) => console.warn("[vns] 浏览器扩展桥接错误：", e && e.message));
        console.debug(`[vns] 浏览器扩展桥接已启动 127.0.0.1:${port}`);
        return port;
      } catch (e) {
        lastErr = e;
        if (!e || e.code !== "EADDRINUSE") break;
      }
    }
    try { server.close(); } catch (e) { /* ignore */ }
    throw new Error(`浏览器扩展桥接启动失败：${(lastErr && lastErr.message) || "端口被占用"}`);
  }

  async stop() {
    const server = this.server;
    this.server = null;
    this.port = 0;
    this._stopEvents();
    if (!server) return;
    try { server.closeAllConnections && server.closeAllConnections(); } catch (e) { /* ignore */ }
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      try { server.close(() => finish()); } catch (e) { finish(); }
      setTimeout(finish, 800);
    });
  }

  async restart() {
    await this.stop();
    return this.start();
  }

  async _ensureSecrets() {
    const crypto = require("crypto");
    const s = this.plugin.settings;
    let changed = false;
    if (!s.extensionBridgeToken) {
      s.extensionBridgeToken = crypto.randomBytes(32).toString("hex");
      changed = true;
    }
    if (!vnsExtNormalizePairingCode(s.extensionPairingCode)) {
      s.extensionPairingCode = vnsExtNewPairingCode();
      changed = true;
    }
    if (changed) {
      try { await this.plugin.saveSettings(); } catch (e) { console.warn("[vns] 保存扩展桥接密钥失败：", e && e.message); }
    }
  }

  /** Regenerate both the pairing code and the bearer token (revokes old pairings). */
  async regeneratePairing() {
    const crypto = require("crypto");
    const s = this.plugin.settings;
    s.extensionPairingCode = vnsExtNewPairingCode();
    s.extensionBridgeToken = crypto.randomBytes(32).toString("hex");
    s.extensionBridgeClient = null;
    await this.plugin.saveSettings();
    this._pairFailures.clear();
    this.emit("revoked", { reason: "regenerated" });
    return s.extensionPairingCode;
  }

  _sendJson(res, status, payload) {
    const body = Buffer.from(JSON.stringify(payload == null ? {} : payload), "utf8");
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Length", String(body.length));
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(body);
  }

  _cors(req, res) {
    const origin = String(req.headers.origin || "");
    if (!origin) return true; // local tools / tests; auth still required
    if (!/^(chrome-extension|moz-extension):\/\//i.test(origin)) return false;
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "600");
    return true;
  }

  _authorized(req) {
    const token = String((this.plugin.settings && this.plugin.settings.extensionBridgeToken) || "");
    const header = String(req.headers.authorization || "");
    const m = header.match(/^Bearer\s+(.+)$/i);
    if (!m) return false;
    return vnsExtSafeEqual(m[1].trim(), token);
  }

  /** Look up the paired client metadata (stored on the settings while paired). */
  _clientPayload() {
    const s = this.plugin.settings || {};
    const c = s.extensionBridgeClient;
    if (!c || typeof c !== "object" || !c.name) return null;
    return {
      id: String(c.id || "").slice(0, 120),
      name: String(c.name || "").slice(0, 120),
      version: String(c.version || "").slice(0, 40),
      pairedAt: Number(c.pairedAt) || 0,
    };
  }

  /** Push an event to every open SSE stream. Never throws; no-op without listeners. */
  emit(event, data) {
    this._eventSeq += 1;
    const frame = `event: ${String(event || "message")}\nid: ${this._eventSeq}\ndata: ${JSON.stringify(data == null ? {} : data)}\n\n`;
    for (const res of this._events) {
      try { res.write(frame); } catch (e) { this._events.delete(res); }
    }
    return this._eventSeq;
  }

  _stopEvents() {
    for (const res of this._events) {
      try { res.end(); } catch (e) { /* ignore */ }
    }
    this._events.clear();
  }

  _pairAllowed(ip) {
    const now = Date.now();
    const key = String(ip || "local");
    const arr = (this._pairFailures.get(key) || []).filter((t) => now - t < 60000);
    if (arr.length >= 8) {
      this._pairFailures.set(key, arr);
      return false;
    }
    arr.push(now);
    this._pairFailures.set(key, arr);
    return true;
  }

  _readBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let tooLarge = false;
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          tooLarge = true;
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (tooLarge) {
          const err = new Error("请求内容过大");
          err.code = "TOO_LARGE";
          reject(err);
          return;
        }
        resolve(Buffer.concat(chunks).toString("utf8"));
      });
      req.on("error", (e) => reject(e));
    });
  }

  async _readJson(req, maxBytes) {
    const text = await this._readBody(req, maxBytes);
    if (!text.trim()) return {};
    try {
      const v = JSON.parse(text);
      if (!v || typeof v !== "object" || Array.isArray(v)) {
        const err = new Error("请求体必须是 JSON 对象");
        err.code = "BAD_JSON";
        throw err;
      }
      return v;
    } catch (e) {
      if (e && e.code === "BAD_JSON") throw e;
      const err = new Error("请求体不是合法 JSON");
      err.code = "BAD_JSON";
      throw err;
    }
  }

  async _handle(req, res) {
    const url = new URL(String(req.url || "/"), "http://127.0.0.1");
    const path = url.pathname;
    const method = String(req.method || "GET").toUpperCase();
    const originOk = this._cors(req, res);
    if (!originOk) {
      this._sendJson(res, 403, { error: "不允许的来源", code: "BAD_ORIGIN" });
      return;
    }
    if (method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (path === "/v1/ping" && method === "GET") {
      this._sendJson(res, 200, {
        ok: true,
        app: VNS_EXT_BRIDGE_APP,
        protocol: VNS_EXT_BRIDGE_PROTOCOL,
        version: String((this.plugin.manifest && this.plugin.manifest.version) || ""),
        pairingRequired: true,
      });
      return;
    }
    if (path === "/v1/pair" && method === "POST") {
      const ip = (req.socket && req.socket.remoteAddress) || "local";
      if (!this._pairAllowed(ip)) {
        this._sendJson(res, 429, { error: "尝试次数过多，请稍后再试", code: "RATE_LIMITED" });
        return;
      }
      let body;
      try { body = await this._readJson(req, 64 * 1024); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      await this._ensureSecrets();
      const got = vnsExtNormalizePairingCode(body.code);
      const want = vnsExtNormalizePairingCode(this.plugin.settings.extensionPairingCode);
      if (!got || !want || !vnsExtSafeEqual(got, want)) {
        this._sendJson(res, 400, { error: "配对码不正确", code: "BAD_PAIRING_CODE" });
        return;
      }
      this._pairFailures.delete(ip);
      this.plugin.settings.extensionBridgeClient = {
        id: String((body.client && body.client.id) || "").slice(0, 120),
        name: String((body.client && body.client.name) || "浏览器扩展").slice(0, 120),
        version: String((body.client && body.client.version) || "").slice(0, 40),
        pairedAt: Date.now(),
      };
      try { await this.plugin.saveSettings(); } catch (e) { /* session info is optional */ }
      console.debug("[vns] 浏览器扩展配对成功");
      this._sendJson(res, 200, {
        ok: true,
        token: this.plugin.settings.extensionBridgeToken,
        status: this._statusPayload(),
      });
      // Notify already-paired clients after the response is written; the new
      // client gets its session info in the pair response status.
      this.emit("paired", { client: this._clientPayload() });
      return;
    }
    if (path.startsWith("/v1/") && !this._authorized(req)) {
      this._sendJson(res, 401, { error: "未授权或配对已失效", code: "UNAUTHORIZED" });
      return;
    }
    if (path === "/v1/status" && method === "GET") {
      this._sendJson(res, 200, this._statusPayload());
      return;
    }
    // SSE: live push to paired extensions. Polling GET endpoints stay available.
    if (path === "/v1/events" && method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write(`event: hello\nid: ${this._eventSeq}\ndata: ${JSON.stringify({ client: this._clientPayload() })}\n\n`);
      this._events.add(res);
      const ping = setInterval(() => { try { res.write(": ping\n\n"); } catch (e) { /* closed */ } }, 20000);
      req.on("close", () => { clearInterval(ping); this._events.delete(res); });
      return;
    }
    if (path === "/v1/cookies" && method === "GET") {
      this._sendJson(res, 200, this._cookiesMetadataPayload());
      return;
    }
    if (path === "/v1/cookies" && method === "POST") {
      let body;
      try { body = await this._readJson(req, VNS_EXT_COOKIE_MAX_BYTES); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      try {
        const result = await this._saveCookies(body);
        this._sendJson(res, 200, result);
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "保存 Cookie 失败", code: e.code || "BAD_REQUEST" });
      }
      return;
    }
    if (path === "/v1/clips" && method === "POST") {
      let body;
      try { body = await this._readJson(req, VNS_EXT_CLIP_MAX_BYTES); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      try {
        const result = await this._saveClip(body);
        this._sendJson(res, 200, result);
        this.emit("clip-saved", { path: result && result.path, created: !!(result && result.created), updated: !!(result && result.updated) });
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "保存剪藏失败", code: e.code || "BAD_REQUEST" });
      }
      return;
    }
    if (path === "/v1/open" && method === "POST") {
      let body;
      try { body = await this._readJson(req, 64 * 1024); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      try {
        const result = await this._openNote(body);
        this._sendJson(res, 200, result);
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "打开笔记失败", code: e.code || "BAD_REQUEST" });
      }
      return;
    }
    // 扩展生成笔记：把插件里配置的大模型（llmBaseUrl / llmApiKey / noteModel / magpie）借给扩展用。
    // 扩展本身不保存 API Key，只通过配对令牌调用本机桥接。
    // 剪藏时间戳补全：先预览（只读）再按选定范围执行；不再无条件改动整个 Clippings 目录。
    if (path === "/v1/enrich-preview" && method === "POST") {
      let body;
      try { body = await this._readJson(req, VNS_EXT_ANNOTATION_MAX_BYTES); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      try {
        this._sendJson(res, 200, await this._previewEnrichClippings(body));
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "预览失败", code: e.code || "BAD_REQUEST" });
      }
      return;
    }
    if (path === "/v1/annotation" && method === "POST") {
      let body;
      try { body = await this._readJson(req, VNS_EXT_ANNOTATION_MAX_BYTES); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      try {
        const result = await this._appendAnnotation(body);
        this._sendJson(res, 200, result);
        this.emit("annotation-written", { path: result && result.path, anchor: result && result.anchor });
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "写入批注失败", code: e.code || "BAD_REQUEST" });
      }
      return;
    }
    if (path === "/v1/notes-exist" && method === "POST") {
      let body;
      try { body = await this._readJson(req, VNS_EXT_ANNOTATION_MAX_BYTES); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      try {
        this._sendJson(res, 200, this._checkNotesExist(body));
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "检查笔记失败", code: e.code || "BAD_REQUEST" });
      }
      return;
    }
    if (path === "/v1/annotations" && method === "GET") {
      const want = url.searchParams.get("path") || "";
      try {
        this._sendJson(res, 200, await this._listAnnotations(want));
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "读取批注失败", code: e.code || "BAD_REQUEST" });
      }
      return;
    }
    if (path === "/v1/note-config" && method === "GET") {
      this._sendJson(res, 200, this._noteConfigPayload());
      return;
    }
    if (path === "/v1/note" && method === "POST") {
      let body;
      try { body = await this._readJson(req, VNS_EXT_NOTE_MAX_BYTES); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      if (!this.plugin.hasLlm || !this.plugin.hasLlm()) {
        this._sendJson(res, 400, { error: "还没有在 Video Note Studio 插件里配置大模型（设置 → 模型 API）", code: "NO_LLM" });
        return;
      }
      try {
        const result = await this._generateNote(body);
        this._sendJson(res, 200, result);
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "生成笔记失败", code: e.code || "LLM_ERROR" });
      }
      return;
    }
    // 展开「视频 URL → 插件同款视频笔记」：扩展只传 URL，插件自己取字幕 / 转录，
    // 用插件相同的提示词和笔记格式生成 Markdown（不落盘，交回扩展编辑器保存）。
    if (path === "/v1/note-url" && method === "POST") {
      let body;
      try { body = await this._readJson(req, 64 * 1024); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      try {
        const result = await this._generateNoteFromUrl(body);
        this._sendJson(res, 200, result);
      } catch (e) {
        this._sendJson(res, e.status || 400, { error: e.message || "取视频字幕 / 转录失败", code: e.code || "NOTE_URL_ERROR" });
      }
      return;
    }
    // 剪藏补全：对 Clippings 目录里缺时间戳的视频剪藏，用插件现有的 enrichClippings 逻辑补「## 时间戳」。
    if (path === "/v1/enrich" && method === "POST") {
      if (typeof this.plugin.enrichClippings !== "function" && typeof this.plugin.enrichClippingsPaths !== "function") {
        this._sendJson(res, 400, { error: "当前插件版本不支持补全剪藏", code: "UNSUPPORTED" });
        return;
      }
      let body;
      try { body = await this._readJson(req, VNS_EXT_ANNOTATION_MAX_BYTES); } catch (e) {
        this._sendJson(res, e.code === "TOO_LARGE" ? 413 : 400, { error: e.message, code: e.code || "BAD_REQUEST" });
        return;
      }
      this._extRequestBody = body || {};
      try {
        // 作用域补全：只写用户预览后确认的笔记（当前篇 / 目录最多 15 篇）；指定路径时逐个调用插件单篇写入。
        const scope = String((body && body.scope) || "folder").toLowerCase();
        const wantPath = String((body && body.path) || "").trim();
        const preview = await this._previewEnrichClippings({ scope, path: wantPath });
        const items = (preview && preview.items) || [];
        if (!items.length) {
          this._sendJson(res, 200, { ok: true, updated: 0, items: [], message: "没有需要补全的剪藏（或缺 source / 已有时间戳）" });
          return;
        }
        // 单篇补全：若插件支持 enrichClippingsPaths(paths)，只写选定路径；否则回退旧版整目录补全（仅目录范围）。
        let updated = 0;
        const results = [];
        if (typeof this.plugin.enrichClippingsPaths === "function") {
          const r = await this.plugin.enrichClippingsPaths(items.map((it) => it.path));
          updated = (r && r.updated) || 0;
          results.push(...((r && r.items) || []));
        } else if (typeof this.plugin.enrichClippings === "function") {
          // 旧插件版本不支持按路径补全：只允许整目录（scope=folder 且无指定 path）。
          if (scope === "current" || wantPath) {
            this._sendJson(res, 400, { error: "当前插件版本不支持只补全单篇笔记，请升级插件到最新版", code: "UNSUPPORTED_SCOPE" });
            return;
          }
          await this.plugin.enrichClippings();
          updated = items.length;
          for (const it of items) results.push({ path: it.path, title: it.title, ok: true });
        } else {
          this._sendJson(res, 400, { error: "当前插件版本不支持补全剪藏", code: "UNSUPPORTED" });
          return;
        }
        this._sendJson(res, 200, { ok: true, updated, count: items.length, items: results, message: updated ? `已补全 ${updated} 篇剪藏的时间戳` : "没有成功补全的剪藏（可能都没有字幕）" });
      } catch (e) {
        this._sendJson(res, 400, { error: e.message || "补全剪藏失败", code: e.code || "ENRICH_ERROR" });
      }
      return;
    }
    this._sendJson(res, 404, { error: "接口不存在", code: "NOT_FOUND" });
  }

  async _generateNoteFromUrl(body) {
    const url = String((body && body.url) || "").trim();
    const link = detectLink(url);
    const kinds = ["bilibili", "youtube", "tiktok", "douyin"];
    if (!link || !link.url || !kinds.includes(link.kind)) {
      const err = new Error("不是可识别的视频链接（支持 B站 / YouTube / 抖音 / TikTok）");
      err.code = "UNSUPPORTED_URL";
      throw err;
    }
    // 用用户给的 URL 覆盖规范化后的地址，避免丢分 P 之类参数。
    link.url = url;
    let transcript = [];
    try {
      if (typeof this.plugin.fetchTranscript === "function") transcript = await this.plugin.fetchTranscript(link);
    } catch (e) { transcript = []; }
    if (!Array.isArray(transcript) || !transcript.length) {
      const err = new Error("没有取到该视频的字幕 / 转录（可能需要登录字幕或本机转录环境）");
      err.code = "NO_TRANSCRIPT";
      throw err;
    }
    const lines = [];
    for (const row of transcript) {
      const t = Array.isArray(row) ? row[0] : row.t;
      const s = Array.isArray(row) ? row[1] : row.s;
      if (!s) continue;
      const mm = Math.floor((Number(t) || 0) / 60);
      const ss = Math.floor((Number(t) || 0) % 60);
      lines.push(`[${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}] ${String(s).replace(/\s+/g, " ").trim()}`);
    }
    const material = lines.join("\n").slice(0, 120000);
    if (!material) {
      const err = new Error("字幕内容为空");
      err.code = "EMPTY_TRANSCRIPT";
      throw err;
    }
    return await this._generateNote({
      kind: "video",
      material,
      title: String((body && body.title) || "").slice(0, 200),
      url,
    });
  }

  _noteConfigPayload() {
    const s = (this.plugin && this.plugin.settings) || {};
    const hasLlm = !!(this.plugin && typeof this.plugin.hasLlm === "function" ? this.plugin.hasLlm() : (s.magpieEnabled || s.llmApiKey));
    const model = String(s.noteModel || (s.magpieEnabled ? s.magpieModel : s.llmModel) || "").trim();
    return {
      ok: true,
      enabled: hasLlm,
      model: hasLlm ? model : "",
      // 只回传提示词与结构信息，绝不回传 llmApiKey / 任何密钥
      system: String((typeof SYSTEM_NOTE !== "undefined" && SYSTEM_NOTE) || ""),
      systemLight: String((typeof SYSTEM_NOTE_LIGHT !== "undefined" && SYSTEM_NOTE_LIGHT) || ""),
      videoPrompt: String((typeof DEFAULT_PROMPT_DEEP_TS !== "undefined" && DEFAULT_PROMPT_DEEP_TS) || ""),
      articlePrompt: String((typeof DEFAULT_PROMPT_DEEP_ARTICLE !== "undefined" && DEFAULT_PROMPT_DEEP_ARTICLE) || ""),
      autoTags: s.autoTags !== false,
      deepNotes: s.deepNotes !== false,
      extraFrontmatter: String(s.extraFrontmatter || ""),
      autoBlock: {
        start: typeof AUTO_MARK_START !== "undefined" ? AUTO_MARK_START : "<!-- vns:auto:start -->",
        end: typeof AUTO_MARK_END !== "undefined" ? AUTO_MARK_END : "<!-- vns:auto:end -->",
      },
      folder: String(s.contentRoot || s.inboxFolder || "Clippings"),
    };
  }

  /** 调插件自己的大模型接口，生成笔记 / 追问回答（返回模型输出的 Markdown）。
   *  body.kind === "ask" 或 body.cite 时走 A7：把材料切成带编号 [n] 的片段，返回 citations。 */
  async _generateNote(body) {
    const isAsk = !!(body && body.kind === "ask");
    const kind = body && body.kind === "video" ? "video" : "article";
    const question = String((body && body.question) || "").trim();
    const material = String((body && body.material) || "").trim();
    if (isAsk && !question) {
      const err = new Error("没有要追问的问题");
      err.code = "EMPTY_QUESTION";
      throw err;
    }
    if (!material) {
      const err = new Error("没有可交给模型的页面内容");
      err.code = "EMPTY_MATERIAL";
      throw err;
    }
    const title = String((body && body.title) || "").slice(0, 200);
    const url = String((body && body.url) || "").slice(0, 2000);
    const s = this.plugin.settings || {};
    const useMagpie = !!s.magpieEnabled;
    const base = String(useMagpie ? (s.magpieBaseUrl || "http://127.0.0.1:3425/v1") : (s.llmBaseUrl || "")).trim().replace(/\/+$/, "");
    if (!base) {
      const err = new Error("插件里没有填模型 API 的 Base URL（设置 → 模型 API）");
      err.code = "NO_LLM";
      throw err;
    }
    const wantCite = !!(body && body.cite) || isAsk;
    let citations = [];
    const capMaterial = material.slice(0, 120000);
    let materialForPrompt = capMaterial;
    if (wantCite) {
      const lines = capMaterial.split(/\r?\n+/).map((l) => l.trim()).filter((l) => l.length >= 2);
      const maxChunks = isAsk ? 36 : 60;
      citations = lines.slice(0, maxChunks).map((line, i) => ({
        id: i + 1,
        label: line.replace(/\s+/g, " ").slice(0, 120),
        url: url || "",
      }));
      if (citations.length) {
        const header = isAsk
          ? "以下为带编号的原文片段，请用 [编号] 标注每条结论依据："
          : "材料（带编号，生成时可在小节后标注 [编号] 引用）：";
        materialForPrompt = header + "\n" + citations.map((c) => "[" + c.id + "] " + c.label + (c.url ? "\n来源：" + c.url : "")).join("\n");
      }
    }
    const askLimit = Math.max(50, Math.min(4000, Number((body && body.length) || 200)));
    const askPrompt = "请只根据给定材料回答下面的问题，结论先行，再给依据，简洁分点，不超过 " + askLimit + " 字；回答中请在相关句子后用 [编号] 标注引用来源（编号必须来自材料片段）；材料里没有就直说没有。";
    const defaultPrompt = isAsk
      ? askPrompt
      : kind === "video"
        ? String(typeof DEFAULT_PROMPT_DEEP_TS !== "undefined" ? DEFAULT_PROMPT_DEEP_TS : "")
        : String(typeof DEFAULT_PROMPT_DEEP_ARTICLE !== "undefined" ? DEFAULT_PROMPT_DEEP_ARTICLE : "");
    const system = isAsk
      ? "你是严谨的阅读助手，回答只依据材料，引用编号须对应给定片段。"
      : String(typeof SYSTEM_NOTE !== "undefined" && SYSTEM_NOTE ? SYSTEM_NOTE : "");
    const prompt = String((body && body.prompt) || defaultPrompt || "");
    if (!prompt) {
      const err = new Error("没有笔记提示词模板");
      err.code = "NO_PROMPT";
      throw err;
    }
    const userLines = ["标题：" + (title || "（无）"), "来源：" + (url || "（无）"), "", prompt, ""];
    if (isAsk) { userLines.push("问题：" + question, ""); }
    userLines.push("---", "材料：", materialForPrompt);
    if (wantCite && citations.length && !isAsk) {
      userLines.push("", "请在正文里用 [编号] 标注引用来源，并在末尾用「## 引用」列出所用编号。");
    }
    const user = userLines.join("\n");

    const headers = { "Content-Type": "application/json", Accept: "application/json" };
    if (!useMagpie && s.llmApiKey) headers.Authorization = `Bearer ${s.llmApiKey}`;
    const model = String(s.noteModel || (useMagpie ? s.magpieModel : s.llmModel) || "").trim();
    const payload = {
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.3,
      max_tokens: 4000,
      stream: false,
    };
    let res;
    try {
      res = await requestUrlTimeout(
        { url: `${base}/chat/completions`, method: "POST", headers, body: JSON.stringify(payload), throw: false },
        VNS_EXT_NOTE_TIMEOUT_MS,
      );
    } catch (e) {
      const err = new Error(`调用大模型失败：${(e && e.message) || e}`);
      err.code = "TIMEOUT";
      err.status = 504;
      throw err;
    }
    if (!res || res.status >= 400) {
      let detail = "";
      try {
        const j = res && res.json ? res.json : (res && res.text ? JSON.parse(res.text) : null);
        detail = j && j.error && (j.error.message || j.error) ? String(j.error.message || j.error) : "";
      } catch (e2) { /* ignore */ }
      const err = new Error(`大模型返回错误${res ? `（HTTP ${res.status}）` : ""}${detail ? `：${detail.slice(0, 200)}` : ""}`);
      err.code = "LLM_HTTP_ERROR";
      err.status = 502;
      throw err;
    }
    let data = res.json;
    if (!data) {
      try { data = JSON.parse(res.text || "{}"); } catch (e) { data = null; }
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
      ? String(data.choices[0].message.content || "")
      : "";
    if (!text.trim()) {
      const err = new Error("大模型没有返回内容");
      err.code = "LLM_EMPTY";
      err.status = 502;
      throw err;
    }

    const out = { ok: true, kind: isAsk ? "ask" : kind, model, markdown: text.trim() };
    if (wantCite && citations.length) out.citations = citations;
    if (isAsk) out.answer = text.trim();
    return out;
  }

  _statusPayload() {
    const map = this.plugin.settings.extensionCookies || {};
    let total = 0;
    for (const entry of Object.values(map)) total += Array.isArray(entry && entry.cookies) ? entry.cookies.length : 0;
    return {
      ok: true,
      app: VNS_EXT_BRIDGE_APP,
      protocol: VNS_EXT_BRIDGE_PROTOCOL,
      version: String((this.plugin.manifest && this.plugin.manifest.version) || ""),
      vault: String((this.plugin.app && this.plugin.app.vault && this.plugin.app.vault.getName && this.plugin.app.vault.getName()) || ""),
      cookies: { sites: Object.keys(map).length, total },
      client: this._clientPayload(),
      pairingRequired: true,
    };
  }

  _cookiesMetadataPayload() {
    const map = this.plugin.settings.extensionCookies || {};
    const list = vnsExtSortCookieEntries(map).map((e) => ({
      siteId: e.siteId || "",
      label: e.label || "",
      hostname: e.hostname || "",
      updatedAt: e.updatedAt || 0,
      count: e.cookies.length,
      names: e.cookies.map((c) => c.name).slice(0, 100),
    }));
    return { ok: true, cookies: list };
  }

  async _saveCookies(body) {
    const site = body && body.site && typeof body.site === "object" ? body.site : {};
    const id = String(site.id || "generic").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40) || "generic";
    const generic = id === "generic" || !!site.generic;
    const hostname = String(site.hostname || "").toLowerCase().replace(/[^a-z0-9.:-]/g, "").slice(0, 253);
    const label = String(site.label || (generic ? hostname : id)).slice(0, 80) || id;
    const raw = Array.isArray(body && body.cookies) ? body.cookies : [];
    const clean = [];
    const seen = new Set();
    for (const c of raw) {
      if (clean.length >= VNS_EXT_COOKIE_MAX) break;
      const cc = vnsExtCleanCookie(c);
      if (!cc) continue;
      // 分区 Cookie（CHIPS）与跨方 Cookie 同名但归属不同，按归属分开存。
      const attr = cc.partitionKey ? `${cc.partitionKey.topLevelSite}|${cc.partitionKey.hasCrossSiteAncestor ? 1 : 0}` : (cc.firstPartyDomain || cc.storeId || "");
      const key = `${cc.name}\u0000${cc.domain}\u0000${cc.path}\u0000${attr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push(cc);
    }
    if (!clean.length) {
      const err = new Error("没有可保存的 Cookie");
      err.code = "EMPTY_COOKIES";
      throw err;
    }
    const header = vnsExtCookieHeader(clean);
    const entry = {
      siteId: id,
      label,
      hostname: hostname || (generic ? "unknown" : ""),
      generic,
      updatedAt: Date.now(),
      cookies: clean,
      header,
    };
    const map = Object.assign({}, this.plugin.settings.extensionCookies || {});
    const key = generic ? `site:${hostname || "unknown"}` : id;
    map[key] = entry;
    // Generic site entries are unbounded in theory; keep the newest 50 so a
    // user who captures many sites cannot grow data.json indefinitely.
    if (generic) {
      const genericKeys = Object.keys(map).filter((k) => map[k] && map[k].generic);
      if (genericKeys.length > 50) {
        genericKeys
          .sort((a, b) => Number(map[a].updatedAt || 0) - Number(map[b].updatedAt || 0))
          .slice(0, genericKeys.length - 50)
          .forEach((k) => { delete map[k]; });
      }
    }
    this.plugin.settings.extensionCookies = map;

    // Bridge into the plugin's existing login paths.
    try {
      if (id === "bilibili") {
        const obj = {};
        for (const c of clean) obj[c.name] = c.value;
        this.plugin.settings.biliCookies = obj;
        if (typeof this.plugin.applyBiliCookies === "function") await this.plugin.applyBiliCookies().catch(() => {});
      } else if (id === "douyin") {
        this.plugin.settings.douyinCookieHeader = header;
        this.plugin.settings.douyinCookieAt = Date.now();
        await this._applyCookiesToPartition("persist:vns-douyin", clean).catch(() => {});
      } else {
        await this._applyCookiesToPartition(WEB_PARTITION, clean).catch(() => {});
      }
    } catch (e) {
      console.warn("[vns] 扩展 Cookie 应用到插件登录态失败：", e && e.message);
    }
    await this.plugin.saveSettings();
    console.debug(`[vns] 浏览器扩展 Cookie 已接收：${id}，${clean.length} 个`);
    return { ok: true, stored: clean.length, siteId: id, platform: id, updatedAt: entry.updatedAt };
  }

  async _applyCookiesToPartition(partition, cookies) {
    try {
      const electron = require("electron");
      const remote = electron && electron.remote;
      const sessionApi = (remote && remote.session) || (electron && electron.session) || null;
      const ses = sessionApi && typeof sessionApi.fromPartition === "function" ? sessionApi.fromPartition(partition) : null;
      if (!ses || !ses.cookies || typeof ses.cookies.set !== "function") return false;
      for (const c of cookies || []) {
        const domain = String(c.domain || "").replace(/^\./, "");
        if (!domain) continue;
        const details = {
          url: `https://${domain}${c.path || "/"}`,
          name: c.name,
          value: c.value,
          path: c.path || "/",
          secure: !!c.secure,
          httpOnly: !!c.httpOnly,
        };
        if (c.domain) details.domain = c.domain;
        if (c.session) details.session = true;
        else if (c.expirationDate) details.expirationDate = c.expirationDate;
        if (c.sameSite && ["unspecified", "no_restriction", "lax", "strict"].includes(c.sameSite)) details.sameSite = c.sameSite;
        try { await ses.cookies.set(details); } catch (e) { /* skip invalid/expired cookie */ }
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  async _saveClip(body) {
    let markdown = String(body && body.markdown != null ? body.markdown : "");
    if (!markdown.trim()) {
      const err = new Error("剪藏内容是空的");
      err.code = "EMPTY_CLIP";
      throw err;
    }
    if (Buffer.byteLength(markdown, "utf8") > VNS_EXT_CLIP_MAX_BYTES) {
      const err = new Error("剪藏内容过大");
      err.code = "TOO_LARGE";
      err.status = 413;
      throw err;
    }
    const mode = ["create", "overwrite", "append"].includes(body && body.mode) ? body.mode : "create";
    const fallbackFolder = (this.plugin.settings && (this.plugin.settings.contentRoot || this.plugin.settings.inboxFolder)) || "Clippings";
    const folder = vnsExtSanitizeFolder(body && body.folder, fallbackFolder);
    const title = String((body && body.title) || "").slice(0, 200);
    const base = vnsExtSanitizeFilename((body && body.filename) || title, title || "未命名剪藏");
    const vault = this.plugin.app && this.plugin.app.vault;
    if (!vault) {
      const err = new Error("找不到 Obsidian 库");
      err.code = "NO_VAULT";
      throw err;
    }
    await ensureFolder(this.plugin.app, folder);
    // 剪藏图片：扩展在 downloadImages 开启时把正文里的远程图片以 base64 送来（最多 40 张、每张 ≤ 2MB），
    // 插件保存到 <笔记目录>/_附件/ 并把 Markdown 里的图片地址改写成本地链接。
    const images = Array.isArray(body && body.images) ? body.images : [];
    if (images.length) {
      const attachmentFolder = normalizePath(`${folder}/_附件`);
      await ensureFolder(this.plugin.app, attachmentFolder);
      for (const img of images.slice(0, 40)) {
        const src = String((img && img.url) || "");
        const b64 = String((img && img.base64) || "");
        if (!src || !b64 || b64.length > 3 * 1024 * 1024) continue;
        let bytes;
        try { bytes = Buffer.from(b64, "base64"); } catch (e) { continue; }
        if (!bytes.length) continue;
        const rawName = String((img && img.filename) || "").trim() || src.split("/").pop().split("?")[0] || "image";
        let name = vnsExtSanitizeFilename(rawName, "image");
        if (!/\.[A-Za-z0-9]{2,5}$/.test(name)) {
          const mt = String((img && img.mime) || "").toLowerCase();
          const ext = mt.includes("png") ? ".png" : mt.includes("webp") ? ".webp" : mt.includes("gif") ? ".gif" : ".jpg";
          name += ext;
        }
        let dest = normalizePath(`${attachmentFolder}/${name}`);
        let n = 2;
        while (vault.getAbstractFileByPath(dest)) {
          const dot = name.lastIndexOf(".");
          dest = normalizePath(`${attachmentFolder}/${dot > 0 ? name.slice(0, dot) + `-${n}` + name.slice(dot) : name + `-${n}`}`);
          n += 1;
        }
        try { await vault.createBinary(dest, bytes); } catch (e) { continue; }
        const link = `![[_附件/${dest.split("/").pop()}]]`;
        markdown = markdown.split(`](${src})`).join(`](${link.slice(1, -1)})`);
        markdown = markdown.split(`![](${src})`).join(link);
      }
      if (Buffer.byteLength(markdown, "utf8") > VNS_EXT_CLIP_MAX_BYTES) {
        const err = new Error("剪藏内容过大");
        err.code = "TOO_LARGE";
        err.status = 413;
        throw err;
      }
    }
    let path = normalizePath(`${folder}/${base}.md`);
    let file = vault.getAbstractFileByPath(path);
    if (file && !(file instanceof TFile)) {
      const err = new Error("目标路径是一个文件夹");
      err.code = "PATH_IS_FOLDER";
      throw err;
    }
    let updated = false;
    let finalPath = path;
    if (mode === "create") {
      if (file) {
        finalPath = uniquePath(this.plugin.app, folder, base);
        file = null;
      }
      await vault.create(finalPath, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
    } else if (mode === "overwrite") {
      if (file) {
        await vault.modify(file, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
        updated = true;
      } else {
        await vault.create(finalPath, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
      }
    } else {
      if (file) {
        const old = await vault.read(file);
        const addition = vnsExtStripFrontmatter(markdown);
        const next = `${String(old || "").trimEnd()}\n\n${addition}\n`;
        await vault.modify(file, next);
        updated = true;
      } else {
        await vault.create(finalPath, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
      }
    }
    if (body && body.open !== false) {
      try { await this._openNote({ path: finalPath }); } catch (e) { /* saved even if opening fails */ }
    }
    console.debug(`[vns] 浏览器扩展剪藏已保存：${finalPath}`);
    return {
      ok: true,
      path: finalPath,
      folder,
      filename: finalPath.split("/").pop(),
      created: !updated,
      updated,
      mode,
    };
  }

  // ---- 剪藏时间戳补全（范围化 + 预览） ---------------------------------
  /** 扫描候选剪藏并返回预览；只读，不改任何笔记。scope: "current"（仅当前笔记）| "folder"（Clippings 前 15 篇）。 */
  async _previewEnrichClippings(body) {
    const vault = this.plugin.app && this.plugin.app.vault;
    if (!vault) { const e = new Error("找不到 Obsidian 库"); e.code = "NO_VAULT"; throw e; }
    const scope = body && body.scope === "current" ? "current" : "folder";
    const folder = this.plugin.settings.contentRoot || this.plugin.settings.inboxFolder || "Clippings";
    const norm = typeof normalizePath === "function" ? normalizePath : (p) => String(p || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const candidates = [];
    let skipped = 0;
    if (scope === "current") {
      const rawPath = String((body && body.path) || "").trim();
      const p = norm(rawPath);
      const f = p ? vault.getAbstractFileByPath(p) : null;
      if (!p || !f || f.extension !== "md") {
        return { ok: false, code: "BAD_PATH", reason: "当前笔记不存在或尚未保存", scope, path: p, items: [], count: 0, skipped: 0 };
      }
      candidates.push(f);
    } else {
      const root = norm(folder);
      for (const f of vault.getMarkdownFiles()) {
        if (!String(f.path || "").startsWith(root + "/")) continue;
        candidates.push(f);
        if (candidates.length > 300) break;
      }
    }
    const items = [];
    const limit = VNS_EXT_ENRICH_LIMIT;
    for (const f of candidates) {
      const text = await vault.cachedRead(f);
      if (!/^source:/m.test(text) || /^## 时间戳/m.test(text)) { skipped += 1; continue; }
      const m = text.match(/^source:\s*"?([^"\n]+)"?/m);
      const link = m ? detectLink(m[1]) : null;
      if (!link || !["bilibili", "youtube", "tiktok", "douyin"].includes(link.kind)) { skipped += 1; continue; }
      const why = link.kind === "bilibili" || link.kind === "youtube" || link.kind === "douyin" || link.kind === "tiktok" ? "缺少「## 时间戳」小节" : "来源不受支持";
      items.push({ path: f.path, title: f.basename || "", kind: link.kind, reason: why });
      if (items.length >= limit) break;
    }
    return { ok: true, scope, path: scope === "current" ? norm(body.path) : "", items, count: items.length, skipped };
  }

  // ---- 批注（追加到已保存笔记的块，幂等） --------------------------------
  _annotationVaultFile(rawPath) {
    const vault = this.plugin.app && this.plugin.app.vault;
    if (!vault) { const e = new Error("找不到 Obsidian 库"); e.code = "NO_VAULT"; throw e; }
    const p = typeof normalizePath === "function" ? normalizePath(String(rawPath || "").trim()) : String(rawPath || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const f = p ? vault.getAbstractFileByPath(p) : null;
    if (!p || !f || f.extension !== "md") { const e = new Error("只能给已保存的 Markdown 笔记写批注"); e.code = "BAD_PATH"; e.status = 400; throw e; }
    return { f, p, vault };
  }

  async _appendAnnotation(body) {
    const { f, p, vault } = this._annotationVaultFile(body && body.path);
    const anchorRaw = String((body && body.anchor) || "").trim();
    const excerpt = vnsExtCleanAnnotationText((body && body.excerpt) || "", 300).replace(/\n/g, " ");
    const anchor = (anchorRaw || vnsExtAnchorHash(excerpt || String((body && body.text) || "") + "\u0000" + String((body && body.url) || ""))).slice(0, 80);
    const text = vnsExtCleanAnnotationText((body && body.text) || "");
    if (!text) { const e = new Error("批注内容不能为空"); e.code = "EMPTY_ANNOTATION"; e.status = 400; throw e; }
    const url = String((body && body.url) || "").trim().slice(0, 2000);
    const title = String((body && body.title) || "").trim().slice(0, 200);
    const old = await vault.read(f);
    const blocks = vnsExtAnnotationBlocks(old);
    if (blocks.length >= VNS_EXT_ANNOTATION_MAX_PER_NOTE) { const e = new Error("这篇笔记的批注数量已达上限"); e.code = "ANNOTATION_LIMIT"; e.status = 400; throw e; }
    const ts = new Date().toISOString();
    const block = vnsExtBuildAnnotationBlock({ anchor, path: p, ts, text, url, title, excerpt });
    const out = vnsExtAppendAnnotation(old, block, { anchor, ts, text, url, title, excerpt });
    await vault.modify(f, out.markdown);
    return { ok: true, path: p, anchor, appended: out.appended, ts };
  }

  /** Notify paired extensions that settings changed (e.g. after saving plugin settings). */
  notifySettingsChanged() {
    this.emit("settings-changed", {});
  }

  _listAnnotations(wantPath) {
    const vault = this.plugin.app && this.plugin.app.vault;
    if (!vault) { const e = new Error("找不到 Obsidian 库"); e.code = "NO_VAULT"; throw e; }
    const files = [];
    if (wantPath) {
      const { f, p } = this._annotationVaultFile(wantPath);
      files.push({ f, p });
    } else {
      for (const f of vault.getMarkdownFiles()) files.push({ f, p: f.path });
    }
    const out = [];
    return (async () => {
      for (const { f, p } of files) {
        let text = "";
        try { text = await vault.cachedRead(f); } catch { continue; }
        if (!text.includes("vns:annotation:start")) continue;
        for (const b of vnsExtAnnotationBlocks(text)) out.push({ path: p, anchor: b.anchor, ts: b.ts });
        if (out.length > VNS_EXT_HISTORY_MAX) break;
      }
      return { ok: true, items: out.slice(0, VNS_EXT_HISTORY_MAX) };
    })();
  }

  /** 历史里的路径是否还存在：只查 vault 索引，不读文件内容。 */
  _checkNotesExist(body) {
    const vault = this.plugin.app && this.plugin.app.vault;
    if (!vault) { const e = new Error("找不到 Obsidian 库"); e.code = "NO_VAULT"; throw e; }
    const paths = Array.isArray(body && body.paths) ? body.paths : [];
    const items = paths.slice(0, 200).map((raw) => {
      const p = typeof normalizePath === "function" ? normalizePath(String(raw || "").trim()) : String(raw || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      const f = p ? vault.getAbstractFileByPath(p) : null;
      return { path: p, exists: !!(f && f.extension === "md") };
    });
    return { ok: true, items };
  }

  async _openNote(body) {
    const raw = String((body && body.path) || "").trim();
    const path = normalizePath(raw);
    if (!path || !/\.md$/i.test(path)) {
      const err = new Error("只能打开 Markdown 笔记");
      err.code = "BAD_PATH";
      throw err;
    }
    const vault = this.plugin.app && this.plugin.app.vault;
    const file = vault && vault.getAbstractFileByPath(path);
    if (!file || !(file instanceof TFile)) {
      const err = new Error("找不到这篇笔记");
      err.code = "NOT_FOUND";
      err.status = 404;
      throw err;
    }
    const leaf = this.plugin.app.workspace.getLeaf(false);
    await leaf.openFile(file);
    try { this.plugin.app.workspace.revealLeaf(leaf); } catch (e) { /* ignore */ }
    return { ok: true, path: file.path };
  }
}
