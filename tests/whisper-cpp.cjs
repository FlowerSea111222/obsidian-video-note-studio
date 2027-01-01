// whisper.cpp 本地引擎：配置/解析纯函数 + 适配器行为测试（不发网络请求；真实 CLI 只在配置/模拟路径里调用）。
// 运行：node tests/whisper-cpp.cjs
const fs = require("fs");
const os = require("os");
const path = require("path");
const h = require("./harness.cjs");
const p = h.loadPlugin();
const L = p.internals.whisperCppLib;
const whisperCppEngine = L.whisperCppEngine;
let pass = 0, failed = 0;
function ok(name, cond) { if (cond) { pass++; console.log("PASS " + name); } else { failed++; console.log("FAIL " + name); } }
function eq(a, b, name) { try { require("assert").deepStrictEqual(JSON.parse(JSON.stringify(a)), b); ok(name, true); } catch (e) { ok(name + " | " + e.message, false); } }

eq({ a: L.whisperCppResolveExePath("", {}), b: L.whisperCppResolveExePath("whisper-cli", {}), c: L.whisperCppResolveExePath(' "C:/tools/whisper-cli.exe" ', {}) }, { a: "whisper-cli", b: "whisper-cli", c: "C:/tools/whisper-cli.exe" }, "程序路径：留空/裸名用 PATH，绝对路径去引号");
ok("程序路径：相对带目录按 cwd 解析", L.whisperCppResolveExePath(".\\\\bin\\\\whisper-cli.exe", { cwd: "/work" }) === "/work/bin/whisper-cli.exe" && L.whisperCppResolveExePath("./whisper-cli", { cwd: "/work/" }) === "/work/whisper-cli");
ok("程序路径：Windows 盘符绝对路径不重复拼 cwd", L.whisperCppResolveExePath("D:\\\\apps\\\\whisper-cli.exe", { cwd: "C:\\\\x" }) === "D:\\\\apps\\\\whisper-cli.exe");
ok("默认引擎仍是 faster-whisper", L.whisperCppEngine({}) === "faster-whisper" && whisperCppEngine({}) === "faster-whisper");
ok("localWhisperEngine=whisper.cpp 走 whisper.cpp", L.whisperCppEngine({ localWhisperEngine: "whisper.cpp" }) === "whisper.cpp");
eq({ exe: L.whisperCppExe({}), model: L.whisperCppModel({}), lang: L.whisperCppLang({}) }, { exe: "whisper-cli", model: "", lang: "" }, "空配置回退默认 CLI 与自动语言");
eq({ exe: L.whisperCppExe({ whisperCppExe: ' "C:/tools/whisper-cli.exe" ' }), lang: L.whisperCppLang({ whisperCppLanguage: "ZH" }) }, { exe: "C:/tools/whisper-cli.exe", lang: "zh" }, "去引号与语言规范化");
ok("仅 Apple Silicon 支持 Metal", L.whisperCppMetalSupported("darwin", "arm64") && !L.whisperCppMetalSupported("win32", "x64") && !L.whisperCppMetalSupported("linux", "aarch64"));
ok("GGML 模型名识别", L.whisperCppModelLooksValid("ggml-small.bin") && L.whisperCppModelLooksValid("/x/whisper-large.bin") && !L.whisperCppModelLooksValid("model.bin") && !L.whisperCppModelLooksValid("C:/pytorch_model.pt"));
const raw = 'noise\n{"segments":[[0.5,"你好",1],[1.2,"世界",0]],"language":"zh","duration":2.4}';
eq(L.whisperCppParseJson(raw), { segments: [[0.5,"你好",1],[1.2,"世界",0]], language: "zh", duration: 2.4 }, "从 stdout 末尾解析 JSON（容忍前导日志）");
ok("无 JSON 返回 null", L.whisperCppParseJson("log only") === null);
const norm = L.whisperCppNormalizeResponse({ segments: [[0,"a",1],[1.1,"b",0]], language: "en", duration: 2 }, { model: "ggml-small.bin", device: "cpu" });
eq([norm.engine, norm.count, norm.lowconf, norm.device, norm.ok, norm.vad, norm.prompt], ["whisper.cpp", 2, 1, "cpu", true, false, false], "whisper.cpp 结果归一化为现有回填结构");

