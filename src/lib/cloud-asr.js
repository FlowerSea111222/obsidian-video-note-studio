// 云端语音识别纯函数库（issue #14）：协议请求体/响应解析/错误分类/静音切块与时间推算。
// 不依赖 Obsidian / 网络 / 文件系统，可离线单测；真正的网络请求在 src/asr.js 里发。

/** 云端 ASR 引擎 */
const CLOUD_ASR_ENGINES = ["local", "cloud"];
/** 云端厂商（openai = OpenAI 兼容自定义地址，仅预留入口，暂未实现） */
const CLOUD_ASR_PROVIDERS = ["siliconflow", "doubao", "openai"];

const CLOUD_ASR_DEFAULTS = {
  engine: "local",          // local = 本地 Whisper（默认）；cloud = 云端识别
  provider: "siliconflow",  // siliconflow = 硅基流动；doubao = 豆包语音（录音文件识别极速版）
  siliconflowBaseUrl: "https://api.siliconflow.cn/v1",
  siliconflowModel: "Qwen/Qwen3-ASR-1.7B",
  siliconflowKey: "",
  doubaoBaseUrl: "https://openspeech.bytedance.com/api/v3",
  doubaoModel: "bigmodel",
  doubaoKey: "",
  openaiBaseUrl: "",
};
/** 云端 Key 字段：独立加密存储（SECRET_FIELDS），绝不覆盖 LLM Key */
const CLOUD_ASR_SECRET_FIELDS = ["cloudSiliconflowKey", "cloudDoubaoKey"];

/** 硅基流动常用模型（推荐 Qwen3-ASR；其余按 OpenAI 兼容接口） */
const CLOUD_ASR_SILICONFLOW_MODELS = [
  "Qwen/Qwen3-ASR-1.7B",
  "FunAudioLLM/SenseVoiceSmall",
  "TeleAI/TeleSpeechASR",
];
/** 豆包录音文件识别极速版：固定模型名与资源 ID */
const CLOUD_DOUBAO_FLASH_MODEL = "bigmodel";
const CLOUD_DOUBAO_RESOURCE_ID = "volc.bigasr.auc_turbo";
/** 豆包状态码：成功 / 静音无语音 */
const CLOUD_DOUBAO_OK = "20000000";
const CLOUD_DOUBAO_SILENT = "20000003";

/** 上传限制：单次请求体不超过这个字节数（超过自动缩小分块）；单块时长上下限 */
const CLOUD_ASR_MAX_BODY_BYTES = 12 * 1024 * 1024;
const CLOUD_ASR_DOUBAO_MAX_SEC = 540;
const CLOUD_ASR_DOUBAO_CHUNK_SEC = 300;
/** 硅基流动：约 20 秒一块、并发 3、单块最多 40 秒（只在服务端不给时间时启用） */
const CLOUD_ASR_SILICONFLOW_CHUNK_SEC = 20;
const CLOUD_ASR_SILICONFLOW_MAX_SEC = 40;
const CLOUD_ASR_CONCURRENCY = 3;
/** 重试次数上限（不含首次） */
const CLOUD_ASR_RETRIES = 2;

/**
 * 云端错误：kind 为错误类别（auth / quota / rate / unsupported / network / server / format / bad_response），
 * raw 为服务端原始状态或消息（要原样展示给用户），hint 为处理建议。
 * @param {string} kind @param {string} message @param {{raw?: string, hint?: string, status?: number}} [extra]
 */
function cloudAsrError(kind, message, extra) {
  /** @type {Error & {kind?: string, raw?: string, hint?: string, status?: number}} */
  const e = new Error(message);
  e.kind = kind;
  e.raw = String((extra && extra.raw) || "");
  e.hint = String((extra && extra.hint) || "");
  e.status = (extra && extra.status) || 0;
  return e;
}

/** 把任意错误转成一行可展示文字（保留服务端原文） */
function cloudAsrErrorText(e) {
  if (!e) return "";
  return String(e.message || e);
}

/** 去掉末尾斜杠的地址 */
function cloudAsrTrimBase(baseUrl) {
  return String(baseUrl || "").trim().replace(/\/+$/, "");
}

