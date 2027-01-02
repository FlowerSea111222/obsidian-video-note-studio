/* 共享依赖：必须排在所有模块最前（模块里的 `class X extends Modal` 在加载时就要用到这些绑定） */
const obsidian = require("obsidian");
const { createDiv } = obsidian;
const {
  Plugin, ItemView, WorkspaceLeaf, Notice, PluginSettingTab, Setting, Modal,
  getFrontMatterInfo, parseYaml,
  FuzzySuggestModal, TFile, TFolder, TAbstractFile, normalizePath, requestUrl, MarkdownRenderer, setIcon, setTooltip, Menu, Platform,
} = obsidian;

let cp = null;
try { cp = require("child_process"); } catch (e) { cp = null; }

// Node 内置模块统一在顶部引入一次（原实现里散落着 70 多处 require("fs"/"path"/"os")，
// 每次调用都要走一遍模块解析；桌面端一定存在，移动端拿不到时降级成 null，由调用方兜底）
const nodeFs = (() => { try { return require("fs"); } catch (e) { return null; } })();
const nodePath = (() => { try { return require("path"); } catch (e) { return null; } })();
const nodeOs = (() => { try { return require("os"); } catch (e) { return null; } })();
// 诊断日志：接管 console.* 里带 [vns] 的记录，设置页「诊断」能看到
const vnsLog = require("./log.js");

/* ---------------- 通知口径（1.9.1） ----------------
 * 一句话能在通知条里看完；超长的那部分（路径、操作指引）进诊断日志，避免一次失败糊一大片。
 * 所有提示统一走 vnsNotice()，以后新写的也自动遵守。 */

/** 纯函数：把一段提示拆成「通知条上的短句」+「进日志的全文」 */
/** 纯函数：这张图要不要送去 OCR（批量识别按扩展名挑） */
function isOcrImageName(name) {
  return /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(name || ""));
}

function noticeHead(msg) {
  const text = String(msg === undefined || msg === null ? "" : msg);
  if (text.length <= 60) return { head: text, rest: "" };
  // 优先切在第一句话的句号/问号/感叹号/换行处；切不出来就按 58 字硬切
  const first = (text.split(/[。！？\n]/)[0] || "").trim().slice(0, 58) || text.slice(0, 58);
  return { head: first, rest: text.length > first.length ? text : "" };
}

