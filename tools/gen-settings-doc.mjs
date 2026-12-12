// 把设置页里的所有选项导出成 Markdown，方便人工修改后再照着改代码。
// 用法：node tools/gen-settings-doc.mjs [输出路径]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
// 1.8.x 起源码拆成 src/modules/*：设置页在 60-settings-sync.js，默认值在 00-constants.js
const SRC = join(ROOT, "src", "modules", "60-settings-sync.js");
const CONST = join(ROOT, "src", "modules", "00-constants.js");
const OUT = process.argv[2] || join(ROOT, "SETTINGS.md");
const lines = readFileSync(SRC, "utf8").split(/\r?\n/);
const constLines = readFileSync(CONST, "utf8").split(/\r?\n/);

// ---------- 默认值 ----------
const defaults = {};
{
  const start = constLines.findIndex((l) => /^const DEFAULT_SETTINGS\s*=\s*\{/.test(l));
  if (start >= 0) {
    for (let i = start + 1; i < constLines.length; i += 1) {
      const l = constLines[i];
      if (/^\};/.test(l)) break;
      const m = l.match(/^\s{2}([A-Za-z_][\w]*):\s*(.*)$/);
      if (m) {
        let val = m[2].replace(/,\s*$/, "").trim();
        // 只把「空格 + //」当行尾注释；URL 里的 // 不能误伤
        const ci = val.search(/\s\/\//);
        if (ci > 0) val = val.slice(0, ci).trim();
        defaults[m[1]] = val;
      }
    }
  }
}

// ---------- 设置页范围 ----------
const classAt = lines.findIndex((l) => /^class VnsSettingTab\b/.test(l));
let endAt = lines.length;
for (let i = classAt + 1; i < lines.length; i += 1) {
  if (/^\}$/.test(lines[i])) { endAt = i; break; }
}

const items = [];
let curSection = "";
let curSub = "";
let pending = null; // 正在解析的 new Setting(...) 块

const flush = () => {
  if (pending) { items.push(pending); pending = null; }
};

