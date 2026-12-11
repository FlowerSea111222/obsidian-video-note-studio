// 「逻辑源码」读取器：模块化之后，函数/类可能住在 src/modules/*.js 里，
// 用正则抽取代码的测试必须按构建同样的顺序读：模块（00a-imports 置顶）→ src/main.js
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const MOD_DIR = path.join(ROOT, "src", "modules");

function moduleFiles() {
  if (!fs.existsSync(MOD_DIR)) return [];
  const all = fs.readdirSync(MOD_DIR).filter((f) => f.endsWith(".js")).sort();
  const FIRST = "00a-imports.js";
  return all.filter((f) => f === FIRST).concat(all.filter((f) => f !== FIRST));
}

/** 返回 { src, srcPath }：src 为按构建顺序拼接的逻辑源码 */
function readLogicalSource() {
  const parts = moduleFiles().map((f) => fs.readFileSync(path.join(MOD_DIR, f), "utf8"));
  parts.push(fs.readFileSync(path.join(ROOT, "src", "main.js"), "utf8"));
  return { src: parts.join("\n").replace(/\r\n/g, "\n"), srcPath: path.join(ROOT, "src", "main.js") };
}

module.exports = { readLogicalSource, moduleFiles, ROOT };
