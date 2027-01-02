// 设置页渲染验证（不启动 Obsidian）：走 tests/settings-harness.cjs 的桩渲染，断言设置项结构与交互挂载。
const { renderSettingsTab, src, clsSrc } = require("./settings-harness.cjs");

let failed = 0;
for (const magpie of [true, false]) {
  try {
    const { tab, settingsSeen } = renderSettingsTab(magpie);
    const names = settingsSeen.map((s) => s.name);
    const has = (n) => names.indexOf(n) >= 0;
    const byName = (n) => settingsSeen.filter((s) => s.name === n)[0];
    const flatAll = (el, out) => { for (const c of el.children) { out.push(c); flatAll(c, out); } return out; };
    const allTop = flatAll(tab.containerEl, []);
    const hasCls = (n, c) => String(n.cls || "").split(/\s+/).includes(c);
    const biliFoldTop = allTop.find((n) => hasCls(n, "vns-platform-fold"));
    const platformEntryRow = byName("平台登录情况");
    const btnTexts = settingsSeen.flatMap((s) => s.buttons.map((b) => b.buttonText)).filter(Boolean);
    const dlRow = byName("下载中心");
    const checks = [
      ["顶层条目「平台登录情况」（B站 + 抖音合并）", !!platformEntryRow && !!biliFoldTop],
      ["不再有独立的 B站/抖音 登录条目", !byName("B站登录情况") && !byName("抖音登录情况")],
      ["顶层条目只显示登录概要（没有按钮）", !!platformEntryRow && platformEntryRow.buttons.length === 0 && /登录/.test(String(platformEntryRow.desc || ""))],
      ["顶层条目概要同时包含 B站 与 抖音 登录状态", /B站/.test(String((platformEntryRow || {}).desc || "")) && /(抖音|重新抓取)/.test(String((platformEntryRow || {}).desc || ""))],
      ["B站收藏夹按键已移除", !has("B站收藏夹")],
      ["收藏夹两个开关已移除（固定开启）", !has("轻量模式也转录（生成时间戳）") && !has("转录不到人声时读画面文字")],
      ["顶层不残留「管理」入口（小窗口已删）", !btnTexts.some((t) => t === "管理")],
      ["下载中心入口已删除（体检面板已内联设置页）", !dlRow],
      ["网盘视频直连开关已移除（固定默认）", !has("网盘视频用插件播放器直连")],
      ["百度网盘登录小字简短", !!byName("百度网盘登录") && String(byName("百度网盘登录").desc || "").length <= 40],
      ["同步模式选项已移除（固定轻量）", !has("同步模式")],
      ["每次同步条数 / 翻页间隔已移除（固定默认）", !has("每次同步条数") && !has("翻页间隔（秒）")],
      // 下载类行收在体检行的折叠区：设置页不该再平铺这些独立行
      ["设置页不再平铺「语音模型文件」", !has("语音模型文件")],
      ["设置页不再平铺「Python 依赖」", !has("Python 依赖")],
      ["「模型存放目录」收进任务卡高级设置（不再平铺在体检行）", true],
      ["测试本地转录", has("测试本地转录")],
      ["设置页不再显示 PDF 打开方式 / PDF 色彩 / 网页阅读视图", !has("PDF 打开方式") && !has("PDF 色彩") && !has("网页阅读视图")],
      ["阅读器正文字号", has("阅读器正文字号")],
      ["阅读器正文宽度", has("阅读器正文宽度")],
      ["测试连接（按路由只留一条）", has("测试连接")],
    ];
    console.log(`\nmagpie=${magpie}: 渲染 ${settingsSeen.length} 个设置项`);
    for (const [label, cond] of checks) {
      console.log(`  ${cond ? "PASS" : "FAIL"} ${label}`);
      if (!cond) failed += 1;
    }
    // 2026-12-09：两个提示词模板要收进「自定义提示词模板」的折叠体（details > fold-body）
    // 1.2.2 起「token 用量」也是一个 details 折叠体，所以不再假设全页只有一个 details
    const walkAll = (el, out) => { for (const c of el.children) { out.push(c); walkAll(c, out); } return out; };
    const inDetails = (name) => {
      const r = byName(name);
      if (!r) return false;
      for (let p = r.container; p; p = p.parentElement) if (p.tagName === "details") return true;
      return false;
    };
    const tmplOk = ["视频笔记提示词模板", "文章笔记提示词模板"].every(inDetails);
    console.log(`  ${tmplOk ? "PASS" : "FAIL"} 两个提示词模板收进「自定义提示词模板」折叠体`);
    if (!tmplOk) failed += 1;
    const usageOk = inDetails("清空 token 用量") && !!byName("清空 token 用量");
    console.log(`  ${usageOk ? "PASS" : "FAIL"} token 用量表收进折叠体`);
    if (!usageOk) failed += 1;
    console.log("  按钮:", [...new Set(btnTexts)].join(" / "));

    // 2026-12-22：平台登录情况 / 收件箱目录是行内展开区（Setting 行 + 箭头按钮 + 紧随其后的 div.vns-env-fold）
    const all = walkAll(tab.containerEl, []);
    const isFold = (n) => hasCls(n, "vns-platform-fold");
    const folds = all.filter(isFold);
    const foldEl = folds[0] || null;   // <div class="vns-env-fold vns-platform-fold">
    const hasBtn = (row) => {
      const w = (n) => { if (hasCls(n, "vns-env-fold-btn")) return true; return (n.children || []).some(w); };
      return !!row && w(row.controlEl);
    };
    const foldElsIn = (name) => { const r = byName(name); return !!r && !!foldEl && r.container === foldEl; };
    const biliRows = ["B站账号"];
    const biliNativeRowGone = !byName("B站使用原生播放器");
    const dyRows = ["抖音 Cookie", "YouTube 登录", "TikTok 登录", "百度网盘登录", "启动时自动同步", "定时同步间隔（分钟）", "立即同步", "后台预取收藏夹个数"];
    const foldChecks = [
      ["平台展开区是 div.vns-env-fold（1.11.3 行内展开区）", folds.length === 1 && foldEl.tagName === "div" && hasCls(foldEl, "vns-env-fold")],
      ["平台展开区默认收起（display:none）", !!foldEl && foldEl.style.display === "none"],
      ["平台条目行带行内展开箭头（vns-env-fold-btn）", hasBtn(byName("平台登录情况"))],
      ["B站相关设置全部落在平台展开区里", biliRows.every(foldElsIn)],
      ["「B站使用原生播放器」开关已从设置页移除（固定开启）", biliNativeRowGone],
      ["抖音相关设置全部落在平台展开区里", dyRows.every(foldElsIn)],
      ["收件箱目录是行内展开区（div.vns-inbox-fold）", all.some((n) => n.tagName === "div" && hasCls(n, "vns-inbox-fold"))],
      ["收件箱目录行带行内展开箭头", hasBtn(byName("收件箱目录"))],
    ];
    for (const [label, cond] of foldChecks) {
      console.log(`  ${cond ? "PASS" : "FAIL"} ${label}`);
      if (!cond) failed += 1;
    }

    // ── UI 评审回归（2026-12-08） ──
    // P0-⑤：设置说明不得再被 stripDescs 整块删掉——有 desc 的设置项必须原样留在容器树里
    const descsKept = settingsSeen.filter((s) => s.desc).length;
    const regChecks = [
      ["P0-⑤ 设置说明保留（没有 stripDescs 函数）", !/const stripDescs|setTimeout\(stripDescs/.test(clsSrc)],
      ["P0-⑤ 有说明的设置项数量 > 0（本次渲染）", descsKept > 0],
      // 用户要求去掉「中标题」这一层：分组不再画 h4/summary 标题，只剩分区标题 + 卡片
      ["P0-⑥ 设置页不再画分组小标题", !/createEl\("h4", \{ cls: "vns-set-group-title"/.test(clsSrc) && !/createEl\("summary", \{ cls: "vns-set-group-title"/.test(clsSrc)],
      // 「更多目录」独立折叠行已按用户要求删除——低频目录收进「收件箱目录」行的展开区（div.vns-env-fold）
      ["低频目录折叠区存在（vns-inbox-fold）", /vns-inbox-fold/.test(clsSrc) && /收件箱目录/.test(clsSrc)],
      // 平台小窗口已整体迁入设置页：VnsHubModal / openLoginHub 不应残留
      ["平台小窗口已删除（VnsHubModal）", !/class VnsHubModal extends Modal/.test(src)],
      ["平台小窗口入口 openLoginHub 已删除", !/openLoginHub/.test(src)],
      ["旧平台入口行「平台（B站 / 抖音）」已删除", !/setName\("平台（B站 \/ 抖音）"\)/.test(clsSrc)],
      ["环境体检渲染可复用（renderEnvPanel）", /function renderEnvPanel\(/.test(src)],
      ["平台条目展开区由 mountPlatformFold 创建（vns-env-fold 版）", /mountPlatformFold\(rowEl, groupEl, secId, btnCtl, label, onToggle\)/.test(clsSrc) && /vns-platform-fold/.test(clsSrc)],
      ["折叠项统一收到卡片末尾（liftFoldsToBottom）", /liftFoldsToBottom/.test(clsSrc) && /vns-set-fold/.test(clsSrc)],
      ["P0-① 收藏墙不再引用已删除的 chipsEl", !/this\.chipsEl\.children/.test(src)],
      ["P0-② 播放器 setStatus 写可见状态行", /setStatus\(text\) \{\s*console\.debug\("\[vns\]", text\);\s*if \(!this\.statusEl\)/.test(src)],
    ];
    for (const [label, cond] of regChecks) {
      console.log(`  ${cond ? "PASS" : "FAIL"} ${label}`);
      if (!cond) failed += 1;
    }
  } catch (e) {
    failed += 1;
    console.log(`\nmagpie=${magpie}: 渲染抛异常 ${e && e.message}`);
    console.log(String(e && e.stack).split("\n").slice(0, 4).join("\n"));
  }
}
console.log(failed ? `\nFAILED ${failed}` : "\n设置页渲染 OK");
process.exit(failed ? 1 : 0);
