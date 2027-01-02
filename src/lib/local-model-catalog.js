/* 本地模型目录 v1：可更新的数据（本地模型目录.json）+ 纯函数，不依赖 Obsidian。
 * 本地模型和云端模型不一样：它们是一组「引擎 + 权重 + 硬件后端」的组合。
 * 这里只负责：内置副本、合并、推荐排序、硬件适配标签、显式选择保护。网络/磁盘操作留在领域方法里。 */

const LOCAL_CATALOG_SCHEMA = 1;
const LOCAL_CATALOG_UPDATED_AT = "2027-01-02";
const LOCAL_HW_CLASSES = ["cpu", "cuda", "metal"];
/** 资源通常由插件从 vendor 直接下载的扩展名，避免把程序/网页地址当模型文件。 */
const LOCAL_RESOURCE_EXTS = [".bin", ".gguf", ".pt", ".onnx", ".safetensors", ".zip", ".tar.gz", ".tgz"];
const LOCAL_DOWNLOAD_MIN_BYTES = 1024 * 1024;
const LOCAL_WEIGHT_MAX_BYTES = 64 * 1024 * 1024 * 1024;

/**
 * 内置目录：与项目根 models.local.json 同构。每个任务槽位下有 family（引擎族）和候选模型；
 * 目录更新只影响推荐展示，永远不改用户显式选择的模型/引擎。
 */
