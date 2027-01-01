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

/**
 * 本地 GGML / whisper.cpp 模型自动检索（只读，不下载）。
 * 优先看插件自己的目录 ~/.vns/whisper-cpp/models、~/.vns/models 与「模型存放目录」，
 * 再扫常见安装位置；每个目录最多两三层，跳过 .git / node_modules 等无关目录。
 * 返回按「与当前 faster-whisper 模型名匹配 → 体积贴近 small → 路径更短」排序的实际路径列表。
 */
function whisperCppFindLocalModels(options = {}) {
  const fs = options.fs;
  const path = options.path;
  const home = trimPath(options.home);
  if (!fs || !path || !home) return [];
  const env = options.env || {};
  const platform = String(options.platform || "").toLowerCase();
  const roots = [];
  const push = (p) => { const v = trimPath(p); if (v && !roots.includes(v)) roots.push(v); };
  // 插件自己下载的位置最优先（用户当初就是下到这里的）
  push(path.join(home, ".vns", "whisper-cpp", "models"));
  push(path.join(home, ".vns", "whisper-cpp"));
  push(path.join(home, ".vns", "models"));
  if (options.modelDir) push(options.modelDir);
  if (env.WHISPER_MODEL_DIR) push(env.WHISPER_MODEL_DIR);
  if (env.WHISPER_CPP_MODEL_DIR) push(env.WHISPER_CPP_MODEL_DIR);
  push(path.join(home, "whisper.cpp", "models"));
  push(path.join(home, "whisper.cpp"));
  push(path.join(home, "whisper-cpp", "models"));
  push(path.join(home, "models", "whisper.cpp"));
  if (platform === "darwin") {
    push("/opt/homebrew/share/whisper-cpp/models");
    push("/usr/local/share/whisper-cpp/models");
    push("/usr/local/var/whisper-cpp/models");
  } else if (platform === "linux") {
    push("/usr/share/whisper.cpp/models");
    push("/usr/local/share/whisper.cpp/models");
    push(path.join(home, ".local", "share", "whisper.cpp", "models"));
  }
  push(path.join(home, "Downloads"));
  push(path.join(home, "Desktop"));
  push(path.join(home, "Documents"));
  push(options.cwd);
  const maxDepth = Number.isFinite(Number(options.maxDepth)) ? Math.max(0, Number(options.maxDepth)) : 3;
  const maxDirs = Number.isFinite(Number(options.maxDirs)) ? Math.max(1, Number(options.maxDirs)) : 240;
  const skipDir = /^(\.git|\.hg|\.svn|node_modules|\.cache|AppData|Library|Windows|Program Files(.*)|System Volume Information|\.Trash|\.Trash-1000|__pycache__|\.venv|venv)$/i;
  const seenDirs = new Set();
  const found = [];
  const seenFiles = new Set();
  let visited = 0;
  const wanted = trimPath(options.preferModel); // 例如 "small" / "medium"
  const walk = (dir, depth, rootRank) => {
    if (visited >= maxDirs || depth > maxDepth) return;
    let real;
    try { real = path.resolve(dir); } catch (e) { return; }
    if (seenDirs.has(real)) return;
    seenDirs.add(real);
    let entries;
    try { entries = fs.readdirSync(real, { withFileTypes: true }); } catch (e) { return; }
    visited++;
    for (const ent of entries) {
      const name = String(ent && ent.name || "");
      if (!name) continue;
      const full = path.join(real, name);
      let isDir = !!(ent && ent.isDirectory && ent.isDirectory());
      let isFile = !!(ent && ent.isFile && ent.isFile());
      if (!isDir && !isFile && ent && ent.isSymbolicLink && ent.isSymbolicLink()) {
        try { const st = fs.statSync(full); isDir = st.isDirectory(); isFile = st.isFile(); } catch (e) { continue; }
      }
      if (isDir) { if (!skipDir.test(name)) walk(full, depth + 1, rootRank); continue; }
      if (!isFile || !whisperCppModelLooksValid(name)) continue;
      if (seenFiles.has(full)) continue;
      let size;
      try { size = fs.statSync(full).size; } catch (e) { continue; }
      if (size < 1024 * 1024) continue; // 空壳/下载失败残留不算模型
      seenFiles.add(full);
      found.push({ path: full, name, size, dir: real, rootRank });
    }
  };
  for (let i = 0; i < roots.length; i++) walk(roots[i], 0, i);
  const baseScore = (f) => {
    const low = f.name.toLowerCase();
    if (wanted && low.includes(wanted.toLowerCase())) return 0;
    if (low.includes("ggml-small")) return 1;
    if (low.includes("ggml-base")) return 2;
    if (low.includes("ggml-large")) return 3;
    if (low.includes("ggml-medium")) return 4;
    if (low.includes("ggml-tiny")) return 5;
    return 6;
  };
  found.sort((a, b) => (baseScore(a) - baseScore(b)) || (a.rootRank - b.rootRank) || (a.path.length - b.path.length));
  return found.map((f) => f.path);
}

/** 从 whisper_cpp_engine.py --transcribe / --detect-language 的 stdout 末尾取 JSON 行。 */
function whisperCppParseJson(stdout) {
  const lines = String(stdout || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]); } catch (e) { /* try previous line */ }
  }
  return null;
}

/**
 * 把用户填写的程序路径规范化成可直接交给子进程的路径（纯函数，不访问文件系统）。
 * - 留空或只写 whisper-cli / whisper-cli.exe：默认用 PATH；
 * - 相对路径（带目录，如 ./bin/whisper-cli 或 tools\whisper-cli.exe）：按 cwd 解析；
 * - 绝对路径或裸命令名：原样返回。
 */
function whisperCppResolveExePath(input, options = {}) {
  const raw = trimPath(input);
  const cwd = trimPath(options.cwd);
  const osPath = options.path;
  const pathApi = options.pathApi;
  if (!raw) return options.defaultExe || WHISPER_CPP_DEFAULT_EXE;
  const hasSep = /[\\/]/.test(raw);
  const abs = (pathApi && typeof pathApi.isAbsolute === "function") ? pathApi.isAbsolute(raw) : (osPath && typeof osPath.isAbsolute === "function" ? osPath.isAbsolute(raw) : /^([a-zA-Z]:[\\/]|\\|\/)/.test(raw));
  if (abs) return raw;
  if (!hasSep) return raw;
  if (cwd && pathApi && typeof pathApi.resolve === "function") return pathApi.resolve(cwd, raw);
  if (cwd && osPath && typeof osPath.resolve === "function") return osPath.resolve(cwd, raw);
  const rel = raw.replace(/^\.[\\/]/, "").split(/[\\/]+/).filter(Boolean).join("/");
  return cwd ? cwd.replace(/[\\/]+$/, "") + "/" + rel : rel;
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
  whisperCppFindLocalModels,
  whisperCppResolveExePath,
  whisperCppNormalizeResponse,
  whisperCppParseJson,
};