/**
 * 读取当前的云端引擎配置（已做默认值兜底）。
 * @param {object} settings
 * @returns {{engine:"local"|"cloud", provider:"siliconflow"|"doubao"|"openai", baseUrl:string, model:string, key:string}}
 */
function cloudAsrConfig(settings) {
  const s = settings || {};
  const engine = s.cloudAsrEngine === "cloud" ? "cloud" : "local";
  const provider = CLOUD_ASR_PROVIDERS.includes(s.cloudAsrProvider) ? s.cloudAsrProvider : "siliconflow";
  if (provider === "doubao") {
    return { engine, provider, baseUrl: cloudAsrTrimBase(s.cloudDoubaoBaseUrl) || CLOUD_ASR_DEFAULTS.doubaoBaseUrl, model: String(s.cloudDoubaoModel || "").trim() || CLOUD_DOUBAO_FLASH_MODEL, key: String(s.cloudDoubaoKey || "").trim() };
  }
  if (provider === "openai") {
    return { engine, provider, baseUrl: cloudAsrTrimBase(s.cloudOpenaiBaseUrl), model: "whisper-1", key: "" };
  }
  return { engine, provider: "siliconflow", baseUrl: cloudAsrTrimBase(s.cloudSiliconflowBaseUrl) || CLOUD_ASR_DEFAULTS.siliconflowBaseUrl, model: String(s.cloudSiliconflowModel || "").trim() || CLOUD_ASR_DEFAULTS.siliconflowModel, key: String(s.cloudSiliconflowKey || "").trim() };
}

/** 厂商显示名 */
function cloudAsrProviderLabel(provider) {
  if (provider === "doubao") return "豆包语音（火山引擎）";
  if (provider === "openai") return "OpenAI 兼容（自定义地址）";
  return "硅基流动";
}

/** 是否该走云端：选了云且对应厂商的 Key 已填。返回 { go, config, reason } */
function cloudAsrShouldUse(settings) {
  const config = cloudAsrConfig(settings);
  if (config.engine !== "cloud") return { go: false, config, reason: "local" };
  if (!config.key) return { go: false, config, reason: "no-key" };
  return { go: true, config, reason: "" };
}

/**
 * 选云端但暂时不能让云端跑（未填 Key、或选了预留但未实现的 OpenAI 兼容）：返回要显示给用户的原文提示；可用则返回空串。
 * 不发起任何请求；调用方据此给指引，并明确不悄悄改跑本地。
 */
function cloudAsrUnavailableMessage(settings) {
  const config = cloudAsrConfig(settings);
  if (config.engine !== "cloud") return "";
  if (config.provider === "openai") return "OpenAI 兼容（自定义地址）只预留了入口，暂未实现，不会向该地址发出请求。请改用本地 Whisper、硅基流动或豆包语音。";
  if (config.provider !== "siliconflow" && config.provider !== "doubao") return "云端识别厂商设置无效，请重新选择（本地 Whisper、硅基流动或豆包语音）。";
  if (!config.key) return `还没填${cloudAsrProviderLabel(config.provider)} API Key（音频不会上传，也不会改用本地 Whisper）：${cloudAsrGuide(config.provider)}`;
  return "";
}

/** 云端是否已就绪（选云且 Key 已填）：给调用点做门控用 */
function cloudAsrReady(settings) {
  return cloudAsrShouldUse(settings).go;
}

/** 未填 Key / 未开通的指引文字（不发起请求） */
function cloudAsrGuide(provider) {
  if (provider === "doubao") {
    return "豆包语音需要「录音文件识别极速版」的 API Key：先到 https://console.volcengine.com/speech/new/experience/asr 开通「录音文件识别极速版」，再把控制台里的 API Key（UUID 形式，不是账号的 AK/SK）填到 设置 → 转录与环境 → 云端语音识别 → 豆包语音 API Key 里；同时确认控制台里已给这个应用开通该服务（未开通会返回鉴权/权限类错误）";
  }
  if (provider === "openai") {
    return "OpenAI 兼容（自定义地址）只预留了入口，暂未实现，先去用本地 Whisper、硅基流动或豆包语音；如需其他服务，选择硅基流动并填写兼容的 Base URL 与模型名";
  }
  return "硅基流动需要 API Key：到 https://cloud.siliconflow.cn/account/ak 创建后填在设置 → 转录与环境 → 云端识别的硅基流动 Key 里";
}

