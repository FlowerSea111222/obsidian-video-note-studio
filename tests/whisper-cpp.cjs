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
  ok("缺程序/模型明确报错并返回空且不改跑 faster-whisper", Array.isArray(out) && out.length === 0 && /whisper.cpp 程序路径|程序路径/.test(inst.settings.lastAsrError));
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
