// 真行为测试入口：全部是对函数的实际调用与断言，不再用正则去匹配源码。
// 运行：node tests/behavior.cjs
// 分领域拆在 behavior-pure / behavior-notes / behavior-kb（共享运行器在 behavior-harness.cjs）
require("./behavior-pure.cjs");
require("./behavior-notes.cjs");
require("./behavior-kb.cjs");
require("./behavior-harness.cjs").finish();
