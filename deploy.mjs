#!/usr/bin/env node
/**
 * Video Note Studio 鈥斺€?涓€閿悓姝ヨ剼鏈?
 *
 * 寮€鍙戠洰褰曪細D:\video note studio
 * 瀹夎鐩綍锛?vault>\.obsidian\plugins\video-note-studio
 *
 * 鐢ㄦ硶锛?
 *   node deploy.mjs            # 澶嶅埗鍒?Obsidian 鎻掍欢鐩綍
 *   node deploy.mjs --check    # 鍙仛璇硶妫€鏌?+ 鏍￠獙鏂囦欢榻愬叏
 *
 * 璇存槑锛氭湰鎻掍欢娌℃湁鏋勫缓姝ラ锛宮ain.js 灏辨槸浜х墿锛涙敼瀹?main.js 鍚庤繍琛屾湰鑴氭湰锛?
 * 鍐嶅湪 Obsidian 鍛戒护闈㈡澘锛圕trl+P锛夋悳銆孯eload app without saving銆嶉噸杞斤紝
 * 鎴栧埌 璁剧疆 鈫?绗笁鏂规彃浠?閲屽叧闂啀鍚敤鏈彃浠躲€?
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const VAULT = process.env.OBSIDIAN_VAULT || 'C:\\Users\\Administrator\\Documents\\Obsidian Vault';

const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));
const PLUGIN_ID = manifest.id || 'video-note-studio';
const TARGET = join(VAULT, '.obsidian', 'plugins', PLUGIN_ID);

const FILES = ['manifest.json', 'main.js', 'styles.css', 'asr_bridge.py', 'hls.light.min.js'];
// pdf.js 寮曟搸鍖咃紙鍙€夛級锛氬甫涓婂畠锛屾湰鏈虹涓€娆″紑 PDF 灏变笉鐢ㄨ仈缃戜笅杞?
if (existsSync(join(HERE, 'pdfjs.pack'))) FILES.push('pdfjs.pack');

const missing = FILES.filter((f) => !existsSync(join(HERE, f)));
if (missing.length) {
  console.error('缂哄皯鏂囦欢锛?, missing.join(', '));
  process.exit(1);
}

if (process.argv.includes('--check')) {
  for (const f of FILES) {
    const st = statSync(join(HERE, f));
    console.log(`ok  ${f}  ${st.size} bytes`);
  }
  console.log(`鎻掍欢 id: ${PLUGIN_ID}  version: ${manifest.version}`);
  process.exit(0);
}

mkdirSync(TARGET, { recursive: true });
for (const f of FILES) {
  copyFileSync(join(HERE, f), join(TARGET, f));
  console.log(`鈫?${join(TARGET, f)}`);
}
console.log(`\n宸插悓姝?${FILES.length} 涓枃浠跺埌 ${TARGET}`);
console.log('涓嬩竴姝ワ細鍛戒护闈㈡澘锛圕trl+P锛夋悳銆孯eload app without saving銆嶉噸杞斤紝鎴栧埌 璁剧疆 鈫?绗笁鏂规彃浠堕噷鍏抽棴鍐嶅惎鐢?Video Note Studio');