function vnsNotice(msg, ms) {
  const { head, rest } = noticeHead(msg);
  try { if (rest) vnsLog("通知详情：" + String(msg)); } catch (e) { /* 日志失败不影响通知 */ }
  return new Notice(rest ? head + "（详情见诊断日志）" : head, ms);
}
// 纯文本工具（切片、时间格式化、文件名清洗）：已拆到 lib/text.js，行为不变
const {
  pad2, splitSummary, splitSections, fmtTime, slug, fmValue,
  dedupeSubtitleRows, cleanSubtitleLine, headingOf, favCapHint,
} = require("./lib/text.js");
// 正文抽取 / HTML 解码 / 实体转义（从 10-utils、11-utils-small 抽出，纳入 tsc）：lib/html-text.js
const {
  decodeEnt, htmlToText, extractArticleMeta, extractMainText, absUrl, extractMainHtml,
  escapeHtml, escapeHtmlText, MAIN_SELECTORS, JUNK_SELECTOR,
} = require("./lib/html-text.js");
// 平台链接识别 / 归一化 / 网盘与外链：lib/links.js
const {
  extractUrl, platformOf, detectLink, netdiskSite, netdiskShare, youtubePlaylistFromText,
  embedFor, tsLink, seekUrl, mimeForPath, douyinTitleFromDesc, douyinIdOf, rewriteHlsPlaylist, safeExternalUrl, isRealPlayUrl,
} = require("./lib/links.js");
// 术语表纠错：lib/glossary.js
const { glossaryTerms, editDistance, isAdjacentSwap, fitGlossary, correctTranscriptTerms } = require("./lib/glossary.js");
// 喂给模型的素材预算与挑选：lib/material.js
const {
  noteMaxTokens, materialBlocks, scoreMaterialBlock, pickStructuredBlocks, pickUniformBlocks,
  collapseRepeats, budgetMaterial, noteTemperature, cheapModel,
} = require("./lib/material.js");
// 收藏列表与笔记面板解析：lib/favs.js
const {
  filterFavItems, pickNoteSection, parseStampRows, panelDataFromNote, favCountLabel,
  panelPruneCount, pruneFavCacheSources, transcriptSearchParts, transcriptRowAt,
} = require("./lib/favs.js");
// 播放器进度 / 倍速 / 音量显示：lib/progress.js
const {
  progressLabel, progressPercent, clockLabel, seekPercent, qualityItemText, progressSeed, progressView,
  progressReset, playerMsgText, PLAY_RATES, nextPlayRate, rateText, clampVolume, clampSeek, muteIconName,
} = require("./lib/progress.js");
// 笔记自动标签（模型「## 标签」小节的清洗；不再生成平台标签）：纯函数，见 lib/tags.js
const { normalizeTags } = require("./lib/tags.js");
// 知识库检索（切词 / 切块 / 排序 / 摘要高亮）：纯函数，见 lib/kb.js
const {
  KB_INDEX_V, KB_CHUNK_CHARS, KB_TRANSCRIPT_CHARS,
  kbPlatformLabel, kbShortPath, kbFormatStamp, kbTokens, kbChunkMarkdown,
  kbChunkTranscript, kbFindMarks, kbSnippet, kbFlattenIndex, kbIndexStats, kbRankChunks,
  kbTextHash, kbVecEncode, kbVecDecode, kbCosine, kbSemanticRank, kbHybridMerge, kbPruneVectorItems,
  kbTermsForQuery, kbPrepareChunks, kbBuildPosting, kbRankFromPostings, kbRankPrepared, kbFolderList, kbPathAllowed,
} = require("./lib/kb.js");
// 概念词条 / 知识图谱（1.9.22）：从笔记「关键概念」抽词条并汇总，见 lib/concepts.js
const { conceptNormKey, conceptSafeName, conceptCleanTerm, parseConceptLine, extractConcepts, conceptNoteMarkdown, conceptIndexMarkdown } = require("./lib/concepts.js");
// 跨收藏夹统一队列 / 目录监听纯函数（1.9.22），见 lib/queue.js、lib/watch.js
const { QUEUE_DELAY_SEC, QUEUE_BILI_DELAY_SEC, SUBTITLE_GEN_ENABLED, queueDelayMs, queueKey, queueNormalizeState, queueStats, queueResumable, queueRetryable, queueJitterDelay } = require("./lib/queue.js");
const { WATCH_DEFAULT_EXTS, WATCH_MEDIA_RE, WATCH_RETRY_BACKOFF_MS, WATCH_MAX_FAILS, watchExtRe, watchMediaName, watchFileSig, watchRetryPlan, watchPickNew, watchPruneState } = require("./lib/watch.js");
// 云端语音识别（issue #14）：硅基流动 / 豆包极速版的协议、错误分类与静音切块纯函数，见 lib/cloud-asr.js
const whisperCppLib = require("./lib/whisper-cpp.js");
const {
  WHISPER_CPP_ENGINE, WHISPER_CPP_DEFAULT_EXE, WHISPER_CPP_DEFAULT_LANGS,
  whisperCppEngine, whisperCppExe, whisperCppModel, whisperCppLang, whisperCppMetalSupported, whisperCppMetalWanted, whisperCppModelLooksValid, whisperCppFindLocalModels, whisperCppResolveExePath, whisperCppNormalizeResponse, whisperCppParseJson
} = whisperCppLib;
const cloudAsrLib = require("./lib/cloud-asr.js");
const {
  CLOUD_ASR_ENGINES, CLOUD_ASR_PROVIDERS, CLOUD_ASR_DEFAULTS, CLOUD_ASR_SECRET_FIELDS,
  CLOUD_ASR_SILICONFLOW_MODELS, CLOUD_DOUBAO_FLASH_MODEL, CLOUD_DOUBAO_RESOURCE_ID, CLOUD_DOUBAO_OK, CLOUD_DOUBAO_SILENT,
  CLOUD_ASR_MAX_BODY_BYTES, CLOUD_ASR_DOUBAO_MAX_SEC, CLOUD_ASR_DOUBAO_CHUNK_SEC,
  CLOUD_ASR_SILICONFLOW_CHUNK_SEC, CLOUD_ASR_SILICONFLOW_MAX_SEC, CLOUD_ASR_CONCURRENCY, CLOUD_ASR_RETRIES,
  cloudAsrError, cloudAsrErrorText, cloudAsrTrimBase, cloudAsrConfig, cloudAsrProviderLabel, cloudAsrShouldUse, cloudAsrUnavailableMessage, cloudAsrReady,
  cloudAsrGuide, cloudAsrMessageOf, cloudAsrClassifyHttp, cloudAsrErrorLabel, cloudAsrHttpError, cloudAsrNetworkError,
  cloudAsrSiliconflowBody, cloudAsrDoubaoBody, cloudAsrDoubaoUrl, cloudAsrDoubaoHeaders, cloudAsrParseJson, cloudAsrHeader,
  cloudAsrTidyText, cloudAsrNormalizeSegments, cloudAsrParseSiliconflow, cloudAsrParseDoubao, cloudAsrClassifyDoubaoCode,
  cloudAsrPlanChunks, cloudAsrParseSilences, cloudAsrSplitSentences, cloudAsrDistributeText, cloudAsrShiftSegments, cloudAsrMapLimit,
} = cloudAsrLib;
const cloudLiveLib = require("./lib/cloud-live-models.js");
const { CLOUD_LIVE_PROBABLE, cloudLiveModels, cloudProbeLiveModels } = cloudLiveLib;
const localCatalogLib = require("./lib/local-model-catalog.js");
const {
  LOCAL_MODEL_CATALOG_BUILTIN, localCatalogMerge, localCatalogTask, localModelHardwareLabel, localModelRecommend,
  localModelExplicit, localModelUpdateNotice, localModelLanguageHint, localModelHardwareFromProbes, localModelSafeDownload, localModelValidDownload, localModelIntegrity,
  LOCAL_RESOURCE_EXTS,
} = localCatalogLib;
const modelCatalogLib = require("./lib/model-catalog.js");
const {
  MODEL_TASKS, MODEL_TASK_LABELS, MODEL_SETTING_KEY, MODEL_AUTO_VALUE, MODEL_CATALOG_BUILTIN,
  catalogPick, catalogMerge, catalogUsableModels, catalogNormalizeLivePayload, catalogLiveOptions, resolveEffectiveModel, catalogModelService, resolveSiliconflowAsrModel,
} = modelCatalogLib;
/** 往系统临时目录写诊断 JSON（原实现里这段模板重复了 20 多次） */