for (let i = classAt; i < endAt; i += 1) {
  const raw = lines[i];
  const line = raw.trim();

  // 子标题：sub("id", "标题", "描述")
  const subM = line.match(/^sub\(\s*"([^"]+)",\s*"([^"]*)"/);
  if (subM) { flush(); curSection = subM[1]; curSub = subM[2]; continue; }

  // text / toggle / modelSetting / secretSetting / selectSetting
  const helper = line.match(/^(text|toggle|modelSetting|secretSetting|selectSetting)\(\s*"([^"]+)",\s*"([^"]*)",\s*"([^"]+)"(?:,\s*"([^"]*)")?/);
  if (helper) {
    flush();
    const [, fn, secId, name, key, desc] = helper;
    curSection = secId;
    items.push({ sec: secId, sub: curSub, name, key, kind: fn, line: i + 1, desc: desc || "", options: [] });
    continue;
  }

  // new Setting(sec("id")).setName("...") ...
  const newM = line.match(/new Setting\(sec\("([^"]+)"\)\)/);
  if (newM) {
    flush();
    const item = { sec: newM[1], sub: curSub, name: "", key: "", kind: "Setting", line: i + 1, desc: "", options: [] };
    const nameM = line.match(/\.setName\(\s*"([^"]*)"/);
    if (nameM) item.name = nameM[1];
    const descM = line.match(/\.setDesc\(\s*"([^"]*)"/);
    if (descM) item.desc = descM[1];
    pending = item;
    continue;
  }

  if (pending) {
    if (!pending.name) {
      const nameM = line.match(/\.setName\(\s*"([^"]*)"/);
      if (nameM) pending.name = nameM[1];
    }
    if (!pending.desc) {
      const descM = line.match(/\.setDesc\(\s*"([^"]*)"/);
      if (descM) pending.desc = descM[1];
    }
    const ctl = line.match(/\.(addTextArea|addDropdown|addButton|addToggle|addSlider|addText|addSearch|addExtraButton|addMomentFormat|addColorPicker)\(/);
    if (ctl && pending.kind === "Setting") pending.kind = ctl[1];
    const opt = line.match(/\.addOption\(\s*"([^"]*)",\s*"([^"]*)"/);
    if (opt) pending.options.push([opt[1], opt[2]]);
    // 同一个块里出现下一条设置时收尾
    if (/^(text|toggle|modelSetting|secretSetting|selectSetting)\(/.test(line)) { /* handled above next loop */ }
  }
}
flush();

// ---------- 输出 ----------
const KIND_LABEL = {
  text: "单行文本", toggle: "开关", modelSetting: "模型下拉", secretSetting: "密钥", selectSetting: "下拉",
  Setting: "自定义", addText: "单行文本", addTextArea: "多行文本", addDropdown: "下拉", addToggle: "开关",
  addButton: "按钮", addSlider: "滑块", addSearch: "搜索框", addExtraButton: "图标按钮", addColorPicker: "颜色",
  addMomentFormat: "日期格式",
};

const SECTION_NAMES = {
  note: "笔记", play: "播放与阅读", asr: "转录与环境", fav: "收藏夹", api: "模型 API", help: "支持与反馈",
};

const bySection = new Map();
for (const it of items) {
  if (!bySection.has(it.sec)) bySection.set(it.sec, []);
  bySection.get(it.sec).push(it);
}

const md = [];
md.push("# Video Note Studio 设置项清单");
md.push("");
md.push("> 这份文件是从 `src/main.js` 的 `class VnsSettingTab` 自动导出的（" + new Date().toISOString().slice(0, 10) + "）。");
md.push("> 直接在文件里改，改完发回来，我按它改设置界面。");
md.push("");
md.push("## 怎么改");
md.push("");
md.push("- 想**改文案**：动「名称」列即可。");
md.push("- 想**改顺序**：整行上下移动（同一个小节内）。");
md.push("- 想**挪到别的分区**：把行挪到目标分区表格里，并把「设置键」列整行带过去。");
md.push("- 想**删掉某项**：整行删掉，我会连同设置键一起移除（旧配置里的值会保留但不再使用）。");
md.push("- 想**改类型**（开关↔下拉等）：把「类型」列改掉，并在「备注」里写清选项，我按新的写。");
md.push("- **设置键**（`key`）是写入 data.json 的字段名，尽量别改名——改了等于重置用户的配置。");
md.push("- 分组子标题（表格上方的 `###`）可以改名、可以合并。");
md.push("");
md.push("## 分区总览");
md.push("");
md.push("| 分区 id | 名称 | 设置项数 |");
md.push("|---|---|---|");
for (const [sid, list] of bySection) md.push(`| \`${sid}\` | ${SECTION_NAMES[sid] || sid} | ${list.length} |`);
md.push("");

for (const [sid, list] of bySection) {
  md.push(`## ${SECTION_NAMES[sid] || sid}（\`${sid}\`）`);
  md.push("");
  let lastSub = null;
  for (const it of list) {
    if (it.sub !== lastSub) {
      md.push("");
      md.push(`### ${it.sub || "（未分组）"}`);
      md.push("");
      md.push("| 名称 | 类型 | 设置键 | 默认值 | 代码 |");
      md.push("|---|---|---|---|---|");
      lastSub = it.sub;
    }
    const def = it.key && defaults[it.key] !== undefined ? String(defaults[it.key]).replace(/\|/g, "\\|").slice(0, 40) : "";
    const keyCell = it.key ? `\`${it.key}\`` : "—";
    md.push(`| ${it.name || "（未命名）"} | ${KIND_LABEL[it.kind] || it.kind} | ${keyCell} | ${def} | src/main.js:${it.line} |`);
    if (it.options.length) {
      md.push("");
      md.push(`  选项：${it.options.map(([v, l]) => `\`${v}\`=${l}`).join(" · ")}`);
      md.push("");
    }
  }
  md.push("");
}

writeFileSync(OUT, md.join("\n"), "utf8");
console.log(`已生成 ${OUT}：${items.length} 个设置项，${bySection.size} 个分区`);
for (const [sid, list] of bySection) console.log(`  ${sid}: ${list.length}`);
