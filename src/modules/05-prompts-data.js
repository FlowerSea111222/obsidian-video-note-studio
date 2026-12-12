/* 自动生成，请勿手改：源文件在 prompts/*.md，生成器 scripts/gen-prompts.mjs（node build.mjs 会自动执行） */
const PROMPT_DATA = {
  "deep-article": "请只输出下面这些小节（没有内容的小节整节省略）：\n## 概要\n2-4 句：这段内容到底在讲什么。\n## 要点\n4-8 条，每条具体到观点/步骤/结论，禁止「介绍了…」。\n## 概念\n2-6 行，每行 `- **术语**：一句话解释`。",
  "deep-video": "请只输出下面这些小节（没有内容的小节整节省略，不要写「无」）：\n## 概要\n3-5 句：主题是什么、结论是什么、能解决什么问题。让人不看视频也能明白。\n## 要点\n6-10 条，按讲解顺序，每条 `- [mm:ss] 小标题 — 具体观点/步骤/数字/结论`；时间必须取自材料里出现过的 [mm:ss]，不要编造；禁止「介绍了…」这类空话。\n## 概念\n2-6 行，每行 `- **术语**：一句话解释`（材料里出现的工具、方法、专有名词）。\n## 金句\n1-4 行，每行 `> 原话`（值得原样保留的判断或结论，必须是材料里的原话）。",
  "system-ask": "你只根据给出的逐字稿回答，不要编造。回答里引用原文时带上 [mm:ss] 时间戳；逐字稿里没有的就直说没有。",
  "system-book": "你是精读助手。只依据给定原文，不编造，输出 Markdown，始终使用简体中文，不要使用繁体字。",
  "system-note-light": "你是严谨的中文笔记助手。只依据给定内容，不编造。输出 Markdown，始终使用简体中文，不要使用繁体字。",
  "system-note": "你是严谨的中文视频笔记编辑。只依据给定材料，不编造事实与时间。输出 Markdown，始终使用简体中文，不要使用繁体字。"
};

const DEFAULT_PROMPT_DEEP_TS = PROMPT_DATA["deep-video"];
const DEFAULT_PROMPT_DEEP_ARTICLE = PROMPT_DATA["deep-article"];
const SYSTEM_NOTE = PROMPT_DATA["system-note"];
const SYSTEM_NOTE_LIGHT = PROMPT_DATA["system-note-light"];
const SYSTEM_ASK = PROMPT_DATA["system-ask"];
const SYSTEM_BOOK = PROMPT_DATA["system-book"];
