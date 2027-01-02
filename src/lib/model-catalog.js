// 模型目录 v1：纯函数 + 只读探测，不依赖 Obsidian/Node 全局，可离线单测。
// 目录只是一份可更新的数据（models.json 同构）：新模型不用等插件发版；
// 用户显式选过的模型不会被自动改掉，切换模型永远由用户在设置页确认。

const MODEL_TASKS = [
  ["chat", "对话模型"],
  ["note", "深度笔记模型"],
  ["fallback", "备用模型"],
  ["cheap", "省钱模型（分段提炼用）"],
  ["proofread", "校对用的模型"],
];
const MODEL_TASK_LABELS = Object.fromEntries(MODEL_TASKS);
const MODEL_SETTING_KEY = { chat: "llmModel", note: "noteModel", fallback: "fallbackModel", cheap: "cheapModel", proofread: "asrProofreadModel" };
const MODEL_AUTO_VALUE = "auto";
const CLOUD_ASR_DEFAULT_MODEL = "Qwen/Qwen3-ASR-1.7B";

/** 内置兜底目录：与 models.json 对应（发布时两者保持一致）；联网拉取失败时继续可用。 */
const MODEL_CATALOG_BUILTIN = {
  schema: 1,
  updatedAt: "2027-01-02",
  deepseek: {
    note: "DeepSeek 直连",
    tasks: ["chat", "note", "fallback", "cheap", "proofread"],
    models: [
      { id: "deepseek-chat", label: "DeepSeek Chat", recommended: ["chat", "cheap", "proofread", "note"] },
      { id: "deepseek-reasoner", label: "DeepSeek Reasoner", recommended: ["note", "chat"] },
    ],
  },
  magpie: {
    note: "magpie 路由",
    tasks: ["chat", "note", "fallback", "cheap", "proofread"],
    models: [
      { id: "auto/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash（路由自动）", recommended: ["chat", "note", "cheap", "proofread", "fallback"] },
    ],
  },
};

/** 从目录里取某服务商/任务的默认推荐。 */
function catalogPick(catalog, service, task) {
  const box = catalog && catalog[service];
  const models = (box && Array.isArray(box.models) ? box.models : []).filter((m) => m && typeof m.id === "string" && m.id);
  for (const m of models) {
    if (Array.isArray(m.recommended) && m.recommended.includes(task)) return m.id;
  }
  return (models[0] && models[0].id) || "";
}

/** 合并目录：网络目录优先，缺失的服务商由内置兜底补齐；畸形值直接丢弃。 */
function catalogMerge(builtin, incoming) {
  const safe = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : null);
  const b = safe(builtin) || {};
  const i = safe(incoming);
  if (!i) return b;
  const out = { schema: i.schema === 1 ? 1 : 1, updatedAt: typeof i.updatedAt === "string" && i.updatedAt ? i.updatedAt : (b.updatedAt || "") };
  for (const name of Object.keys(i)) {
    const entry = safe(i[name]);
    if (!entry || !Array.isArray(entry.models)) continue;
    const models = entry.models.filter((m) => m && typeof m.id === "string" && m.id.trim()).map((m) => ({
      id: m.id.trim(), label: typeof m.label === "string" ? m.label : "", recommended: Array.isArray(m.recommended) ? m.recommended.filter((t) => typeof t === "string") : [], deprecated: m.deprecated === true,
    }));
    if (!models.length) continue;
    out[name] = { ...(b[name] || {}), ...entry, models };
  }
  for (const name of Object.keys(b)) if (name !== "schema" && name !== "updatedAt" && !out[name]) out[name] = b[name];
  return out;
}

/** 运行时可用列表（服务商真实 /models 返回）是“可用”的唯一依据；目录只负责标签。 */
function catalogUsableModels(catalog, service, liveIds) {
  const live = Array.isArray(liveIds) ? liveIds.filter((x) => typeof x === "string" && x) : [];
  const box = catalog && catalog[service];
  const meta = new Map((box && Array.isArray(box.models) ? box.models : []).map((m) => [m.id, m]));
  return live.map((id) => ({ id, label: (meta.get(id) && meta.get(id).label) || id, inCatalog: meta.has(id) }));
}