const LOCAL_MODEL_CATALOG_BUILTIN = {
  schema: LOCAL_CATALOG_SCHEMA,
  updatedAt: LOCAL_CATALOG_UPDATED_AT,
  name: "Video Note Studio 本地模型目录（内置副本）",
  tasks: [
    {
      id: "transcribe",
      label: "语音转录（本地 ASR）",
      slot: "transcribe",
      families: [
        {
          id: "whisper.cpp",
          label: "whisper.cpp",
          engineId: "whisper.cpp",
          models: [
            { id: "ggml-large-v3.bin", family: "whisper.cpp", label: "ggml-large-v3（最准，约 3 GB）", localFile: "~/.vns/whisper-cpp/models/ggml-large-v3.bin", sizeMB: 2956, license: "MIT", languages: ["manual:en", "manual:zh"], hardware: ["cpu", "cuda", "metal"], bestFor: ["quality"], deprecated: false, download: { url: "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-large-v3.bin", sizeBytes: 3095033483, sha256: "" } },
            { id: "ggml-medium.bin", family: "whisper.cpp", label: "ggml-medium（较准，约 1.5 GB）", localFile: "~/.vns/whisper-cpp/models/ggml-medium.bin", sizeMB: 1463, license: "MIT", languages: ["manual:en", "manual:zh"], hardware: ["cpu", "cuda", "metal"], bestFor: ["quality"], deprecated: false, download: { url: "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin", sizeBytes: 1533771717, sha256: "" } },
            { id: "ggml-small.bin", family: "whisper.cpp", label: "ggml-small（默认，约 487 MB）", localFile: "~/.vns/whisper-cpp/models/ggml-small.bin", sizeMB: 466, license: "MIT", languages: ["manual:en", "manual:zh"], hardware: ["cpu", "cuda", "metal"], bestFor: ["balanced"], deprecated: false, download: { url: "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-small.bin", sizeBytes: 487601967, sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b" } },
            { id: "ggml-base.bin", family: "whisper.cpp", label: "ggml-base（约 142 MB）", localFile: "~/.vns/whisper-cpp/models/ggml-base.bin", sizeMB: 138, license: "MIT", languages: ["manual:en", "manual:zh"], hardware: ["cpu", "cuda", "metal"], bestFor: ["speed"], deprecated: false, download: { url: "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-base.bin", sizeBytes: 147951465, sha256: "" } },
            { id: "ggml-tiny.bin", family: "whisper.cpp", label: "ggml-tiny（最快，约 75 MB，准确率低）", localFile: "~/.vns/whisper-cpp/models/ggml-tiny.bin", sizeMB: 72, license: "MIT", languages: ["manual:en", "manual:zh"], hardware: ["cpu", "cuda", "metal"], bestFor: ["speed"], deprecated: true, download: { url: "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin", sizeBytes: 77691713, sha256: "" } },
          ],
        },
        {
          id: "faster-whisper",
          label: "faster-whisper",
          engineId: "faster-whisper",
          models: [
            { id: "large-v3", family: "faster-whisper", label: "faster-whisper large-v3（最准，约 3 GB）", sizeMB: 2956, license: "MIT", languages: ["manual:zh", "manual:en"], hardware: ["cpu", "cuda"], bestFor: ["quality"], deprecated: false, pip: "faster-whisper" },
            { id: "medium", family: "faster-whisper", label: "faster-whisper medium（约 1.5 GB）", sizeMB: 1463, license: "MIT", languages: ["manual:zh", "manual:en"], hardware: ["cpu", "cuda"], bestFor: ["quality"], deprecated: false },
            { id: "small", family: "faster-whisper", label: "faster-whisper small（默认，约 487 MB）", sizeMB: 466, license: "MIT", languages: ["manual:zh", "manual:en"], hardware: ["cpu", "cuda"], bestFor: ["balanced"], deprecated: false },
            { id: "base", family: "faster-whisper", label: "faster-whisper base（约 142 MB）", sizeMB: 138, license: "MIT", languages: ["manual:zh", "manual:en"], hardware: ["cpu", "cuda"], bestFor: ["speed"], deprecated: false },
            { id: "tiny", family: "faster-whisper", label: "faster-whisper tiny（最快，约 75 MB）", sizeMB: 72, license: "MIT", languages: ["manual:zh", "manual:en"], hardware: ["cpu", "cuda"], bestFor: ["speed"], deprecated: true },
          ],
        },
      ],
    },
    {
      id: "ocr",
      label: "画面文字（本地 OCR，可选扩展）",
      slot: "ocr",
      families: [
        { id: "rapidocr", label: "RapidOCR", engineId: "rapidocr", models: [{ id: "rapidocr", family: "rapidocr", label: "RapidOCR 本地模型", license: "Apache-2.0", languages: ["manual:zh", "manual:en"], hardware: ["cpu"], bestFor: ["balanced"], deprecated: false, statusOnly: true }] },
        { id: "tesseract", label: "Tesseract", engineId: "tesseract", models: [] },
      ],
    },
    {
      id: "pdf",
      label: "PDF 文档阅读（本地渲染，内置）",
      slot: "pdf",
      families: [
        { id: "pdfjs", label: "PDF.js", engineId: "pdfjs", models: [{ id: "pdfjs", family: "pdfjs", label: "内置 PDF.js 渲染引擎", license: "Apache-2.0", languages: [], hardware: ["cpu"], bestFor: ["balanced"], deprecated: false, statusOnly: true }] },
      ],
    },
  ],
};

/** 后端标签：用于推荐与展示，不是性能基准。 */
function localModelHardwareLabel(hw) {
  if (!hw) return "";
  const parts = [];
  if (hw.metal) parts.push("Apple Silicon Metal（已验证可用）");
  if (hw.cuda) parts.push("NVIDIA CUDA（已验证可用）");
  if (!hw.metal && !hw.cuda) parts.push("CPU（兼容模式）");
  const total = Number(hw.ramGB || 0);
  if (total > 0) parts.push("内存约 " + total.toFixed(1) + " GB");
  return parts.join(" · ");
}

function localCatalogNormalizeModel(m) {
  if (!m || typeof m !== "object" || !m.id) return null;
  const id = String(m.id).trim();
  if (!id) return null;
  const out = { id, family: String(m.family || "").trim(), label: String(m.label || id), license: String(m.license || ""), deprecated: m.deprecated === true };
  if (typeof m.localFile === "string" && m.localFile.trim()) out.localFile = m.localFile.trim();
  if (typeof m.sizeMB === "number" && m.sizeMB > 0) out.sizeMB = m.sizeMB;
  if (Array.isArray(m.languages)) out.languages = m.languages.filter((x) => typeof x === "string");
  if (Array.isArray(m.hardware)) out.hardware = m.hardware.filter((x) => LOCAL_HW_CLASSES.includes(x));
  if (Array.isArray(m.bestFor)) out.bestFor = m.bestFor.filter((x) => typeof x === "string");
  if (m.statusOnly === true) out.statusOnly = true;
  if (typeof m.pip === "string" && m.pip.trim()) out.pip = m.pip.trim();
  if (m.download && typeof m.download === "object" && typeof m.download.url === "string" && m.download.url.trim()) {
    const url = m.download.url.trim();
    out.download = { url, sizeBytes: Number(m.download.sizeBytes) || 0, sha256: String(m.download.sha256 || "").trim() };
  }
  return out;
}

/** 合并目录：外来内容（任务/候选）优先，非法项丢弃；内置任务和族别用于补齐。 */
function localCatalogMerge(builtin, incoming) {
  const base = builtin || LOCAL_MODEL_CATALOG_BUILTIN;
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming) || !Array.isArray(incoming.tasks)) return base;
  const out = { schema: LOCAL_CATALOG_SCHEMA, updatedAt: String(incoming.updatedAt || base.updatedAt || LOCAL_CATALOG_UPDATED_AT), name: String(incoming.name || base.name || "本地模型目录"), tasks: [] };
  const baseTasks = Array.isArray(base.tasks) ? base.tasks : [];
  const seenTasks = new Set();
  for (const rawTask of incoming.tasks) {
    if (!rawTask || typeof rawTask !== "object" || !rawTask.id) continue;
    const id = String(rawTask.id).trim(); if (!id || seenTasks.has(id)) continue; seenTasks.add(id);
    const bTask = baseTasks.find((t) => t.id === id);
    const task = { id, label: String(rawTask.label || (bTask && bTask.label) || id), slot: String(rawTask.slot || (bTask && bTask.slot) || id), families: [] };
    const rawFamilies = Array.isArray(rawTask.families) ? rawTask.families : (bTask ? bTask.families : []);
    const seenF = new Set();
    for (const rawF of rawFamilies) {
      if (!rawF || typeof rawF !== "object" || !rawF.id) continue;
      const fid = String(rawF.id).trim(); if (!fid || seenF.has(fid)) continue; seenF.add(fid);
      const fam = { id: fid, label: String(rawF.label || fid), engineId: String(rawF.engineId || fid), models: [] };
      const seenM = new Set();
      for (const rm of (Array.isArray(rawF.models) ? rawF.models : [])) {
        const nm = localCatalogNormalizeModel(rm); if (!nm || seenM.has(nm.id)) continue; seenM.add(nm.id);
        if (!nm.family) nm.family = fid;
        fam.models.push(nm);
      }
      task.families.push(fam);
    }
    out.tasks.push(task);
  }
  for (const bTask of baseTasks) if (!seenTasks.has(bTask.id)) out.tasks.push(bTask);
  return out;
}

