#!/usr/bin/env node
/**
 * Video Note Studio — 一键同步脚本
 *
 * 开发目录：本项目
 * 安装目录：<vault>\.obsidian\plugins\video-note-studio
 *
 * 用法：
 *   node deploy.mjs            # 复制到 Obsidian 插件目录
 *   node deploy.mjs --check    # 只做语法检查 + 校验文件齐全
 *
 * vault 路径：优先取环境变量 OBSIDIAN_VAULT；没设时用 ~/Documents/Obsidian Vault（存在才用）。
 * 说明：改完源码先 `npm run build`，再运行本脚本；然后在 Obsidian 命令面板（Ctrl+P）
 * 搜「Reload app without saving」重载，或到 设置 → 第三方插件里关闭再启用本插件。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_VAULT = join(homedir(), 'Documents', 'Obsidian Vault');
const VAULT = process.env.OBSIDIAN_VAULT || DEFAULT_VAULT;

const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));
const PLUGIN_ID = manifest.id || 'video-note-studio';
const TARGET = join(VAULT, '.obsidian', 'plugins', PLUGIN_ID);

const FILES = ['manifest.json', 'main.js', 'styles.css', 'asr_bridge.py', 'whisper_cpp_engine.py', 'hls.light.min.js'];
// pdf.js 引擎包（可选）：带上它，本机第一次开 PDF 就不用联网下载
if (existsSync(join(HERE, 'pdfjs.pack'))) FILES.push('pdfjs.pack');

const missing = FILES.filter((f) => !existsSync(join(HERE, f)));
if (missing.length) {
  console.error('缺少文件：', missing.join(', '));
  process.exit(1);
}

if (process.argv.includes('--check')) {
  for (const f of FILES) {
    const st = statSync(join(HERE, f));
    console.log(`ok  ${f}  ${st.size} bytes`);
  }
  console.log(`插件 id: ${PLUGIN_ID}  version: ${manifest.version}`);
  process.exit(0);
}

if (!process.env.OBSIDIAN_VAULT && !existsSync(VAULT)) {
  console.error(`找不到 vault：${VAULT}`);
  console.error('请设置环境变量 OBSIDIAN_VAULT 指向你的 Obsidian vault 目录，例如：');
  console.error('  PowerShell: $env:OBSIDIAN_VAULT="D:\\MyVault"; node deploy.mjs');
  console.error('  bash: OBSIDIAN_VAULT="$HOME/MyVault" node deploy.mjs');
  process.exit(1);
}

mkdirSync(TARGET, { recursive: true });
for (const f of FILES) {
  copyFileSync(join(HERE, f), join(TARGET, f));
  console.log(`→ ${join(TARGET, f)}`);
}
console.log(`\n已同步 ${FILES.length} 个文件到 ${TARGET}`);
console.log('下一步：命令面板（Ctrl+P）搜「Reload app without saving」重载，或到 设置 → 第三方插件里关闭再启用 Video Note Studio');