/** 从服务端响应体里尽量抽出可读的错误消息 */
function cloudAsrMessageOf(body) {
  if (body == null) return "";
  if (typeof body === "string") {
    const t = body.trim();
    try { return cloudAsrMessageOf(JSON.parse(t)); } catch (e) { return t.slice(0, 300); }
  }
  if (typeof body !== "object") return String(body).slice(0, 300);
  const err = body.error;
  if (err && typeof err === "object") {
    const m = err.message || err.msg || err.code || "";
    if (m) return String(m).slice(0, 300);
  }
  if (typeof err === "string" && err) return err.slice(0, 300);
  return String(body.message || body.msg || body.detail || body.reason || body.code || "").slice(0, 300);
}

const CLOUD_ASR_AUTH_RE = /(invalid|incorrect|unauthori[sz]ed|forbidden|authentication|api key|apikey|token|permission|not open|not grant|unactivat|未开通|未授权|鉴权|无权限|没有权限)/i;
const CLOUD_ASR_QUOTA_RE = /(insufficient|balance|quota|billing|credit|payment|arrear|欠费|余额|额度|配额|计费|充值)/i;
const CLOUD_ASR_RATE_RE = /(rate.?limit|too many requests|too frequent|throttl|限流|频率|太快|繁忙)/i;
const CLOUD_ASR_FORMAT_RE = /(format|unsupported|not supported|not support|codec|mime|file type|invalid audio|不支持|格式)/i;

/**
 * 按 HTTP 状态码 + 原始消息做错误分类（HTTP 层通用）。
 * @param {number} status @param {string} raw
 */
function cloudAsrClassifyHttp(status, raw) {
  const detail = String(raw || "").trim();
  const code = Number(status) || 0;
  if (code === 401 || code === 403) return "auth";
  if (code === 402) return "quota";
  if (code === 429) return "rate";
  if (code === 415) return "unsupported";
  if (code === 400 || code === 422) {
    // 400 里可能是 Key 不对，也可能是格式不支持：以服务端原话为准
    if (CLOUD_ASR_AUTH_RE.test(detail)) return "auth";
    if (CLOUD_ASR_QUOTA_RE.test(detail)) return "quota";
    if (CLOUD_ASR_RATE_RE.test(detail)) return "rate";
    if (CLOUD_ASR_FORMAT_RE.test(detail)) return "unsupported";
    return "bad_request";
  }
  if (CLOUD_ASR_QUOTA_RE.test(detail) && /quota|balance|insufficient|额度|余额|欠费|计费|充值/i.test(detail)) return "quota";
  if (CLOUD_ASR_AUTH_RE.test(detail) && /not open|not grant|unactivat|未开通|权限|鉴权/i.test(detail)) return "auth";
  if (code === 413) return "unsupported";
  if (code >= 500) return "server";
  return "bad_request";
}

/** 错误类别 → 中文前缀 + 处理建议 */
function cloudAsrErrorLabel(kind) {
  switch (kind) {
    case "auth": return { prefix: "鉴权失败或服务未开通", hint: "检查 API Key 是否填对、对应服务是否已开通" };
    case "quota": return { prefix: "余额不足或额度已用完", hint: "到厂商控制台充值或查看剩余额度" };
    case "rate": return { prefix: "请求太频繁被限流", hint: "稍等片刻再试，或减少同时生成的数量" };
    case "unsupported": return { prefix: "音频格式不支持", hint: "该服务不接受当前的音频格式，换一个模型或改用本地 Whisper" };
    case "network": return { prefix: "网络连接失败", hint: "检查网络或代理设置后重试" };
    case "server": return { prefix: "云端服务暂时不可用", hint: "稍后重试" };
    case "format": return { prefix: "云端返回的内容无法解析", hint: "确认接口地址与模型名正确" };
    default: return { prefix: "云端识别失败", hint: "" };
  }
}

