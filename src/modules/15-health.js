/* 平台健康：把「失败原因」归成几类可修复的问题，10 分钟内同一条只提示一次。
 *
 * 目的（P0）：平台失效（Cookie 过期、直链抓不到、转录环境没装）不该让用户对着
 * 一句「生成失败」发呆——要么自动降级继续出笔记，要么明确告诉用户点哪里能修好。
 * 状态存 localStorage，不进 settings.json：这是运行时状态，不该跟着配置同步到别的机器。
 */

const VNS_HEALTH_KEY = "vns-platform-health";
const VNS_HEALTH_TTL = 10 * 60 * 1000;
const VNS_HEALTH_LABEL = { douyin: "抖音", bili: "B站", asr: "本地转录", model: "模型" };

/** 一条问题时怎么修：文案 + 修复入口（控制台/选片界面共用） */
const VNS_HEALTH_FIX = {
  "douyin:login": { title: "抖音登录态失效", fix: "点顶部「连接抖音 / 登录」重新扫码", where: "gallery" },
  "douyin:capture": { title: "抓不到可播放的视频", fix: "先点「重试失败项」；仍失败就重新连接抖音", where: "gallery" },
  "bili:login": { title: "B站登录态失效", fix: "设置 → 播放与阅读 → B站账号", where: "settings:play" },
  "asr:missing": { title: "本地转录环境不可用", fix: "设置 → 转录与环境 → 环境体检与安装", where: "settings:asr" },
  "model:api": { title: "模型接口不可用", fix: "设置 → 模型 API → 测试连接", where: "settings:api" },
};

/** 从一句失败原因里判断是哪个平台、哪类问题；认不出返回 null */
function classifyFailure(text) {
  const t = String(text || "");
  if (!t) return null;
  const has = (re) => re.test(t);
  const douyin = has(/抖音|douyin|aweme/i);
  const bili = has(/b站|bilibili|bilivideo/i);
  // 登录/权限
  if (has(/cookie|未登录|登录.{0,4}(失效|过期|无效)|login required|需要登录|not login/i)) {
    if (bili) return { platform: "bili", code: "login", degrade: false };
    if (douyin || has(/aweme|playaddr/i)) return { platform: "douyin", code: "login", degrade: true };
    return { platform: "bili", code: "login", degrade: false };
  }
  // 视频地址抓不到（可以降级成无视频继续出笔记）
  if (has(/直链|可播放|playaddr|mediaurl|抓到.{0,6}视频|视频流|stream/i)) {
    return { platform: "douyin", code: "capture", degrade: true };
  }
  // 转录环境
  if (has(/whisper|faster-whisper|asr|转录|字幕|语音|ffmpeg/i)) {
    return { platform: "asr", code: "missing", degrade: false };
  }
  // 模型接口
  if (has(/模型|openai|magpie|chat\/completions|api key|401|429/i)) {
    return { platform: "model", code: "api", degrade: false };
  }
  // 兜底：仍能看出平台就记一条通用的
  if (douyin) return { platform: "douyin", code: "capture", degrade: true };
  if (bili) return { platform: "bili", code: "login", degrade: false };
  return null;
}

class PlatformHealth {
  constructor(app) {
    this.app = app;
    this.map = {};
    this.read();
  }

  read() {
    try {
      const raw = this.app.loadLocalStorage(VNS_HEALTH_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      this.map = parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) { this.map = {}; }
    return this.map;
  }

  write() {
    try { this.app.saveLocalStorage(VNS_HEALTH_KEY, JSON.stringify(this.map)); } catch (e) { /* ignore */ }
  }

  /** 记一次失败：认得出问题就登记 + 提示（10 分钟内同一条只提示一次） */
  noteFailure(text) {
    const hit = classifyFailure(text);
    if (!hit) return null;
    const fix = VNS_HEALTH_FIX[hit.platform + ":" + hit.code] || null;
    this.record(hit.platform, hit.code, fix ? fix.title : "出现问题", fix ? fix.fix : "");
    return { ...hit, title: fix ? fix.title : "", fix: fix ? fix.fix : "" };
  }

  /** 直接登记（判断已由调用方做完） */
  record(platform, code, msg, fix) {
    this.read();
    const now = Date.now();
    const prev = this.map[platform] || null;
    const dup = !!(prev && prev.code === code && now - Number(prev.at || 0) < VNS_HEALTH_TTL);
    this.map[platform] = { code: String(code || "unknown"), msg: String(msg || ""), fix: String(fix || ""), at: now };
    this.write();
    if (!dup) {
      try { vnsNotice(`⚠ ${VNS_HEALTH_LABEL[platform] || platform}：${msg}${fix ? "　" + fix : ""}`, 9000); } catch (e) { /* ignore */ }
      try { this.app.workspace.trigger("vns:health", { platform, code }); } catch (e) { /* ignore */ }
    }
    return !dup;
  }

  clear(platform) {
    this.read();
    if (this.map[platform]) { delete this.map[platform]; this.write(); }
  }

  /** 24 小时内的问题才算「现在有病」；更早的自动视为已过期 */
  issue(platform) {
    this.read();
    const it = this.map[platform];
    if (!it) return null;
    if (Date.now() - Number(it.at || 0) > 24 * 3600 * 1000) return null;
    return it;
  }

  /** 面板用：一行一个问题 */
  rows() {
    const out = [];
    for (const platform of Object.keys(VNS_HEALTH_LABEL)) {
      const it = this.issue(platform);
      if (!it) continue;
      const meta = VNS_HEALTH_FIX[platform + ":" + it.code] || null;
      out.push({
        platform,
        label: VNS_HEALTH_LABEL[platform] || platform,
        title: (meta && meta.title) || it.msg || "出现问题",
        fix: (meta && meta.fix) || it.fix || "",
        where: (meta && meta.where) || "settings:note",
        at: it.at,
      });
    }
    return out;
  }

  /** 「5 分钟前」这种相对时间，面板上比时间戳好读 */
  static ago(at) {
    const d = Math.max(0, Date.now() - Number(at || 0));
    if (d < 60000) return "刚刚";
    if (d < 3600000) return `${Math.floor(d / 60000)} 分钟前`;
    return `${Math.floor(d / 3600000)} 小时前`;
  }
}
