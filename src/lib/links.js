/* 平台链接识别 / 归一化 / 网盘与外链（纯函数）。
 * 从 src/modules/10-utils.js / 11-utils-small.js 抽到 lib，纳入 tsc --checkJs 类型检查；行为不变。 */

function extractUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) return s;
  const tail = /[\s，。！？、；：""''（）【】…《》<>]+$/u;
  // 英文标点/括号紧跟在链接后面（Markdown 的 `[标题](url)`、`url, 后面`）不能算进 URL
  const trimAscii = (u) => String(u || "").replace(/[)\],.;!?'"`]+$/g, "").replace(tail, "");
  if (/^(https?:\/\/|obsidian:\/\/|file:\/\/)/i.test(s)) {
    const lead = s.match(/^(https?:\/\/|obsidian:\/\/|file:\/\/)[^\s，。！？、；：""''（）【】…《》<>]+/i);
    return lead ? trimAscii(lead[0]) : trimAscii(s);
  }
  const full = s.match(/https?:\/\/[^\s，。！？、；：""''（）【】…《》<>]+/i);
  if (full) return trimAscii(full[0]);
  const bare = s.match(/(?:v\.douyin\.com|v\.iesdouyin\.com|www\.douyin\.com|douyin\.com|b23\.tv|bili2233\.cn|bili22\.cn|bilibili\.com|youtu\.be|youtube\.com|tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|pan\.baidu\.com|aliyundrive\.com|alipan\.com|pan\.quark\.cn|123pan\.com|pan\.xunlei\.com|cloud\.189\.cn)\/[^\s，。！？、；：""''（）【】…《》<>]+/i);
  if (bare) return `https://${trimAscii(bare[0])}`;
  return trimAscii(s);
}

function platformOf(link) {
  const kind = (link && link.kind) || "";
  if (kind === "bilibili") return "bilibili";
  if (kind === "douyin") return "douyin";
  if (kind === "youtube") return "youtube";
  if (kind === "tiktok") return "tiktok";
  if (kind === "weixin") return "weixin";
  if (kind === "file") return "local";
  const u = String((link && link.url) || "");
  if (/bilibili\.com/i.test(u)) return "bilibili";
  if (/douyin\.com|iesdouyin/i.test(u)) return "douyin";
  if (/youtu\.?be/i.test(u)) return "youtube";
  if (/tiktok\.com/i.test(u)) return "tiktok";
  if (/mp\.weixin\.qq\.com/i.test(u)) return "weixin";
  return "";
}