/**
 * 把 HTTP 错误转成带类别的云端错误。
 * @param {number} status @param {string} rawMessage @param {string} provider
 */
function cloudAsrHttpError(status, rawMessage, provider) {
  const label = cloudAsrProviderLabel(provider);
  const kind = cloudAsrClassifyHttp(status, rawMessage);
  const info = cloudAsrErrorLabel(kind);
  const raw = String(rawMessage || "").trim();
  const msg = `${label} ${info.prefix}（HTTP ${status}）${raw ? "：" + raw : ""}。${info.hint}`;
  return cloudAsrError(kind, msg, { raw, hint: info.hint, status });
}

/** 网络层错误（超时 / 连不上） */
function cloudAsrNetworkError(e, provider) {
  const label = cloudAsrProviderLabel(provider);
  const raw = String((e && (e.message || e)) || "").slice(0, 300);
  const info = cloudAsrErrorLabel("network");
  if (/abort|timeout|超时/i.test(raw)) return cloudAsrError("network", `${label} 请求超时，音频没有在限定时间内传完或识别完。${info.hint}`, { raw: raw, status: 0 });
  return cloudAsrError("network", `${label} 网络连接失败。${raw}`, { raw: raw, status: 0 });
}

/* ------------------------- 请求构造 ------------------------- */

