// 生成 src/modules/05-prompts-data.js：把 prompts/*.md 内联成常量
// 用法：node scripts/gen-prompts.mjs [--check]
//   --check 只校验「生成结果与磁盘文件一致」，不一致 exit 1（测试与 CI 用）
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DIR = "prompts";
const OUT = "src/modules/05-prompts-data.js";
const MAP = {
  "deep-video": "DEFAULT_PROMPT_DEEP_TS",
  "deep-article": "DEFAULT_PROMPT_DEEP_ARTICLE",
  "system-note": "SYSTEM_NOTE",
  "system-note-light": "SYSTEM_NOTE_LIGHT",
  "system-ask": "SYSTEM_ASK",
  "system-book": "SYSTEM_BOOK",
  "system-kb": "SYSTEM_KB",
};

const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".md")).sort() : [];
if (!files.length) {
  console.error("prompts/ 里没有 md 文件");
  process.exit(1);
}
const data = {};
for (const f of files) {
  const key = f.replace(/\.md$/, "");
  const text = readFileSync(join(DIR, f), "utf8").replace(/\r\n/g, "\n").replace(/\n+$/, "");
  data[key] = text;
  if (!MAP[key]) console.warn("提示：prompts/" + f + " 没有对应的常量名，只进 PROMPT_DATA");
}
const lines = [
  "/* 自动生成，请勿手改：源文件在 prompts/*.md，生成器 scripts/gen-prompts.mjs（node build.mjs 会自动执行） */",
  "const PROMPT_DATA = " + JSON.stringify(data, null, 2) + ";",
  "",
  ...Object.entries(MAP)
    .filter(([k]) => data[k] !== undefined)
    .map(([k, name]) => `const ${name} = PROMPT_DATA[${JSON.stringify(k)}];`),
  "",
];
const next = lines.join("\n");
if (process.argv.includes("--check")) {
  const cur = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  if (cur.replace(/\r\n/g, "\n") !== next) {
    console.error("05-prompts-data.js 与 prompts/*.md 不同步，请运行 node scripts/gen-prompts.mjs");
    process.exit(1);
  }
  console.log("prompts 数据一致：" + files.length + " 个模板");
  process.exit(0);
}
writeFileSync(OUT, next, "utf8");
console.log("已生成 " + OUT + "（" + files.length + " 个模板）");