/** 共享任务槽位读取；未知任务返回空列表，不抛。 */
function localCatalogTask(catalog, taskId) {
  const c = catalog || LOCAL_MODEL_CATALOG_BUILTIN;
  return (Array.isArray(c.tasks) ? c.tasks : []).find((t) => t.id === taskId) || { id: taskId, label: taskId, families: [] };
}

/** 模型能跑在当前硬件上吗（能力只来自目录+用户显式探测，不靠猜）。 */
function localModelSupportsHardware(model, hw) {
  if (!model || !Array.isArray(model.hardware) || !model.hardware.length) return true;
  if (!hw) return true; // 还没探测时不要用臆测排除目录项
  const classes = [];
  if (hw.cuda) classes.push("cuda");
  if (hw.metal) classes.push("metal");
  classes.push("cpu");
  return model.hardware.some((h) => classes.includes(h));
}

function localModelRamFits(model, hw) {
  const need = Number(model && model.sizeMB || 0) * 1.15; // 粗略：权重 + 运行时开销（仅用于提示/推荐）
  const total = Number(hw && hw.ramGB || 0);
  return !(need > 0 && total > 0 && need > total);
}

function localModelIsRecommended(model, hw) {
  if (!model || model.deprecated === true) return false;
  if (model.hardware && Array.isArray(model.hardware) && model.hardware.length) {
    if (hw && typeof hw === "object" && (hw.cuda || hw.metal)) {
      // 有 GPU 后端时优先要求 CUDA/Metal（不只看 cpu）
      if (!model.hardware.some((h) => (hw.cuda && h === "cuda") || (hw.metal && h === "metal"))) return false;
    }
  }
  if (hw && typeof hw === "object" && !localModelRamFits(model, hw)) return false;
  return (model.bestFor || []).includes("balanced") || (model.bestFor || []).includes("quality");
}

/**
 * 为某个任务选出「本机可运行且已验证」的推荐候选。
 * - 已标记 deprecated 的模型不进推荐；
 * - 有硬件探测时：有 GPU 后端的机器只考虑支持该后端的模型；权重估算显存/内存 > 总内存时跳过；
 * - 优先级：显式 selected（用户锁定的组合）如果仍在本机可运行 → 保持；否则 balanced/quality；
 * - 不因为插件目录更新而替换用户手填路径。
 */
function localModelRecommend(task, candidates, options) {
  const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
  const o = options || {};
  const hw = o.hardware || null;
  const fitted = list.filter((c) => !c.deprecated && localModelSupportsHardware(c, hw) && localModelRamFits(c, hw));
  const pool = fitted.length ? fitted : list;
  const cur = pool.find((c) => c.selected === true);
  if (cur && cur.usable !== false) return cur;
  const usable = pool.filter((c) => c.usable !== false);
  const ranked = usable.find((c) => c.bestFor && c.bestFor.includes("balanced")) || usable.find((c) => localModelIsRecommended(c, hw)) || usable[0];
  return ranked || null;
}

