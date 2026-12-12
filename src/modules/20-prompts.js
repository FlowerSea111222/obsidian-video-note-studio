/* 提示词模板与设置项迁移（从 src/main.js 拆出的第一个模块）
 * 约定：src/modules/*.js 按文件名排序拼在 src/main.js 之前；只放无副作用的常量与纯函数，越靠前越基础。
 */

/**
 * 设置项 schema 版本：以后改字段语义（重命名/合并/改类型）都走这里，不再靠散落的 if。
 * 1 → 2：补齐新字段默认值；把历史上可能存成 undefined/null 的字符串字段收敛成空串。
 */
const SETTINGS_SCHEMA = 2;
function migrateSettingsSchema(settings) {
  const from = Number(settings && settings.schemaVersion) || 1;
  if (from >= SETTINGS_SCHEMA) return 0;
  const changed = [];
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (settings[k] === undefined) { settings[k] = DEFAULT_SETTINGS[k]; changed.push(k); }
  }
  for (const k of ["favFolder", "promptDeep", "promptDeepArticle", "llmEndpoint", "llmModel"]) {
    if (settings[k] === undefined || settings[k] === null) { settings[k] = ""; changed.push(k); }
  }
  settings.schemaVersion = SETTINGS_SCHEMA;
  return changed.length;
}

// 1.2.2 之前的内置模板：只用来识别「设置里存的其实还是旧内置模板」
const OLD_PROMPT_DEEP_TS =
  "## 章节\n3-8 行，每行 `- [mm:ss] 小标题 — 一句话说明这一段讲了什么`，时间必须取自材料里出现过的 [mm:ss]，不要编造。\n" +
  "## 要点\n6-10 条，每条 1-2 句，写具体观点/步骤/数字/结论，禁止「介绍了…」这类空话；每条以 [mm:ss] 开头，时间只能取自材料。\n";
const OLD_PROMPT_DEEP_ARTICLE = "## 要点\n4-8 条，每条具体到观点/步骤/结论，禁止「介绍了…」。\n";
const OLD_PROMPT_TAIL = "\n## 行动清单\n2-5 行，每行 `- 看完能直接做的动作`。";

/** 1.2.2 模板迁移：设置里存的还是旧内置模板（原样，或只删过行动清单）就清空、改用新模板；自己改过的原样保留 */
function migratePromptTemplates(settings) {
  if (settings.promptMerged === true) return false;
  settings.promptMerged = true;
  const norm = (s) => String(s || "").replace(/\s+/g, "");
  const heads = {
    promptDeep: "请只输出下面这些小节（没有内容的小节整节省略，不要写「无」）：\n## 概要\n3-5 句：主题是什么、结论是什么、能解决什么问题。让人不看视频也能明白。\n",
    promptDeepArticle: "请只输出下面这些小节（没有内容的小节整节省略）：\n## 概要\n2-4 句：这段内容到底在讲什么。\n",
  };
  const olds = {
    promptDeep: [OLD_PROMPT_DEEP_TS, "## 概念\n2-6 行，每行 `- **术语**：一句话解释`（材料里出现的工具、方法、专有名词）。\n## 金句\n1-4 行，每行 `> 原话`（值得原样保留的判断或结论，必须是材料里的原话）。"],
    promptDeepArticle: [OLD_PROMPT_DEEP_ARTICLE, "## 概念\n2-6 行，每行 `- **术语**：一句话解释`。"],
  };
  let changed = false;
  for (const key of Object.keys(heads)) {
    const v = norm(settings[key]);
    const full = norm(heads[key] + olds[key].join("\n"));
    if (v && (v === norm(full + OLD_PROMPT_TAIL) || v === full)) { settings[key] = ""; changed = true; }
  }
  return changed;
}