function detectLink(raw) {
  const path = String(raw || "").trim();
  if (/^(?:\/(?!\/)|file:\/\/|\\\\|[A-Za-z]:[\\/])/i.test(path)) return { kind: "file", id: "", url: path };
  const url = extractUrl(raw);
  // 按 hostname 判定平台：不能用子串，否则 youtube.com/redirect?q=…tiktok… 会被认成 TikTok
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch (e) {
    const hm = /^([A-Za-z0-9.-]+\.[A-Za-z]{2,})(?:\/|$)/.exec(url);
    host = hm ? hm[1].toLowerCase() : "";
  }
  const on = (d) => host === d || host.endsWith("." + d);
  let m;
  if (on("bilibili.com")) {
    if ((m = url.match(/\/video\/(BV[0-9A-Za-z]{6,})/i))) {
      const id = /^BV/.test(m[1]) ? m[1] : `BV${m[1].slice(2)}`;
      const p = url.match(/[?&]p=(\d+)/);
      return { kind: "bilibili", id, page: p ? +p[1] : 1, url };
    }
    if ((m = url.match(/\/video\/av(\d+)/i))) {
      const p = url.match(/[?&]p=(\d+)/);
      return { kind: "bilibili", id: `av${m[1]}`, page: p ? +p[1] : 1, url };
    }
    // 合集/列表页带 bvid / aid 参数：定位到其中那个视频
    if ((m = url.match(/[?&]bvid=(BV[0-9A-Za-z]{6,})/i))) {
      const id = /^BV/.test(m[1]) ? m[1] : `BV${m[1].slice(2)}`;
      return { kind: "bilibili", id, page: 1, url: `https://www.bilibili.com/video/${id}` };
    }
    if ((m = url.match(/[?&]aid=(\d+)/))) {
      return { kind: "bilibili", id: `av${m[1]}`, page: 1, url: `https://www.bilibili.com/video/av${m[1]}` };
    }
  }
  if (on("youtube.com") || on("youtu.be") || on("youtube-nocookie.com")) {
    if ((m = url.match(/(?:[?&]v=|\/(?:shorts|live|embed|v)\/|\/youtu\.be\/)([0-9A-Za-z_-]{11})/))) {
      return { kind: "youtube", id: m[1], url };
    }
  }
  if (on("tiktok.com")) {
    // 常见形态：/@user/video/<id>、/video/<id>、/photo/<id>、/embed/v2/<id>、/embed/<id>、m.tiktok.com/v/<id>.html
    if ((m = url.match(/\/(?:@[^/\s]+\/)?(?:video|photo)\/(\d{6,})/i))
      || (m = url.match(/\/(?:embed(?:\/v2)?|v)\/(\d{6,})(?:\.html)?/i))) {
      return { kind: "tiktok", id: m[1], url };
    }
  }
  if (on("douyin.com") || on("iesdouyin.com")) {
    const dyId = douyinIdOf(url);
    if (dyId) return { kind: "douyin", id: dyId, url: `https://www.douyin.com/video/${dyId}`, pageUrl: url };
  }
  if (on("v.douyin.com") || on("v.iesdouyin.com") || on("b23.tv") || on("bili2233.cn") || on("bili22.cn")
    || on("vm.tiktok.com") || on("vt.tiktok.com") || (on("tiktok.com") && /\/t\//.test(url))) {
    return { kind: "short", id: "", url };
  }
  if (on("mp.weixin.qq.com")) return { kind: "weixin", id: "", url };
  if (on("pan.baidu.com") || on("aliyundrive.com") || on("alipan.com") || on("pan.quark.cn")
    || on("123pan.com") || on("pan.xunlei.com") || on("cloud.189.cn")) {
    // 传 raw 不是 url：提取码常常只写在分享文案里（「提取码：abcd」），不在链接上
    const share = netdiskShare(raw);
    return { kind: "netdisk", id: "", url: share.url, pwd: share.pwd, name: share.name };
  }
  if (/^[A-Za-z]:[\\/]/.test(url)) return { kind: "file", id: "", url };
  if (/\.(mp4|webm|mkv|mov|m4v|mp3|m4a|flac|wav|ogg|m3u8|avi|ts|flv)(\?|#|$)/i.test(url)) return { kind: "direct", id: "", url };
  if (/^https?:\/\//i.test(url)) return { kind: "web", id: "", url };
  return { kind: "file", id: "", url };
}

function netdiskSite(url) {
  const u = String(url || "");
  if (/pan\.baidu\.com/i.test(u)) return "百度网盘";
  if (/aliyundrive\.com|alipan\.com/i.test(u)) return "阿里云盘";
  if (/pan\.quark\.cn/i.test(u)) return "夸克网盘";
  if (/123pan\.com/i.test(u)) return "123 云盘";
  if (/pan\.xunlei\.com/i.test(u)) return "迅雷云盘";
  if (/cloud\.189\.cn/i.test(u)) return "天翼云盘";
  return "网盘";
}

function netdiskShare(raw) {
  const text = String(raw || "");
  const url = extractUrl(text) || text;
  // 网盘的「在线播放」地址把文件路径放在 hash 里（#/video?path=…），不能像分享链接那样把 hash 切掉，
  // 否则路径丢了，页面根本不知道要播哪个文件
  const isPlay = /\/play\/video/i.test(url);
  const m = /[?&#]pwd=([0-9a-zA-Z]{4,8})/i.exec(url)
    || /(?:提取码|密码|pwd)\s*[:：=]?\s*([0-9a-zA-Z]{4,8})/i.exec(text);
  const pwd = m ? m[1] : "";
  // 分享文案里的「通过网盘分享的文件：xxx.mp4」直接给出文件名，省一次页面等待
  const named = /文件\s*[:：]\s*([^\n\r]+?\.(?:mp4|mkv|mov|m4v|avi|ts|flv|webm))/i.exec(text);
  const name = named ? named[1].trim() : "";
  const clean = isPlay ? url : url.split("#")[0];
  if (!pwd || /[?&]pwd=/i.test(clean)) return { url: clean, pwd, name };
  return { url: `${clean}${clean.includes("?") ? "&" : "?"}pwd=${pwd}`, pwd, name };
}

/**
 * 从文本/链接里认出 YouTube 播放列表 ID：
 *  - https://www.youtube.com/playlist?list=PL…（含 &list= / 裸 list=PL… / 裸 ID）
 *  - https://www.youtube.com/watch?v=…&list=PL…（取其中的 list）
 *  - https://www.youtube.com/feed/liked → 赞过的视频（LL）
 */
function youtubePlaylistFromText(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  if (/youtube\.com\/feed\/liked/i.test(s)) return "LL";
  const m = s.match(/(?:^|[?&])list=([A-Za-z0-9_-]{2,})/);
  if (m) return m[1];
  const u = extractUrl(s);
  if (/youtu\.?be|youtube\.com/i.test(u)) {
    const m2 = u.match(/[?&]list=([A-Za-z0-9_-]{2,})/);
    if (m2) return m2[1];
  }
  if (/^(?:PL|UU|OL|LL|WL|RD|FL|UL)[A-Za-z0-9_-]{2,}$/.test(s)) return s;
  return "";
}

function embedFor(link, startAt) {
  const t = Math.max(0, Math.floor(startAt || 0));
  const auto = t > 0 ? 1 : 0;
  if (link.kind === "bilibili") {
    const q = /^av\d+$/i.test(String(link.id || "")) ? `aid=${String(link.id).slice(2)}` : `bvid=${link.id}`;
    return `https://player.bilibili.com/player.html?${q}&page=${link.page || 1}`
      + `&high_quality=1&danmaku=0&autoplay=${auto}${t ? `&t=${t}` : ""}`;
  }
  if (link.kind === "youtube") {
    return `https://www.youtube.com/embed/${link.id}?enablejsapi=1&rel=0`
      + `${t ? `&start=${t}&autoplay=1` : ""}`;
  }
  if (link.kind === "tiktok" && link.id) {
    return `https://www.tiktok.com/embed/v2/${link.id}`;
  }
  if (link.kind === "douyin") {
    return `https://open.douyin.com/player/video?vid=${link.id}&autoplay=${auto}`;
  }
  return null;
}

function tsLink(link, sec, mode) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (mode === "browser") return seekUrl(link, s);
  const u = encodeURIComponent(link.url || "");
  const p = link.kind === "bilibili" && link.page > 1 ? `&p=${link.page}` : "";
  return `obsidian://vns?u=${u}&t=${s}${p}`;
}

function seekUrl(link, sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (link.kind === "bilibili") {
    const base = (link.url || "").split("?")[0];
    return `${base}?t=${s}${link.page > 1 ? `&p=${link.page}` : ""}`;
  }
  if (link.kind === "youtube") return `https://youtu.be/${link.id}?t=${s}`;
  return link.url;
}

function mimeForPath(p) {
  const ext = String(p || "").split(".").pop().toLowerCase();
  const map = {
    mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
    mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg",
  };
  return map[ext] || "application/octet-stream";
}

function douyinTitleFromDesc(desc) {
  const rows = String(desc || "").split(/[\n\r]+/).map((x) => x.trim());
  for (const r of rows) {
    if (r.length < 6 || /^https?:/i.test(r)) continue;
    // 去掉话题/艾特标签与夹带的链接，避免把 URL 当标题
    const t = r.replace(/[#@]\S*/g, "").replace(/https?:\/\/\S+/g, "").trim();
    if (t.length >= 6 && !/^https?:\/\//i.test(t)) return t.slice(0, 60);
  }
  return "";
}

function douyinIdOf(rawUrl) {
  const u = String(rawUrl || "");
  if (!/(?:^|[./])(?:douyin|iesdouyin)\.com\//i.test(u)) return "";
  let m = u.match(/\/(?:share\/)?(?:video|note|slides)\/(\d{10,})/);
  if (m) return m[1];
  m = u.match(/[?&]modal_id=(\d{10,})/);
  if (m) return m[1];
  m = u.match(/[?&]vid=(\d{10,})/);
  if (m) return m[1];
  return "";
}

function rewriteHlsPlaylist(text, baseUrl, wrap) {
  const abs = (raw) => {
    try { return wrap(new URL(raw, baseUrl).href); } catch (e) { return raw; }
  };
  return String(text || "").split(/\r?\n/).map((line) => {
    const s = line.trim();
    if (!s) return line;
    if (s.startsWith("#")) return s.replace(/URI="([^"]+)"/g, (m0, uri) => `URI="${abs(uri)}"`);
    return abs(s);
  }).join("\n");
}

/** 打开外链前先过一遍协议：第三方页面里的 file: / 自定义协议不能交给系统执行 */
function safeExternalUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    return /^(https?|mailto):$/i.test(u.protocol) ? u.href : "";
  } catch (e) { return ""; }
}

function isRealPlayUrl(u) {
  return typeof u === "string" && /^https?:/i.test(u) && u.indexOf("douyin-pc-web/") < 0 && u.indexOf("/uuu_") < 0;
}

module.exports = {
  extractUrl, platformOf, detectLink, netdiskSite, netdiskShare, youtubePlaylistFromText, embedFor, tsLink, seekUrl, mimeForPath, douyinTitleFromDesc, douyinIdOf, rewriteHlsPlaylist, safeExternalUrl, isRealPlayUrl,
};
