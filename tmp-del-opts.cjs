#!/usr/bin/env node
// 删除 favApiShortcut / favApiPlain 两个设置项与默认值，
// 行为固定：快速兜底 = 开，精简参数 = 开（用户要求，不再提供设置选项）
const fs = require("node:fs");
let s = fs.readFileSync("src/main.js", "utf8");
const before = s.length;

// 1) 删两个设置项（toggle 行）
s = s.replace(/^ *toggle\("fav", "直连失败后快速走兜底", "favApiShortcut", ""\);\r?\n/m, "");
s = s.replace(/^ *toggle\("fav", "直连接口用精简参数", "favApiPlain", ""\);\r?\n/m, "");

// 2) 删默认值行
s = s.replace(/^ *favApiShortcut: true,.*\r?\n/m, "");
s = s.replace(/^ *favApiPlain: true,.*\r?\n/m, "");

// 3) 行为固定：快速兜底始终生效（保留 _favApiDownUntil 机制本身）
s = s.replace(
  "const apiDown = this.plugin.settings.favApiShortcut !== false &&\n          Number(this.plugin._favApiDownUntil || 0) > Date.now() && !opts.force;",
  "const apiDown =\n          Number(this.plugin._favApiDownUntil || 0) > Date.now() && !opts.force;"
);
s = s.replace(
  "if (this.settings.favApiShortcut !== false && Number(this._favApiDownUntil || 0) > Date.now()) {",
  "if (Number(this._favApiDownUntil || 0) > Date.now()) {"
);

// 4) 精简参数始终开启（保留 _favPlainDownUntil 冷却机制）
s = s.replaceAll(
  "const plainOn = this.settings.favApiPlain !== false && Number(this._favPlainDownUntil || 0) < Date.now();",
  "const plainOn = Number(this._favPlainDownUntil || 0) < Date.now();"
);

fs.writeFileSync("src/main.js", s);
const left = s.match(/favApiShortcut|favApiPlain/g);
console.log(`尺寸 ${before.length} -> ${s.length}；残留引用 ${left ? left.length : 0} 处`);
