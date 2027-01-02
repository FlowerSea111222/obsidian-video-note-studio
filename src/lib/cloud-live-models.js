// 云端模型可用性探测（v1）：只查 /models 列表，绝不发音频、不打印 Key，可离线注入 requestTimeout 单测。
// 硅基流动、OpenAI 兼容都提供 GET {base}/models（Bearer）；豆包的录音极速版没有公开的列模型接口，保持目录可选并标注未验证。

/** 纯函数：从 {data:[...]} / {models:[...]} 提取并去重模型 id */
function cloudLiveModels(payload) {
  const arr = Array.isArray(payload && payload.data) ? payload.data : Array.isArray(payload && payload.models) ? payload.models : [];
  const ids = arr.map((m) => (typeof m === "string" ? m : (m && (m.id || m.name)))).filter((x) => typeof x === "string" && x);
  return Array.from(new Set(ids)).sort();
}

/** 可探测的厂商（豆包无 /models） */
const CLOUD_LIVE_PROBABLE = ["siliconflow", "openai"];

/**
 * 探测云端识别模型的实时可用列表。
 * @param {{provider:string, baseUrl:string, key:string, request:(url:string, headers:object) => Promise<{status:number, json?:any, text?:string}>}} options
 * @returns {Promise<{ok:boolean, ids:string[], detail:string}>}
 */
async function cloudProbeLiveModels(options) {
  /** @type {{provider?:string, baseUrl?:string, key?:string, request?:Function}} */
  const o = options || {};
  const provider = String(o.provider || "");
  if (!CLOUD_LIVE_PROBABLE.includes(provider)) return { ok: false, ids: [], detail: "该厂商没有公开的模型列表接口，请以目录选项为准（豆包固定极速版资源）" };
  const base = String(o.baseUrl || "").trim().replace(/\/+$/, "");
  if (!base) return { ok: false, ids: [], detail: "还没有填写 Base URL" };
  if (typeof o.request !== "function") return { ok: false, ids: [], detail: "当前环境不支持网络探测" };
  const headers = { Accept: "application/json" };
  if (String(o.key || "").trim()) headers.Authorization = "Bearer " + String(o.key).trim();
  try {
    const res = await o.request(base + "/models", headers);
    if (!res || res.status >= 400) return { ok: false, ids: [], detail: "HTTP " + ((res && res.status) || "无响应") };
    let body = res.json;
    if (!body && res.text) { try { body = JSON.parse(res.text); } catch (e) { body = null; } }
    const ids = cloudLiveModels(body);
    if (!ids.length) return { ok: false, ids: [], detail: "接口返回里没有模型列表" };
    return { ok: true, ids, detail: "拿到 " + ids.length + " 个模型" };
  } catch (e) { return { ok: false, ids: [], detail: "请求失败：" + ((e && e.message) || e) }; }
}

module.exports = { CLOUD_LIVE_PROBABLE, cloudLiveModels, cloudProbeLiveModels };