/** 当前模型名/路径（用户显式）是否由用户选过（非空且非 auto）。 */
function localModelExplicit(value) {
  const v = String(value == null ? "" : value).trim();
  return !!v && v !== "auto";
}

/** 目录更新时不会覆盖用户的显式选择：返回建议变化说明（仅为展示/提示，不能自动写入）。 */
function localModelUpdateNotice(prevRecommended, nextRecommended) {
  if (!prevRecommended || !nextRecommended || prevRecommended === nextRecommended) return "";
  return "目录推荐有新候选：" + nextRecommended + "（仅提示，需到设置里确认切换）";
}


/**
 * 下载前的安全校验：只接受目录明确给出的 http(s) 地址；拒绝其它协议、目录遍历、
 * 以及明显不是模型权重的文件扩展名。返回 '' = 通过。
 */
function localModelSafeDownload(url, exts) {
  const raw = String(url || "").trim();
  if (!raw) return "下载地址为空";
  let u;
  try { u = new URL(raw); } catch (e) { return "下载地址格式无效"; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "只允许 http(s) 下载地址";
  const lowerPath = decodeURIComponent(u.pathname || "").toLowerCase();
  if (lowerPath.includes("..") || u.hash) return "下载地址包含不安全片段";
  const allowed = Array.isArray(exts) && exts.length ? exts : LOCAL_RESOURCE_EXTS;
  if (!allowed.some((ext) => lowerPath.endsWith(String(ext).toLowerCase()))) return "下载地址不像模型权重文件（扩展名不受支持）";
  return "";
}

/** 下载大小校验：声明大小必须合理（1MB–64GB），sha256 必须是 64 位十六进制或空。 */
function localModelValidDownload(meta) {
  if (!meta || !meta.url) return "目录项没有下载地址";
  const badUrl = localModelSafeDownload(meta.url); if (badUrl) return badUrl;
  const size = Number(meta.sizeBytes || 0);
  if (size && (size < LOCAL_DOWNLOAD_MIN_BYTES || size > LOCAL_WEIGHT_MAX_BYTES)) return "目录项声明的模型体积不合理";
  if (meta.sha256 && !/^[0-9a-f]{64}$/i.test(String(meta.sha256))) return "目录项 sha256 格式无效";
  return "";
}

/** 文件完整性：声明了 sha256 时必须一致（大小写无关）；否则返回尺寸是否与声明的 sizeBytes 一致。 */
function localModelIntegrity(meta, info) {
  const want = String(meta && meta.sha256 || "").trim().toLowerCase();
  const got = String(info && info.sha256 || "").trim().toLowerCase();
  if (want) return !!got && got === want ? "" : "下载文件 sha256 与目录不一致";
  const size = Number(meta && meta.sizeBytes || 0);
  if (size > 0) return Number(info && info.size || 0) === size ? "" : "下载文件大小与目录声明不一致";
  return "";
}



/** 提示文本：目录里声明的语言约束（例如仅 en/zh 模型）与当前设置是否匹配。 */
function localModelLanguageHint(model, lang) {
  const want = String(lang || "").trim().toLowerCase();
  if (!want || !model || !Array.isArray(model.languages) || !model.languages.length) return "";
  if (!model.languages.includes("manual:" + want)) return "当前语言 " + want + " 不在该模型常用语种里（仍可尝试）";
  return "";
}

/** 把探测结果规整成目录里的 hardware 对象（只用于推荐，不作为性能基准）。 */
function localModelHardwareFromProbes(probe) {
  const p = probe || {};
  return { cpu: true, ramGB: Number(p.ramGB || 0), totalRamGB: Number(p.totalRamGB || 0), metal: p.metal === true, cuda: p.cuda === true, gpuName: String(p.gpuName || "") };
}
module.exports = {
  LOCAL_CATALOG_SCHEMA, LOCAL_CATALOG_UPDATED_AT, LOCAL_HW_CLASSES, LOCAL_RESOURCE_EXTS, LOCAL_DOWNLOAD_MIN_BYTES, LOCAL_WEIGHT_MAX_BYTES,
  LOCAL_MODEL_CATALOG_BUILTIN, localCatalogMerge, localCatalogTask, localCatalogNormalizeModel, localModelHardwareLabel,
  localModelSupportsHardware, localModelRamFits, localModelIsRecommended, localModelRecommend, localModelExplicit, localModelUpdateNotice,
  localModelSafeDownload, localModelValidDownload, localModelIntegrity, localModelHardwareFromProbes, localModelLanguageHint,
};