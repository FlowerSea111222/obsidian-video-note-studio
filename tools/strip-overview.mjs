// 一次性清理：把已有笔记正文里的「## 概要」小节摘掉（概要已在 .vns/panels 面板数据里）。
// 只动带 plugin frontmatter（source:）且确实有该小节的笔记。
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const VAULT = process.argv[2];
if (!VAULT) throw new Error("用法: node strip-overview.mjs <vault>");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === ".obsidian" || name === ".trash" || name === "node_modules" || name === ".git") continue;
      walk(full, out);
    } else if (name.endsWith(".md")) out.push(full);
  }
  return out;
}

let changed = 0;
for (const file of walk(VAULT)) {
  const text = readFileSync(file, "utf8");
  if (!/^source:/m.test(text)) continue;
  const m = text.match(/\n## 概要\n[\s\S]*?(?=\n## |\n*$)/);
  if (!m) continue;
  const next = text.replace(m[0], m[0].endsWith("\n") ? "" : "\n");
  if (next === text) continue;
  writeFileSync(file, next, "utf8");
  changed += 1;
  console.log(`清理 ${relative(VAULT, file).split(sep).join("/")}  去掉 ${m[0].length} 字符`);
}
console.log(`共处理 ${changed} 篇`);
