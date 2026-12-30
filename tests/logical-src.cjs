// 「逻辑源码」读取器：模块化之后，函数/类可能住在 src/modules/*.js 里，
// 用正则抽取代码的测试必须按构建同样的顺序读：模块（00a-imports 置顶）→ src/main.js
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const MOD_DIR = path.join(ROOT, "src", "modules");
// 抽到 src/*.js 的 mixin / 库在构建时会被打包进产物，做内容断言的测试也要读到
const EXTRA_FILES = ["src/douyin-page.js", "src/asr.js", "src/visual.js", "src/log.js"];

/** src/lib/*.js：纯函数库（text / html-text / links / glossary / material / favs / progress …）都算源码 */
function libFiles() {
  const dir = path.join(ROOT, "src", "lib");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort().map((f) => "src/lib/" + f);
}

function moduleFiles() {
  if (!fs.existsSync(MOD_DIR)) return [];
  const all = fs.readdirSync(MOD_DIR).filter((f) => f.endsWith(".js")).sort();
  const FIRST = "00a-imports.js";
  return all.filter((f) => f === FIRST).concat(all.filter((f) => f !== FIRST));
}

/** 返回 { src, srcPath }：src 为按构建顺序拼接的逻辑源码（modules → main） */
function readLogicalSource() {
  const parts = moduleFiles().map((f) => fs.readFileSync(path.join(MOD_DIR, f), "utf8"));
  parts.push(fs.readFileSync(path.join(ROOT, "src", "main.js"), "utf8"));
  return { src: parts.join("\n").replace(/\r\n/g, "\n"), srcPath: path.join(ROOT, "src", "main.js") };
}

/** 全部源码（modules → main → mixin / lib），内容断言用一种口径，避免搬家误报 */
function readAllSource() {
  const { src } = readLogicalSource();
  const extras = EXTRA_FILES.concat(libFiles())
    .filter((f) => fs.existsSync(path.join(ROOT, f)))
    .map((f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n"));
  return [src].concat(extras).join("\n");
}

/** 契约测试用：modules + main + douyin-page + lib（纯函数库搬走后内容断言仍要能命中） */
function readContractSource() {
  const { src } = readLogicalSource();
  const extra = ["src/douyin-page.js"].concat(libFiles())
    .filter((f) => fs.existsSync(path.join(ROOT, f)))
    .map((f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n"));
  return [src].concat(extra).join("\n");
}

/** 按类名切出一段 class 源码（测试共用：settings-render / settings-behavior） */
function sliceClass(src, name) {
  const re = new RegExp(`^class ${name} extends [^{]+\\{`, "m");
  const m = re.exec(src);
  if (!m) return "";
  const open = src.indexOf("{", m.index);
  let d = 0;
  for (let j = open; j < src.length; j += 1) {
    if (src[j] === "{") d += 1;
    else if (src[j] === "}") { d -= 1; if (!d) return src.slice(m.index, j + 1); }
  }
  return "";
}

module.exports = { readLogicalSource, readAllSource, readContractSource, sliceClass, moduleFiles, ROOT };
