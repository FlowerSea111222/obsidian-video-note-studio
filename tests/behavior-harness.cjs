// 行为测试共享运行器（供 behavior-*.cjs 各领域文件共用）：it/itAsync/eq/has + 统计与退出码
const assert = require("assert");
const { loadPlugin } = require("./harness.cjs");

const { internals, makeInstance, log, obsidianStub } = loadPlugin();
let pass = 0;
const fails = [];
const asyncJobs = [];
function itAsync(name, fn) { asyncJobs.push({ name, fn }); }
function it(name, fn) {
  try { fn(); pass += 1; console.log(`PASS ${name}`); }
  catch (e) { fails.push(`${name} | ${e.message}`); console.log(`FAIL ${name} | ${e.message}`); }
}
// 产物跑在 vm 沙箱里，数组的原型不是本 realm 的，deepStrictEqual 会因为原型不同而误报
function eq(actual, expected, msg) { assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, msg); }
function has(name) {
  assert.strictEqual(typeof internals[name], "function", `产物里没有暴露 ${name}（检查 __internals 导出）`);
  return internals[name];
}

/* 异步用例统一收尾：先跑完 itAsync 队列，再统计总数并决定退出码 */
async function finish() {
  for (const job of asyncJobs) {
    try { await job.fn(); pass += 1; console.log(`PASS ${job.name}`); }
    catch (e) { fails.push(`${job.name} | ${e.message}`); console.log(`FAIL ${job.name} | ${e.message}`); }
  }
  console.log(`\n${pass} passed / ${fails.length} failed  （行为测试）`);
  if (fails.length) { console.log("失败项:\n" + fails.join("\n")); process.exit(1); }
}

module.exports = { assert, loadPlugin, internals, makeInstance, log, obsidianStub, it, itAsync, eq, has, finish };
