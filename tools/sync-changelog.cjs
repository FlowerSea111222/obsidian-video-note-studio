// 把 README 更新日志里 CHANGELOG 缺的版本条目补进去（幂等）
// 规则：以 CHANGELOG 为准保留已有条目原文；只插入它没有的版本；按版本号倒序。
const fs = require("fs");

const norm = (s) => String(s).replace(/\r\n/g, "\n");
const cl = norm(fs.readFileSync("CHANGELOG.md", "utf8"));
const rd = norm(fs.readFileSync("README.md", "utf8"));

const semver = (s) => /^\d+\.\d+\.\d+$/.test(s);
const cmp = (a, b) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pb[i] - pa[i];
  return 0;
};

/** 把 markdown 的更新日志切成 {version: 整段文本}，段落 = 从 "### x.y.z" 到下一个 "### " 之前 */
function splitLog(text) {
  const re = /^### (\d+\.\d+\.\d+)[^\n]*\n/gm;
  const marks = [...text.matchAll(re)];
  const out = new Map();
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].index : text.length;
    const body = text.slice(m.index, end).trimEnd();
    const prev = out.get(m[1]);
    // 同一版本出现两次（比如 README 修过）取更长的那个
    if (!prev || body.length > prev.length) out.set(m[1], body);
  });
  return out;
}

const clEntries = splitLog(cl);
const rdEntries = splitLog(rd);
// 防呆：解析不出东西就别写文件（上一次就是在 CRLF 下解析出 0 条然后把文件清空了）
if (!clEntries.size || !rdEntries.size) {
  throw new Error(`解析失败：CHANGELOG ${clEntries.size} 条，README ${rdEntries.size} 条——什么都不写`);
}
const all = new Map(clEntries);
let added = 0;
for (const [v, body] of rdEntries) if (!all.has(v)) { all.set(v, body); added += 1; }
if (all.size < clEntries.size) throw new Error("合并后条目反而变少了，中止");

const head = `# 更新日志

> Video Note Studio 的版本历史。README 只保留最近几个版本，完整条目在本文件。
> 每个版本的条目与发布时 README 所写一致，未改写。

`;
const sorted = [...all.keys()].sort(cmp);
const body = sorted.map((v) => all.get(v)).join("\n\n") + "\n";

fs.writeFileSync("CHANGELOG.md", head + body);
console.log(`CHANGELOG：原有 ${clEntries.size} 条，补入 ${added} 条，现共 ${sorted.length} 条（${sorted[0]} → ${sorted[sorted.length - 1]}）`);