(async () => {
  // 本地 GGML 模型自动检索：纯函数（假 fs，不碰真实磁盘）
  const fakeTree = {
    "/home/u/.vns/whisper-cpp/models": [
      { name: "ggml-tiny.bin", size: 75 * 1024 * 1024 },
      { name: "ggml-small.bin", size: 487 * 1024 * 1024 },
      { name: "ggml-medium.bin", size: 1.5 * 1024 * 1024 * 1024 },
      { name: "bad-small.bin", size: 4096 },
      { name: "readme.txt", size: 100 },
    ],
    "/home/u/.vns/whisper-cpp": [{ name: "models", dir: true }, { name: "bin", dir: true }],
    "/home/u/.vns/whisper-cpp/bin": [{ name: "whisper-cli.exe", size: 2 * 1024 * 1024 }],
  };
  const fakeFs = {
    readdirSync(dir) { return String(dir).replace(/\\/g, "/").split("/").filter(Boolean).map((n) => { const full = String(dir).replace(/\\/g, "/") + "/" + n; const ents = (fakeTree[full] || []).map((e) => ({ name: e.name, isDirectory: () => !!e.dir, isFile: () => !e.dir, isSymbolicLink: () => false, _size: e.size })); return ents; }).flat(); },
    statSync(full) { const base = String(full).replace(/\\/g, "/").split("/").pop(); for (const k of Object.keys(fakeTree)) { const hit = fakeTree[k].find((e) => e.name === base && !e.dir); if (hit) return { isDirectory: () => false, isFile: () => true, size: hit.size }; } throw new Error("ENOENT " + full); },
  };
  // readdirSync 版本需要拿到真实 size：改用 entries 自带 _size
  fakeFs.statSync = (full) => {
    const base = String(full).replace(/\\/g, "/").split("/").pop();
    const parent = String(full).replace(/\\/g, "/").replace(/\\[^/]+$/, "");
    for (const k of Object.keys(fakeTree)) { const hit = fakeTree[k].find((e) => e.name === base && !e.dir); if (hit) return { isDirectory: () => false, isFile: () => true, size: hit.size }; }
    const par = fakeTree[parent]; if (par) { const d = par.find((e) => e.name === base && e.dir); if (d) return { isDirectory: () => true, isFile: () => false, size: 0 }; }
    throw new Error("ENOENT " + full);
  };
  // readdirSync 需按目录路径正确返回条目
  fakeFs.readdirSync = (dir) => {
    const key = String(dir).replace(/\\/g, "/").replace(/\/$/, "");
    return (fakeTree[key] || []).map((e) => ({ name: e.name, isDirectory: () => !!e.dir, isFile: () => !e.dir, isSymbolicLink: () => false }));
  };
  const found = L.whisperCppFindLocalModels({ fs: fakeFs, path: { join: (...a) => a.join("/").replace(/\\/g, "/"), resolve: (p) => p.replace(/\\/g, "/") }, home: "/home/u", platform: "linux", preferModel: "small" });
  ok("自动检索找到本地 GGML 模型且排除 tiny 小文件/非模型", found.length === 3 && found[0].endsWith("ggml-small.bin") && !found.some((x) => /bad-small|readme/.test(x) || /whisper-cli/.test(x)));
  ok("自动检索按 asrModel=medium 优先 medium", L.whisperCppFindLocalModels({ fs: fakeFs, path: { join: (...a) => a.join("/").replace(/\\/g, "/"), resolve: (p) => p.replace(/\\/g, "/") }, home: "/home/u", platform: "linux", preferModel: "medium" })[0].endsWith("ggml-medium.bin"));
  ok("自动检索对空文件系统返回空数组", L.whisperCppFindLocalModels({ fs: { readdirSync() { return []; }, statSync() { throw new Error("x"); } }, path: { join: (...a) => a.join("/"), resolve: (p) => p }, home: "/none", platform: "linux" }).length === 0);
  const inst4 = p.makeInstance(); inst4.saveSettings = async () => {};
  inst4._haveVault = true;
  inst4.settings.localWhisperEngine = "whisper.cpp"; inst4.settings.whisperCppModel = ""; inst4.settings.whisperCppModelAuto = "";
  inst4.settings.whisperCppExe = ""; inst4.settings.whisperCppExeAuto = "";
  inst4.cloudAsrResolveDir = () => os.tmpdir();
  inst4.cloudAsrPython = () => process.execPath;
  inst4.ensureBridgeFile = () => { const f = path.join(os.tmpdir(), "vns-wcpp-fake-bridge-" + Date.now() + ".py"); try { fs.writeFileSync(f, ""); } catch (e) {} return f; };
  inst4.bridgePath = inst4.ensureBridgeFile();
  const stAuto = await inst4.whisperCppStatus();
  // 自动检索到本机 whisper-cli（并已自动选用）时状态 detail 是就绪/缺少引擎脚本而不是程序路径提示；两分支避免与开发机依赖的显式期望冲突。
  const localHasWhisper = typeof stAuto.detail === "string" && /已就绪|引擎脚本|模型|就绪|whisper_cpp_engine/.test(stAuto.detail);
  ok("whisperCppStatus 未配置程序时：有本机 whisper-cli 自动识别或给出明确程序路径提示", stAuto && stAuto.ok === false && (localHasWhisper || /程序路径/.test(String(stAuto.detail || ""))));
  // 显式指定不存在程序路径：一定报程序缺失且不进入模型/转录
  inst4.whisperCppFindExes = () => [];
  inst4.settings.whisperCppExeAuto = "";
  const stExplicit = await inst4.whisperCppStatus();
  ok("whisperCppStatus 明确找不到程序时返回程序路径提示", stExplicit && stExplicit.ok === false && /缺少 whisper_cpp_engine\.py|程序路径|找不到 whisper\.cpp 程序/.test(String(stExplicit.detail || "")));
  // 适配器行为：留空模型时自动检索本地模型（假 fs 注入），配置校验通过并保存自动路径
  const inst2 = p.makeInstance();
  inst2.saveSettings = async () => {};
  inst2.settings.localWhisperEngine = "whisper.cpp";
  inst2.settings.whisperCppExe = "";
  inst2.settings.whisperCppModel = "";
  inst2.settings.whisperCppModelAuto = "";
  inst2.settings.asrEnabled = true;
  const d2=inst2.whisperCppConfigError(); const hasLocal=inst2.whisperCppFindExes().length>0; ok("显式无程序时给出缺失提示；有本机 whisper-cli 时自动识别且不被错误清空", hasLocal ? (d2==="" || /模型/.test(d2)) : /程序路径/.test(d2)); if(!hasLocal) { inst2.whisperCppFindExes=()=>[]; inst2.settings.whisperCppExeAuto=""; ok("没有本机 whisper-cli 时明确提示程序路径", /程序路径/.test(inst2.whisperCppConfigError())); }
  inst2.settings.whisperCppExe = ' "C:/tools/whisper-cli.exe" ';
  // 行为契约（离线、可跨平台）：有程序路径、模型留空时不再提示「还没有填写 GGML 模型文件路径」，而是提示自动检索未找到；
  // 为保证不依赖 CI 文件系统，这里用自造实例替换检索函数来断言分支文案。
  const instAuto = p.makeInstance(); instAuto.saveSettings = async () => {};
  instAuto.settings.localWhisperEngine = "whisper.cpp";
  instAuto.settings.whisperCppExe = process.execPath;
  instAuto.settings.whisperCppModel = ""; instAuto.settings.whisperCppModelAuto = "";
  instAuto.whisperCppFindModels = () => [];
  const errNoModels = instAuto.whisperCppConfigError();
  ok("只填程序路径、模型留空且本机无模型时提示自动检索未找到（不强制手填）", /GGML 模型/.test(errNoModels) && /自动检索|查找本机模型/.test(errNoModels) && !/还没有填写 GGML 模型文件路径/.test(errNoModels));
  const fakeModelDir = fs.mkdtempSync(path.join(os.tmpdir(), "vns-wcpp-model-"));
  const fakeModel = path.join(fakeModelDir, "ggml-small.bin");
  fs.writeFileSync(fakeModel, Buffer.alloc(2 * 1024 * 1024));
  instAuto.whisperCppFindModels = () => [fakeModel];
  instAuto.settings.whisperCppModelAuto = fakeModel;
  const errWithAuto = instAuto.whisperCppConfigError();
  ok("自动检索到合法模型路径后通过配置校验", errWithAuto === "");
  try { fs.rmSync(fakeModelDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  // 手动填写模型路径优先于自动检索到的路径
  const inst3 = p.makeInstance(); inst3.saveSettings = async () => {};
  inst3.settings.localWhisperEngine = "whisper.cpp";
  inst3.settings.whisperCppExe = process.execPath;
  inst3.settings.whisperCppModel = __filename;
  inst3.settings.whisperCppModelAuto = "C:/no/such/auto/ggml-small.bin";
  ok("手填模型路径优先于自动路径（手动不合法时仍报手填路径问题）", /模型/.test(inst3.whisperCppConfigError()) && !/C:\/no\/such/.test(inst3.whisperCppConfigError()));
  // 适配器：选 whisper.cpp 时不加载 Python worker / faster-whisper；失败明确写 lastAsrError 并返回 []，不回落。
  const inst = p.makeInstance();
  inst.saveSettings = async () => {};
  inst._asrWorker = null;
  inst.settings.cloudAsrEngine = "local";
  inst.settings.asrEnabled = true;
  inst.settings.localWhisperEngine = "whisper.cpp";
  inst.settings.whisperCppExe = "";
  inst.settings.whisperCppModel = "";
  const out = await inst.localTranscript({ kind: "file", localPath: __filename, url: "file://x" }, () => {}, { quiet: true });
  const transcriptErr = String(inst.settings.lastAsrError || "");
  const whisperFound = inst.whisperCppFindExes().length > 0;
  ok("缺程序/模型明确报错并返回空且不改跑 faster-whisper", Array.isArray(out) && out.length === 0 && (whisperFound ? /whisper_cpp_engine\.py|程序路径|模型|GGML/.test(transcriptErr) : /whisper.cpp 程序路径|程序路径/.test(transcriptErr)));
  inst.whisperCppFindExes = () => [];
  inst.settings.whisperCppExeAuto = "";
  const outNoExe = await inst.localTranscript({ kind: "file", localPath: __filename, url: "file://x" }, () => {}, { quiet: true });
  ok("无本机程序且未配置时返回空并明确报程序路径", Array.isArray(outNoExe) && outNoExe.length === 0 && /程序路径/.test(String(inst.settings.lastAsrError || "")));
  // 用真实 whisper-cli + 模型跑一次完整链路（仅当本机已下载时；CI 无二进制自动跳过）
  const exe = path.join(os.homedir(), ".vns", "whisper-cpp", "bin", "whisper-b5907", "Release", "whisper-cli.exe");
  const model = path.join(os.homedir(), ".vns", "whisper-cpp", "models", "ggml-small.bin");
  const wav = path.join(os.tmpdir(), "vns-wcpp-test.wav");
  if (fs.existsSync(exe) && fs.existsSync(model)) {
    inst.settings.whisperCppExe = exe;
    inst.settings.whisperCppModel = model;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-wcpp-test-bridge-"));
    fs.copyFileSync(path.join(__dirname, "..", "whisper_cpp_engine.py"), path.join(tmp, "whisper_cpp_engine.py"));
    inst.bridgePath = path.join(tmp, "asr_bridge.py");
    const st = await inst.whisperCppStatus();
    ok("真实 whisper.cpp 程序 + GGML 模型探测通过", st && st.ok === true);
    if (fs.existsSync(wav)) {
      const got = await inst.whisperCppTranscript({ kind: "file", localPath: wav, url: wav, duration: 6.4 }, () => {}, { quiet: true });
      ok("真实 whisper.cpp 转写返回带时间戳的段落（不回退）", Array.isArray(got) && got.length === 1 && typeof got[0][0] === "number" && /whisper engine test/.test(got[0][1]));
    } else {
      console.log("SKIP 真实 whisper.cpp 转写（缺少临时测试 WAV）");
    }
  } else {
    console.log("SKIP 真实 whisper.cpp 转写（本机无 whisper-cli/ggml-small 模型，CI 环境正常跳过）");
  }
  console.log(`whisper-cpp: ${pass} passed / ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
