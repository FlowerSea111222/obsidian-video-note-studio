// 在仓库根目录跑浏览器扩展的单元测试（扩展依赖装在自己的 node_modules 里）。
// 等价于在 vns-browser-extension/ 下执行 npm test；没装扩展依赖时给出明确提示并退出 1。
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXT = join(HERE, "..");
const TESTS = join(EXT, "tests");
const MODULES = join(EXT, "node_modules");

if (!existsSync(MODULES)) {
  console.error("浏览器扩展依赖未安装：请先在 vns-browser-extension/ 下执行 npm ci");
  process.exit(1);
}
const files = existsSync(TESTS) ? readdirSync(TESTS).filter((f) => f.endsWith(".test.mjs")).sort() : [];
if (!files.length) { console.error("vns-browser-extension/tests 里没有测试文件"); process.exit(1); }
const r = spawnSync(process.execPath, ["--test", ...files.map((f) => join(TESTS, f))], { cwd: EXT, stdio: "inherit" });
process.exit(r.status == null ? 1 : r.status);
