const fs = require("fs");
let r = fs.readFileSync("README.md", "utf8");
const readmeBlock = [
  "### 1.1.23",
  "",
  "> 文章笔记只留分析。",
  "",
  "- **不再把原文写进笔记**：`## 正文` 那一节去掉，笔记只保留模型按模板输出的分析小节；全文看右侧阅读视图（点笔记里的 source 打开）。",
  "- 没有生成分析时（模型没配 / 失败）给一句指路，不再留空笔记。",
  "",
].join("\n");
if (!r.includes("### 1.1.23")) r = r.replace("### 1.1.22", readmeBlock + "### 1.1.22");
fs.writeFileSync("README.md", r, "utf8");

let c = fs.readFileSync("CHANGELOG.md", "utf8");
const clBlock = [
  "### 1.1.23",
  "",
  "> 文章笔记只留分析。",
  "",
  "- **去掉 `## 正文`**：文章笔记不再附原文全文（`buildNote()` 里 `body.push(\"## 正文\", …)` 删掉），只留模型按模板输出的小节；原文在右侧阅读视图看。",
  "- 分析没生成时补一句「原文见右侧阅读视图 / 检查模型 API」，避免空笔记。",
  "",
].join("\n");
if (!c.includes("### 1.1.23")) c = c.replace("### 1.1.22", clBlock + "### 1.1.22");
fs.writeFileSync("CHANGELOG.md", c, "utf8");
console.log("docs updated");