/** 硅基流动：multipart/form-data 请求体（POST {base}/audio/transcriptions） */
function cloudAsrSiliconflowBody(model, audio, opts) {
  const o = opts || {};
  const filename = o.filename || "audio.mp3";
  const mime = o.mime || "audio/mpeg";
  const boundary = "----vnscloud" + Math.random().toString(16).slice(2) + Date.now().toString(16);
  const parts = [];
  const field = (name, value) => parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, "utf8"));
  field("model", String(model || ""));
  field("response_format", "verbose_json");
  field("timestamp_granularities[]", "segment");
  if (o.language) field("language", String(o.language));
  if (o.prompt) field("prompt", String(o.prompt));
  parts.push(Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename.replace(/"/g, "")}"\r\nContent-Type: ${mime}\r\n\r\n`, "utf8"),
    audio, Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"),
  ]));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

/** 豆包极速版：JSON 体（音频 base64；毫秒时间由 show_utterances 控制） */
function cloudAsrDoubaoBody(audioBase64, opts) {
  const o = opts || {};
  const context = String(o.prompt || "").trim();
  const req = { model_name: String(o.model || CLOUD_DOUBAO_FLASH_MODEL), show_utterances: true };
  if (context) req.corpus = { context };
  return JSON.stringify({ user: { uid: "video-note-studio" }, audio: { data: String(audioBase64 || "") }, request: req });
}

/** 豆包极速版请求地址（baseUrl 默认 https://openspeech.bytedance.com/api/v3） */
function cloudAsrDoubaoUrl(baseUrl) {
  return cloudAsrTrimBase(baseUrl) + "/auc/bigmodel/recognize/flash";
}

/** 豆包极速版请求头（注意：只有 X-Api-Key，不能带 Authorization） */
function cloudAsrDoubaoHeaders(apiKey, requestId, seq) {
  return {
    "X-Api-Key": String(apiKey || ""),
    "X-Api-Resource-Id": CLOUD_DOUBAO_RESOURCE_ID,
    "X-Api-Request-Id": String(requestId || ""),
    "X-Api-Sequence": String(seq == null ? "-1" : seq),
    "Content-Type": "application/json",
  };
}

/** 从 requestUrl 的响应对象/文本里解出体 */
function cloudAsrParseJson(text) {
  if (text && typeof text === "object") return text;
  const t = String(text == null ? "" : text).trim();
  if (!t) return null;
  try { return JSON.parse(t); } catch (e) { return null; }
}

/** 取响应头（不区分大小写） */
function cloudAsrHeader(headers, name) {
  if (!headers || typeof headers !== "object") return "";
  const want = String(name).toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === want) {
      const v = headers[k];
      return Array.isArray(v) ? String(v[0] || "") : String(v == null ? "" : v);
    }
  }
  return "";
}

/** 文本清理：去掉模型特殊标记与多余空白 */
function cloudAsrTidyText(text) {
  return String(text == null ? "" : text).replace(/<\|[^|>]*\|>/g, "").replace(/\s+/g, " ").trim();
}

/** 把一段带 {start,end,text} 的列表规整成 [start, end, text] 字幕行（丢弃坏时间/空文本） */
function cloudAsrNormalizeSegments(list) {
  /** @type {Array<[number, number, string]>} */
  const out = [];
  for (const it of Array.isArray(list) ? list : []) {
    if (!it) continue;
    // 两种入参都接受：外部响应 {start,end,text}，以及内部段数组 [start, end, text]
    let a; let b; let text;
    if (Array.isArray(it)) {
      a = Number(it[0]); b = Number(it[1]); text = cloudAsrTidyText(it[2]);
    } else {
      a = Number(it.start); b = Number(it.end); text = cloudAsrTidyText(it.text);
    }
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || !text) continue;
    out.push([Math.max(0, a), b, text]);
  }
  out.sort((x, y) => x[0] - y[0]);
  return out;
}

/** 硅基流动响应解析：有 segments 用服务端时间；否则只有整段文字（needsTiming=true） */
function cloudAsrParseSiliconflow(body) {
  const data = cloudAsrParseJson(body);
  if (!data || typeof data !== "object") {
    return { ok: false, error: cloudAsrError("format", "硅基流动返回的内容不是合法 JSON，无法解析。") };
  }
  const text = cloudAsrTidyText(data.text);
  const segs = cloudAsrNormalizeSegments(data.segments || data.utterances || []);
  if (!text && !segs.length) return { ok: true, text: "", segments: [], needsTiming: false };
  if (segs.length) return { ok: true, text: text || segs.map((s) => s[2]).join(" "), segments: segs, needsTiming: false };
  return { ok: true, text, segments: [], needsTiming: true };
}

/**
 * 豆包极速版响应解析。
 * @param {string|object} body @param {string} statusCode X-Api-Status-Code @param {string} apiMessage X-Api-Message
 */
function cloudAsrParseDoubao(body, statusCode, apiMessage) {
  const code = String(statusCode == null ? "" : statusCode).trim();
  const raw = String(apiMessage == null ? "" : apiMessage).trim();
  if (code === CLOUD_DOUBAO_SILENT) return { ok: true, silent: true, text: "", segments: [] };
  if (code && code !== CLOUD_DOUBAO_OK) {
    const kind = cloudAsrClassifyDoubaoCode(code, raw);
    const info = cloudAsrErrorLabel(kind);
    const msg = `豆包语音 ${info.prefix}（状态码 ${code}${raw ? "，原始消息：" + raw : ""}）。${info.hint || ""}`.trim();
    return { ok: false, error: cloudAsrError(kind, msg, { raw: raw || code, status: 0 }) };
  }
  const data = cloudAsrParseJson(body);
  if (!data || typeof data !== "object") {
    return { ok: false, error: cloudAsrError("format", `豆包语音返回的内容不是合法 JSON，无法解析${raw ? "（" + raw + "）" : ""}。`) };
  }
  const result = data.result || {};
  const utterances = Array.isArray(result.utterances) ? result.utterances : [];
  /** @type {Array<[number, number, string]>} */
  const segs = [];
  for (const u of utterances) {
    if (!u) continue;
    const a = Number(u.start_time) / 1000; const b = Number(u.end_time) / 1000;
    const text = cloudAsrTidyText(u.text);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || !text) continue;
    segs.push([Math.max(0, a), b, text]);
  }
  segs.sort((x, y) => x[0] - y[0]);
  return { ok: true, silent: false, text: segs.map((s) => s[2]).join("") || cloudAsrTidyText(result.text), segments: segs };
}

/** 豆包业务状态码分类（20000000 成功、20000003 静音由调用方处理） */
function cloudAsrClassifyDoubaoCode(code, rawMessage) {
  const detail = String(rawMessage || "");
  if (CLOUD_ASR_AUTH_RE.test(detail) || /^(450000|450)[0-9]+/.test(code) && /auth|permission|resource|open|unlock|grant|未开通|权限|鉴权/i.test(detail)) return "auth";
  if (/quota|balance|insufficient|欠费|余额|额度|配额/.test(detail)) return "quota";
  if (/rate|freq|limit|throttl|too fast|限流|频率|繁忙/i.test(detail)) return "rate";
  if (detail && /audio|format|codec|decode|invalid|unsupported|格式|解码/i.test(detail)) return "unsupported";
  if (/auth|key|token|permission|resource|unauthor|open|未开通|权限/i.test(detail)) return "auth";
  return "server";
}

/* ------------------------- 静音切块与时间推算 ------------------------- */

/**
 * 从音频总长 + 静音区间规划分块：尽量在静音处切，单块不超过 maxSec 且不大于 targetSec*2；
 * 找不到静音就硬切。返回 [{start, end}]（秒）。
 * @param {number} totalSec @param {{start:number,end:number}[]} silences @param {number} targetSec @param {number} maxSec
 */
function cloudAsrPlanChunks(totalSec, silences, targetSec, maxSec) {
  const total = Number(totalSec) || 0;
  const target = Math.max(1, Number(targetSec) || 20);
  const hardMax = Math.max(target + 0.001, Number(maxSec) || target * 2);
  if (total <= 0) return [];
  if (total <= hardMax) return [{ start: 0, end: total }];
  const sil = (Array.isArray(silences) ? silences : [])
    .map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Math.max(0, Number(s.end) || 0) }))
    .filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const chunks = [];
  let cursor = 0;
  let guard = 0;
  while (cursor < total - 1e-6 && guard++ < 10000) {
    const hardEnd = Math.min(total, cursor + hardMax);
    if (total - cursor <= hardMax) { chunks.push({ start: cursor, end: total }); break; }
    // 静音中点：在 (cursor+target*0.5, hardEnd] 区间内，取最接近 cursor+target 的
    const lo = cursor + target * 0.5;
    let best = null;
    for (const s of sil) {
      const mid = (s.start + s.end) / 2;
      if (mid <= cursor + 0.3 || mid > hardEnd || mid < lo) continue;
      if (!best || Math.abs(mid - (cursor + target)) < Math.abs(best - (cursor + target))) best = mid;
    }
    let cut = best != null ? best : Math.min(total, cursor + target);
    if (cut <= cursor) cut = Math.min(total, cursor + target);
    chunks.push({ start: cursor, end: cut });
    cursor = cut;
  }
  return chunks;
}

/** 解析 ffmpeg silencedetect 的 stderr 输出 → [{start,end}]（没结束的末尾静音补到 totalSec） */
function cloudAsrParseSilences(log, totalSec) {
  const out = [];
  const re = /silence_(start|end):\s*(-?[0-9.]+)/g;
  let m; let open = null;
  while ((m = re.exec(String(log || "")))) {
    const t = Number(m[2]);
    if (!Number.isFinite(t) || t < 0) continue;
    if (m[1] === "start") { open = t; }
    else if (m[1] === "end" && open != null && t > open) { out.push({ start: open, end: t }); open = null; }
  }
  if (open != null && Number(totalSec) > open) out.push({ start: open, end: Number(totalSec) });
  return out;
}

/** 句子切分：中文按句末标点，英文句号后接空格大写才断 */
function cloudAsrSplitSentences(text) {
  const raw = cloudAsrTidyText(text);
  if (!raw) return [];
  const pieces = raw.match(/[^。！？!?；;…]+[。！？!?；;…]*|[。！？!?；;…]+/g) || [raw];
  const out = [];
  for (let p of pieces) {
    p = p.trim();
    if (!p) continue;
    if (p.length > 46) {
      const subs = p.match(/[^，,、]+[，,、]?/g) || [p];
      // 太长的逗号句继续硬切到 46 字以内
      for (const s0 of subs) {
        let s = s0.trim();
        while (s.length > 46) { out.push(s.slice(0, 46).trim()); s = s.slice(46).trim(); }
        if (s) out.push(s);
      }
    } else out.push(p);
  }
  // 很短的片段合并到前一句
  const merged = [];
  for (const p of out) {
    if (merged.length && p.length < 6) merged[merged.length - 1] += p;
    else merged.push(p);
  }
  return merged.length ? merged : [raw];
}

/**
 * 按字数把整段文字摊到 [start,end] 区间（无服务端时间时的推算）。
 * 每个片段给一个 [start,end,text]；极短音频或空文本返回 []。
 */
function cloudAsrDistributeText(text, start, end) {
  const s = Number(start) || 0; const e = Number(end) || 0;
  const sentences = cloudAsrSplitSentences(text);
  if (!sentences.length || e <= s) return [];
  const totalChars = sentences.reduce((n, x) => n + Math.max(1, x.length), 0);
  /** @type {Array<[number, number, string]>} */
  const out = [];
  let t = s;
  for (let i = 0; i < sentences.length; i++) {
    const weight = Math.max(1, sentences[i].length) / totalChars;
    const segEnd = i === sentences.length - 1 ? e : Math.min(e, t + (e - s) * weight);
    if (segEnd > t + 0.01) out.push([Number(t.toFixed(3)), Number(segEnd.toFixed(3)), sentences[i]]);
    t = segEnd;
  }
  return out;
}

/** 把多个分块的识别结果（每块 [{start,end,text}] 用块内相对时间）拼回绝对时间线 */
function cloudAsrShiftSegments(blockSegments, offsetSec) {
  const off = Number(offsetSec) || 0;
  return cloudAsrNormalizeSegments(blockSegments).map((s) => [Number((s[0] + off).toFixed(3)), Number((s[1] + off).toFixed(3)), s[2]]);
}

/**
 * 给测试/调用方用的简单并发池：最多 concurrency 个同时跑，保持 order。
 * @template T,R @param {T[]} items @param {number} concurrency @param {(item:T, index:number)=>Promise<R>} worker
 * @returns {Promise<R[]>}
 */
async function cloudAsrMapLimit(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [];
  const limit = Math.max(1, Math.min(list.length || 1, Number(concurrency) || 1));
  const results = new Array(list.length);
  let next = 0;
  const runners = [];
  for (let k = 0; k < limit; k++) {
    runners.push((async () => {
      while (true) {
        const i = next++;
        if (i >= list.length) return;
        results[i] = await worker(list[i], i);
      }
    })());
  }
  await Promise.all(runners);
  return results;
}

module.exports = {
  CLOUD_ASR_ENGINES, CLOUD_ASR_PROVIDERS, CLOUD_ASR_DEFAULTS, CLOUD_ASR_SECRET_FIELDS,
  CLOUD_ASR_SILICONFLOW_MODELS, CLOUD_DOUBAO_FLASH_MODEL, CLOUD_DOUBAO_RESOURCE_ID, CLOUD_DOUBAO_OK, CLOUD_DOUBAO_SILENT,
  CLOUD_ASR_MAX_BODY_BYTES, CLOUD_ASR_DOUBAO_MAX_SEC, CLOUD_ASR_DOUBAO_CHUNK_SEC,
  CLOUD_ASR_SILICONFLOW_CHUNK_SEC, CLOUD_ASR_SILICONFLOW_MAX_SEC, CLOUD_ASR_CONCURRENCY, CLOUD_ASR_RETRIES,
  cloudAsrError, cloudAsrErrorText, cloudAsrTrimBase, cloudAsrConfig, cloudAsrProviderLabel, cloudAsrShouldUse, cloudAsrUnavailableMessage, cloudAsrReady,
  cloudAsrGuide, cloudAsrMessageOf, cloudAsrClassifyHttp, cloudAsrErrorLabel, cloudAsrHttpError, cloudAsrNetworkError,
  cloudAsrSiliconflowBody, cloudAsrDoubaoBody, cloudAsrDoubaoUrl, cloudAsrDoubaoHeaders, cloudAsrParseJson, cloudAsrHeader,
  cloudAsrTidyText, cloudAsrNormalizeSegments, cloudAsrParseSiliconflow, cloudAsrParseDoubao, cloudAsrClassifyDoubaoCode,
  cloudAsrPlanChunks, cloudAsrParseSilences, cloudAsrSplitSentences, cloudAsrDistributeText, cloudAsrShiftSegments, cloudAsrMapLimit,
};