/** /models 返回体 {data:[...]} 或 {models:[...]} → 去重、排序后的 id 数组。 */
function catalogNormalizeLivePayload(payload) {
  const arr = Array.isArray(payload && payload.data) ? payload.data : Array.isArray(payload && payload.models) ? payload.models : [];
  const ids = arr.map((m) => (typeof m === "string" ? m : (m && (m.id || m.name)))).filter((x) => typeof x === "string" && x);
  return Array.from(new Set(ids)).sort();
}

/** 实时可用模型 → 下拉 options（[id, label]）。 */
function catalogLiveOptions(catalog, service, liveIds) {
  return catalogUsableModels(catalog, service, liveIds).map((m) => [m.id, m.label]);
}

/** 用户当前模型服务商：直连 = deepseek；magpie 路由 = magpie。 */
function catalogModelService(settings) {
  return (settings && settings.magpieEnabled) ? "magpie" : "deepseek";
}

/** 任务留空/自动时回退到当前主模型（保证“留空＝沿用”的语义）。 */
function defaultTaskModel(s, catalog, service, task) {
  if (task === "chat") return s.llmModel || "deepseek-chat";
  const explicit = (v) => (typeof v === "string" && v.trim() && v.trim() !== MODEL_AUTO_VALUE) ? v.trim() : "";
  const main = explicit(s.noteModel) || explicit(s.llmModel) || "deepseek-chat";
  if (task === "cheap" || task === "fallback") return main;
  return main;
}

/**
 * 返回设置值对应的有效模型：显式指定优先（目录更新不会改掉）；“自动”/留空才从目录挑推荐，
 * 若已有实时可用列表则只认可列表里的推荐，否则回退到当前主模型。
 */
function resolveEffectiveModel(settings, key, task, catalog, liveIds) {
  const s = settings || {};
  const raw = typeof s[key] === "string" ? s[key].trim() : "";
  if (raw && raw !== MODEL_AUTO_VALUE) return raw;
  const service = catalogModelService(s);
  const live = Array.isArray(liveIds) ? liveIds : [];
  const pick = catalogPick(catalog || MODEL_CATALOG_BUILTIN, service, task);
  if (pick && (!live.length || live.includes(pick))) return pick;
  return defaultTaskModel(s, catalog || MODEL_CATALOG_BUILTIN, service, task);
}

/** SiliconFlow ASR 模型：/models 可用列表里优先目录推荐；没有实时列表或都不在时保留已保存值；显式首选不被自动改。 */
function resolveSiliconflowAsrModel(settings, catalog, liveIds) {
  const s = settings || {};
  const saved = String(s.cloudSiliconflowModel || "").trim();
  const live = Array.isArray(liveIds) ? liveIds : [];
  const cat = catalog || MODEL_CATALOG_BUILTIN;
  const rec = catalogPick(cat, "deepseek", "cloudSiliconflow");
  if (!live.length) return saved || rec || CLOUD_ASR_DEFAULT_MODEL;
  if (saved && saved !== MODEL_AUTO_VALUE && live.includes(saved)) return saved;
  if (rec && live.includes(rec)) return rec;
  return CLOUD_ASR_DEFAULT_MODEL;
}

module.exports = {
  CLOUD_ASR_DEFAULT_MODEL, resolveSiliconflowAsrModel,
  MODEL_TASKS, MODEL_TASK_LABELS, MODEL_SETTING_KEY, MODEL_AUTO_VALUE, MODEL_CATALOG_BUILTIN,
  catalogPick, catalogMerge, catalogUsableModels, catalogNormalizeLivePayload, catalogLiveOptions,
  resolveEffectiveModel, catalogModelService, defaultTaskModel,
};
