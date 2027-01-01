/**
 * whisper.cpp 本地引擎的纯函数库（被 src/asr.js 与设置页复用，可离线单测）。
 * 只做配置校验、语言归一化、Metal 可用性判断、CLI 参数与 whisper-cli JSON 适配；
 * 真正的进程调度在 whisper_cpp_engine.py。
 */
"use strict";

const WHISPER_CPP_ENGINE = "whisper.cpp";
const WHISPER_CPP_DEFAULT_EXE = "whisper-cli";
const WHISPER_CPP_DEFAULT_LANGS = [
  ["", "自动检测"],
  ["zh", "中文"],
  ["en", "英文"],
  ["ja", "日语"],
  ["ko", "韩语"],
  ["es", "西班牙语"],
  ["fr", "法语"],
  ["de", "德语"],
  ["ru", "俄语"],
];

/** 用户选择的本地引擎：默认仍是 faster-whisper（不影响老用户）。 */
function whisperCppEngine(settings) {
  return settings && settings.localWhisperEngine === WHISPER_CPP_ENGINE ? WHISPER_CPP_ENGINE : "faster-whisper";
}

function trimPath(value) {
  return String(value == null ? "" : value).trim().replace(/^["']|["']$/g, "");
}

/** 选择 whisper.cpp 时真正生效的程序路径；未填则用 PATH 里的 whisper-cli。 */
function whisperCppExe(settings) {
  return trimPath(settings && settings.whisperCppExe) || WHISPER_CPP_DEFAULT_EXE;
}

function whisperCppModel(settings) {
  return trimPath(settings && settings.whisperCppModel);
}

/** 语言归一化：空 / auto / automatic / 中文「自动检测」都视为自动检测（whisper.cpp 写 auto）。 */
function whisperCppLang(settings) {
  const raw = String(settings && settings.whisperCppLanguage || "").trim().toLowerCase();
  if (!raw || raw === "auto" || raw === "automatic" || raw === "自动检测" || raw === "自动") return "";
  return raw;
}

/** Metal 只对 Apple Silicon 的 macOS 构建有意义；其它平台不展示也不传递。 */
function whisperCppMetalSupported(platform, machine) {
  const p = String(platform || "").toLowerCase();
  const m = String(machine || "").toLowerCase();
  return p === "darwin" && (m === "arm64" || m === "aarch64");
}

function whisperCppMetalWanted(settings) {
  return !!(settings && settings.whisperCppMetal === true);
}

/** 模型文件名要像 GGML/ggml 权重，避免把 faster-whisper 的 model.bin 目录混当 GGML 模型。 */
function whisperCppModelLooksValid(path) {
  const p = trimPath(path);
  if (!p) return false;
  const base = p.replace(/\\/g, "/").split("/").pop().toLowerCase();
  return /^ggml.*\.bin$/.test(base) || base.endsWith(".gguf") || (base.endsWith(".bin") && base.includes("whisper"));
}

/** 把 whisper-cli 解析后的结果转成与 faster-whisper 相同的统一返回结构（喂养 finishAsrPayload）。 */
function whisperCppNormalizeResponse(parsed, extra = {}) {
  const out = {
    ok: true,
    segments: Array.isArray(parsed && parsed.segments) ? parsed.segments : [],
    language: String((parsed && parsed.language) || ""),
    duration: Number(parsed && parsed.duration) || 0,
    engine: WHISPER_CPP_ENGINE,
    model: trimPath(extra.model) || "",
    device: extra.device || "cpu",
    vad: false,
    prompt: !!extra.prompt,
  };
  out.count = out.segments.length;
  out.lowconf = out.segments.filter((s) => Number(s[2]) === 1).length;
  return out;
}

/** 从 whisper_cpp_engine.py --transcribe / --detect-language 的 stdout 末尾取 JSON 行。 */
function whisperCppParseJson(stdout) {
  const lines = String(stdout || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]); } catch (e) { /* try previous line */ }
  }
  return null;
}

module.exports = {
  WHISPER_CPP_ENGINE,
  WHISPER_CPP_DEFAULT_EXE,
  WHISPER_CPP_DEFAULT_LANGS,
  whisperCppEngine,
  trimPath,
  whisperCppExe,
  whisperCppModel,
  whisperCppLang,
  whisperCppMetalSupported,
  whisperCppMetalWanted,
  whisperCppModelLooksValid,
  whisperCppNormalizeResponse,
  whisperCppParseJson,
};
