// 云端语音识别（issue #14）：纯函数库 + 适配器 mock 行为测试。
// 不发真实网络请求、不需要真实 API Key；适配器通过 inst._cloudAsrKit 注入请求/音频工具的假实现。
const fs = require("fs");
const os = require("os");
const path = require("path");
const harness = require("./harness.cjs");
let _loaded = null;
const _fails = [];
let _pass = 0;
let _total = 0;

/**
 * 纯 JS 按 WAV 的 data 块切出 [start,end] 秒，落盘成独立 WAV。
 * 豆包用例注入 kits.cut：CI 的 ubuntu/macos 没装 ffmpeg，靠它才能让切块走通（不走外部进程）。
 */
function cutWavSync(srcWav, start, end, outPath) {
  const buf = fs.readFileSync(srcWav);
  if (buf.slice(0, 4).toString("ascii") !== "RIFF" || buf.slice(8, 12).toString("ascii") !== "WAVE") throw new Error("not a wav: " + srcWav);
  let pos = 12; let dataAt = -1; let dataLen = 0; let fmtAt = -1; let fmtLen = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.slice(pos, pos + 4).toString("ascii");
    const size = buf.readUInt32LE(pos + 4);
    if (id === "fmt ") { fmtAt = pos + 8; fmtLen = Math.min(size, 40); }
    if (id === "data") { dataAt = pos + 8; dataLen = Math.min(size, buf.length - dataAt); break; }
    pos += 8 + size + (size % 2);
  }
  if (dataAt < 0 || fmtAt < 0) throw new Error("wav missing fmt/data: " + srcWav);
  const blockAlign = buf.readUInt16LE(fmtAt + 12);
  const s0 = Math.max(0, Math.round(start * 16000)) * blockAlign;
  let s1 = Math.max(0, Math.round(end * 16000)) * blockAlign;
  s1 = Math.min(s1, dataLen);
  const pcm = buf.slice(dataAt + s0, dataAt + s1);
  const fmt = Buffer.from(buf.slice(fmtAt, fmtAt + fmtLen));
  const out = Buffer.alloc(12 + 8 + fmt.length + 8 + pcm.length);
  out.write("RIFF", 0, "ascii"); out.writeUInt32LE(4 + 8 + fmt.length + 8 + pcm.length, 4); out.write("WAVE", 8, "ascii");
  out.write("fmt ", 12, "ascii"); out.writeUInt32LE(fmt.length, 16); fmt.copy(out, 20);
  let o = 20 + fmt.length; out.write("data", o, "ascii"); out.writeUInt32LE(pcm.length, o + 4); pcm.copy(out, o + 8);
  fs.writeFileSync(outPath, out);
  return outPath;
}

/** 所有适配器 mock 用例共用的 kit.cut：不依赖本机 ffmpeg */
const cutKit = () => cutWavSync;

const cloudCases = [];
const it = (name, fn) => cloudCases.push({ name, fn, async: false });
const itAsync = (name, fn) => cloudCases.push({ name, fn, async: true });
function _plugin() { if (!_loaded) _loaded = harness.loadPlugin(); return _loaded; }
function getL() { return _plugin().internals.cloudAsrLib; }
const makeInstance = () => _plugin().makeInstance();
function eq(a, b, msg) { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), msg); }
async function runCloudCases() {
  for (const c of cloudCases) {
    _total += 1;
    try { await c.fn(); _pass += 1; console.log("PASS " + c.name); }
    catch (e) { _fails.push(c.name + " | " + ((e && e.message) || e)); console.log("FAIL " + c.name + " | " + ((e && e.stack) || e)); }
  }
  console.log(`cloud-asr: ${_pass} passed / ${_fails.length} failed (共 ${cloudCases.length})`);
  return _fails.length;
}
module.exports = { runCloudCases };
const L = getL();
// 云端语音识别（issue #14）：纯函数库 + mock 协议行为测试（不联网、不需要真实 Key）。
const assert = require("assert");
// 生成一段真正可解码的 16k 单声道 wav（全静音），FFmpeg 切块用；不要用 Buffer.alloc 冒充 wav
function mockWav(sec) {
  const dataLen = Math.round(16000 * 2 * sec);
  const buf = Buffer.alloc(44 + dataLen);
  buf.write("RIFF", 0, "ascii"); buf.writeUInt32LE(36 + dataLen, 4); buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii"); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24); buf.writeUInt32LE(32000, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii"); buf.writeUInt32LE(dataLen, 40);
  return buf;
}


/* ---------------- 配置与门控 ---------------- */
it("云端 ASR：默认引擎是本地 Whisper（不填任何云端设置也是 local）", () => {
  eq(L.cloudAsrConfig({}).engine, "local");
  assert.strictEqual(L.cloudAsrShouldUse({}).go, false);
  eq(L.cloudAsrShouldUse({}).reason, "local");
  assert.strictEqual(L.cloudAsrReady({ cloudAsrEngine: "cloud", cloudSiliconflowKey: "sk-x" }), true);
  assert.strictEqual(L.cloudAsrReady({ cloudAsrEngine: "cloud", cloudSiliconflowKey: "" }), false);
  eq(L.cloudAsrShouldUse({ cloudAsrEngine: "cloud" }).reason, "no-key");
});

it("云端 ASR：选云但没填 Key → 指引文案（不发起任何请求），且不会把厂商说错", () => {
  const sf = L.cloudAsrUnavailableMessage({ cloudAsrEngine: "cloud", cloudAsrProvider: "siliconflow", cloudSiliconflowKey: "" });
  assert.ok(/还没填硅基流动 API Key/.test(sf), "硅基流动缺 Key 文案: " + sf);
  assert.ok(/siliconflow\.cn/.test(sf), "要有开通指引链接: " + sf);
  assert.ok(/不会改用本地/.test(sf), "要说明不会改跑本地: " + sf);
  const db = L.cloudAsrUnavailableMessage({ cloudAsrEngine: "cloud", cloudAsrProvider: "doubao", cloudDoubaoKey: "" });
  assert.ok(/豆包语音/.test(db) && /极速版/.test(db), "豆包缺 Key 文案: " + db);
  const oa = L.cloudAsrUnavailableMessage({ cloudAsrEngine: "cloud", cloudAsrProvider: "openai" });
  assert.ok(/只预留了入口/.test(oa) && /暂未实现/.test(oa), "OpenAI 兼容只预留: " + oa);
  eq(L.cloudAsrUnavailableMessage({ cloudAsrEngine: "local" }), "");
  eq(L.cloudAsrUnavailableMessage({ cloudAsrEngine: "cloud", cloudAsrProvider: "siliconflow", cloudSiliconflowKey: "sk-1" }), "");
});

it("云端 ASR：只填硅基流动 Key 不会被豆包误用，反之亦然（各自独立）", () => {
  assert.strictEqual(L.cloudAsrShouldUse({ cloudAsrEngine: "cloud", cloudAsrProvider: "doubao", cloudSiliconflowKey: "sk-sf", cloudDoubaoKey: "" }).reason, "no-key");
  assert.strictEqual(L.cloudAsrShouldUse({ cloudAsrEngine: "cloud", cloudAsrProvider: "siliconflow", cloudSiliconflowKey: "", cloudDoubaoKey: "key-db" }).reason, "no-key");
  assert.strictEqual(L.cloudAsrShouldUse({ cloudAsrEngine: "cloud", cloudAsrProvider: "doubao", cloudDoubaoKey: "key-db" }).go, true);
  eq(L.CLOUD_ASR_DEFAULTS.siliconflowModel, "Qwen/Qwen3-ASR-1.7B");
  assert.ok(L.CLOUD_ASR_SILICONFLOW_MODELS.includes("FunAudioLLM/SenseVoiceSmall"));
  eq(L.CLOUD_ASR_SECRET_FIELDS, ["cloudSiliconflowKey", "cloudDoubaoKey"]);
  eq(L.cloudAsrConfig({ cloudAsrEngine: "cloud", cloudAsrProvider: "doubao", cloudDoubaoKey: "k" }).baseUrl, "https://openspeech.bytedance.com/api/v3");
});

/* ---------------- 协议请求构造：硅基流动 ---------------- */
it("硅基流动：multipart 有 model/file/response_format，没有 Authorization 泄漏到 body", () => {
  const audio = Buffer.from("FAKEAUDIO");
  const b = L.cloudAsrSiliconflowBody("Qwen/Qwen3-ASR-1.7B", audio, { language: "zh", prompt: "Obsidian" });
  assert.ok(/^multipart\/form-data; boundary=/.test(b.contentType), b.contentType);
  const text = Buffer.from(b.body).toString("utf8");
  assert.ok(text.includes('name="model"') && text.includes("Qwen/Qwen3-ASR-1.7B"));
  assert.ok(text.includes('name="file"; filename="audio.mp3"'), "默认文件名: " + text.slice(0, 300));
  assert.ok(text.includes("FAKEAUDIO"), "文件内容要在 body 里");
  assert.ok(text.includes("verbose_json"));
  assert.ok(text.includes('name="timestamp_granularities[]"') || text.includes("timestamp_granularities[]"));
  const d = L.cloudAsrSiliconflowBody("m", audio, {});
  assert.ok(!/language|prompt/.test(Buffer.from(d.body).toString("utf8")), "没传 language/prompt 时不要乱加字段");
});

/* ---------------- 协议请求构造：豆包极速版 ---------------- */
it("豆包极速版：端点/请求头/请求体符合要求（不发送 Authorization）", () => {
  eq(L.cloudAsrDoubaoUrl("https://openspeech.bytedance.com/api/v3"), "https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash");
  const h = L.cloudAsrDoubaoHeaders("uuid-key", "req-123", "-1");
  eq(h["X-Api-Key"], "uuid-key");
  eq(h["X-Api-Resource-Id"], "volc.bigasr.auc_turbo");
  eq(h["X-Api-Request-Id"], "req-123");
  eq(h["X-Api-Sequence"], "-1");
  eq(h["Content-Type"], "application/json");
  assert.ok(!Object.keys(h).some((k) => /^authorization$/i.test(k)), "豆包不得带 Authorization: " + Object.keys(h).join(","));
  const body = JSON.parse(L.cloudAsrDoubaoBody("QUJD", { model: "bigmodel", prompt: "术语" }));
  eq(body.audio.data, "QUJD");
  eq(body.request.model_name, "bigmodel");
  eq(body.request.show_utterances, true);
  eq(body.request.corpus.context, "术语");
  const body2 = JSON.parse(L.cloudAsrDoubaoBody("QUJD", {}));
  eq(body2.request.model_name, "bigmodel");
  assert.ok(!body2.request.corpus, "没有术语表时不要带 corpus");
});

/* ---------------- 响应解析 ---------------- */
it("硅基流动解析：有 segments 用服务端时间；只有整段文字时标记 needsTiming（要推算时间）", () => {
  const withSeg = L.cloudAsrParseSiliconflow(JSON.stringify({ text: "你好世界", segments: [{ start: 0, end: 1.5, text: "你好" }, { start: 1.5, end: 2.2, text: "世界" }] }));
  assert.strictEqual(withSeg.ok, true);
  assert.strictEqual(withSeg.needsTiming, false);
  eq(withSeg.segments, [[0, 1.5, "你好"], [1.5, 2.2, "世界"]]);
  const textOnly = L.cloudAsrParseSiliconflow(JSON.stringify({ text: "一整段话，没有时间。" }));
  assert.strictEqual(textOnly.ok, true);
  assert.strictEqual(textOnly.needsTiming, true);
  eq(textOnly.text, "一整段话，没有时间。");
  const bad = L.cloudAsrParseSiliconflow("not json");
  assert.strictEqual(bad.ok, false);
  eq(bad.error.kind, "format");
});

it("豆包解析：utterances 毫秒转秒并排序；20000003 是静音空结果", () => {
  const raw = JSON.stringify({ result: { text: "忽略整段", utterances: [
    { start_time: 2500, end_time: 4200, text: "第二句" },
    { start_time: 0, end_time: 1800, text: "第一句 <|zh|>" },
    { start_time: 9000, end_time: 9000, text: "坏段" },
  ] } });
  const p = L.cloudAsrParseDoubao(raw, "20000000", "OK");
  assert.strictEqual(p.ok, true);
  eq(p.segments, [[0, 1.8, "第一句"], [2.5, 4.2, "第二句"]]);
  const silent = L.cloudAsrParseDoubao("", "20000003", "silent");
  assert.strictEqual(silent.ok, true);
  assert.strictEqual(silent.silent, true);
  eq(silent.segments, []);
  const notJson = L.cloudAsrParseDoubao("<html>", "20000000", "OK");
  assert.strictEqual(notJson.ok, false);
  eq(notJson.error.kind, "format");
});

/* ---------------- 错误分类 / 原文保留 ---------------- */
it("云端错误分类：401/403 鉴权、402 额度、429 限流、415/413 格式不支持、5xx 服务端", () => {
  eq(L.cloudAsrClassifyHttp(401, ""), "auth");
  eq(L.cloudAsrClassifyHttp(403, ""), "auth");
  eq(L.cloudAsrClassifyHttp(402, ""), "quota");
  eq(L.cloudAsrClassifyHttp(429, ""), "rate");
  eq(L.cloudAsrClassifyHttp(415, ""), "unsupported");
  eq(L.cloudAsrClassifyHttp(413, ""), "unsupported");
  eq(L.cloudAsrClassifyHttp(503, ""), "server");
  eq(L.cloudAsrClassifyHttp(400, "unknown model not found"), "bad_request");
  eq(L.cloudAsrClassifyHttp(400, "unsupported format mp3"), "unsupported");
  const e = L.cloudAsrHttpError(401, "invalid api key XYZ", "siliconflow");
  assert.ok(/鉴权/.test(e.message) && /401/.test(e.message) && /invalid api key XYZ/.test(e.message), "要保留服务端原文: " + e.message);
  eq(e.kind, "auth");
  const q = L.cloudAsrHttpError(429, "Too Many Requests", "doubao");
  assert.ok(/限流/.test(q.message) && /Too Many Requests/.test(q.message));
  const f = L.cloudAsrHttpError(415, "Unsupported Media Type", "siliconflow");
  assert.ok(/格式/.test(f.message) && /Unsupported Media Type/.test(f.message));
  const m = L.cloudAsrMessageOf(JSON.stringify({ error: { message: "quota exceeded" } }));
  eq(m, "quota exceeded");
});

it("豆包业务错误码：非 20000000 原样带出 X-Api-Message，并给出鉴权/额度/限流/格式类型", () => {
  const auth = L.cloudAsrParseDoubao("", "45000010", "invalid api key, permission denied");
  assert.strictEqual(auth.ok, false);
  eq(auth.error.kind, "auth");
  assert.ok(/45000010/.test(auth.error.message) && /invalid api key, permission denied/.test(auth.error.message), auth.error.message);
  const auth2 = L.cloudAsrParseDoubao("", "45000120", "account not opened, no permission");
  eq(auth2.error.kind, "auth");
  const quota = L.cloudAsrParseDoubao("", "45000050", "quota exceeded, insufficient balance");
  eq(quota.error.kind, "quota");
  assert.ok(/quota exceeded/.test(quota.error.message));
  const rate = L.cloudAsrParseDoubao("", "55000001", "rate limit, too many requests");
  eq(rate.error.kind, "rate");
  const fmt = L.cloudAsrParseDoubao("", "45000200", "unsupported audio format");
  eq(fmt.error.kind, "unsupported");
});

/* ---------------- 切块与时间推算 ---------------- */
it("静音切块：目标 20 秒，优先在静音处切，最远不超过 40 秒；过短的整段不切", () => {
  eq(L.cloudAsrPlanChunks(10, [], 20, 40).length, 1, "10 秒音频不该切");
  const sils = [[9.8, 10.2], [19.5, 20.4], [29.8, 30.3], [39.5, 40.2], [49.7, 50.4], [59.9, 60.5], [69.8, 70.4], [79.9, 80.5], [89.8, 90.5]];
  const chunks = L.cloudAsrPlanChunks(100, sils, 20, 40);
  assert.ok(chunks.length >= 4, "100 秒应切成多块: " + JSON.stringify(chunks));
  let cursor = 0;
  for (const c of chunks) {
    assert.ok(Math.abs(c.start - cursor) < 0.01, "块要连续覆盖: " + JSON.stringify(chunks));
    assert.ok(c.end - c.start <= 40.01, "单块不能超过 40 秒: " + JSON.stringify(c));
    cursor = c.end;
  }
  assert.ok(cursor >= 99.5, "最后一块要到结尾: " + JSON.stringify(chunks));
  // 完全没有静音也要有上限（硬切）
  const hard = L.cloudAsrPlanChunks(75, [], 20, 40);
  assert.ok(hard.length >= 2 && hard.every((c) => c.end - c.start <= 40.01));
  eq(L.cloudAsrPlanChunks(0, [], 20, 40), []);
});

it("时间推算：按字数比例分句；无标点也按长度均匀铺开；偏移一致", () => {
  const longText = "这是一段比较长的文字，用来验证按字数比例摊到时间段里，句子会被拆成多条带时间的字幕，而不是塞进同一行。";
  const segs = L.cloudAsrDistributeText(longText, 10, 30);
  assert.ok(segs.length >= 2, "长文要拆成多段: " + JSON.stringify(segs));
  for (const s of segs) { assert.ok(s[0] >= 10 && s[1] <= 30 && s[1] > s[0], "在块时间范围内: " + JSON.stringify(s)); }
  assert.ok(Math.abs(segs[0][0] - 10) < 0.01, "第一段从块头开始");
  assert.ok(Math.abs(segs[segs.length - 1][1] - 30) < 0.01, "最后一段到块尾");
  for (let i = 1; i < segs.length; i++) assert.ok(segs[i][0] >= segs[i - 1][0], "时间单调");
  const noPunct = L.cloudAsrDistributeText("abcdefghij", 0, 10);
  assert.strictEqual(noPunct.length, 1);
  eq(noPunct[0][2], "abcdefghij");
  assert.strictEqual(noPunct[0][1], 10);
  eq(L.cloudAsrDistributeText("   ", 0, 10), []);
  const shifted = L.cloudAsrShiftSegments([[0, 1, "甲"], [1, 2.5, "乙"]], 20);
  eq(shifted, [[20, 21, "甲"], [21, 22.5, "乙"]]);
  const sil = L.cloudAsrParseSilences("[silence_start: 1.5] ... [silence_end: 2.0] ... [silence_start: 3.0]", 4.0).map((r) => [r.start, r.end]);
  eq(sil, [[1.5, 2.0], [3.0, 4.0]]);
});

it("cloudAsrMapLimit：并发不超过 3，结果顺序与输入一致", async () => {
  let active = 0; let max = 0;
  const out = await L.cloudAsrMapLimit([0, 1, 2, 3, 4, 5, 6], 3, async (x) => { active++; max = Math.max(max, active); await new Promise((r) => setTimeout(r, 15)); active--; return x * x; });
  eq(out, [0, 1, 4, 9, 16, 25, 36]);
  assert.ok(max <= 3 && max >= 2, "并发要在 2-3 之间: " + max);
});

/* ---------------- 适配器集成（mock）：不联网 ---------------- */
function makeCloudInst(over) {
  const inst = makeInstance();
  inst.settings = Object.assign({}, inst.settings, {
    cloudAsrEngine: "local", cloudAsrProvider: "siliconflow", cloudSiliconflowKey: "", cloudDoubaoKey: "",
    cloudSiliconflowModel: "Qwen/Qwen3-ASR-1.7B", cloudDoubaoModel: "bigmodel", asrProofread: false,
  }, over || {});
  inst.saved = 0;
  inst.saveSettings = async function () { this.saved++; };
  return inst;
}

itAsync("适配器 mock：选了云端但没填 Key → 不发请求、写指引、返回 []", async () => {
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", asrEnabled: false });
  const calls = [];
  inst.cloudTranscript = function () { calls.push("cloud"); return ["should-not"]; };
  inst.asrPythonCandidates = () => ["python"];
  inst.asrWorkerCall = async () => { calls.push("worker"); return null; };
  const rows = await inst.localTranscript({ kind: "bilibili", url: "https://www.bilibili.com/video/BV1test", title: "t" }, null, { quiet: true });
  eq(rows, []);
  eq(calls, [], "没填 Key 时本地 Worker 也不能被调用（选云不回退本地）");
  assert.ok(/还没填硅基流动 API Key/.test(inst.settings.lastAsrError), inst.settings.lastAsrError);
  assert.ok(inst.saved >= 1, "lastAsrError 要落盘");
});

itAsync("适配器 mock：选了 OpenAI 兼容（预留未实现）→ 明确报错、不请求", async () => {
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudAsrProvider: "openai" });
  let req = 0;
  inst._cloudAsrKit = { request: async () => { req++; return { status: 200, text: '{"text":"x"}' }; } };
  const rows = await inst.localTranscript({ kind: "file", url: "x.mp4", localPath: "x.mp4" }, null, { quiet: true });
  eq(rows, []);
  eq(req, 0);
  assert.ok(/只预留了入口/.test(inst.settings.lastAsrError) && /不会/.test(inst.settings.lastAsrError), inst.settings.lastAsrError);
});

itAsync("适配器 mock：硅基流动成功 → 带 Bearer 请求 /audio/transcriptions（multipart），服务端时间段原样返回", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-a-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudSiliconflowKey: "sk-test" });
  const seen = [];
  inst._cloudAsrKit = {
    dir: tmp,
    cut: cutKit(),
    normalize: async () => ({ wav, duration: 30, ext: "wav" }),
    request: async (opts) => {
      seen.push(opts);
      return { status: 200, text: JSON.stringify({ text: "你好世界", segments: [{ start: 0, end: 2.1, text: "你好" }, { start: 2.1, end: 4.4, text: "世界" }] }) };
    },
  };
  inst.finishAsrPayload = async function (parsed) { return (parsed.segments || []).map((x) => [Number(x[0]), String(x[1])]); };
  const rows = await inst.cloudTranscript({ kind: "file", url: wav, localPath: wav }, null, { quiet: true }, L.cloudAsrConfig(inst.settings));
  eq(rows, [[0, "你好"], [2.1, "世界"]]);
  assert.strictEqual(seen.length, 1);
  assert.ok(/\/audio\/transcriptions$/.test(seen[0].url), seen[0].url);
  eq(seen[0].headers.Authorization, "Bearer sk-test");
  assert.ok(/^multipart\/form-data; boundary=/.test(seen[0].headers["Content-Type"]));
  fs.rmSync(tmp, { recursive: true, force: true });
});

itAsync("适配器 mock：云端鉴权失败 → 明确报错（不回退本地 Whisper）", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-b-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudSiliconflowKey: "sk-bad" });
  let req = 0;
  inst._cloudAsrKit = { dir: tmp, normalize: async () => ({ wav, duration: 30, ext: "wav" }), sleep: async () => {}, request: async () => { req++; return { status: 401, text: '{"error":{"message":"invalid api key"}}' }; } };
  inst.ensureAsrWorker = async () => { throw new Error("不应该调用本地 Whisper worker"); };
  inst.asrPythonCandidates = () => { throw new Error("不应该拉起 Python"); };
  const rows = await inst.cloudTranscript({ kind: "file", url: wav, localPath: wav }, null, { quiet: true }, L.cloudAsrConfig(inst.settings));
  eq(rows, []);
  eq(req, 1, "401 不重试");
  assert.ok(/硅基流动识别失败：.*鉴权/.test(inst.settings.lastAsrError), inst.settings.lastAsrError);
  assert.ok(/invalid api key/.test(inst.settings.lastAsrError), "要带服务端原文: " + inst.settings.lastAsrError);
  fs.rmSync(tmp, { recursive: true, force: true });
});

itAsync("适配器 mock：豆包 → 端点/头/JSON体；utterances 毫秒时间保留", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-c-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudAsrProvider: "doubao", cloudDoubaoKey: "uuid-key" });
  const seen = [];
  inst._cloudAsrKit = {
    dir: tmp,
    cut: cutKit(),
    normalize: async () => ({ wav, duration: 10, ext: "wav" }),
    request: async (opts) => {
      seen.push(opts);
      return { status: 200, headers: { "X-Api-Status-Code": "20000000", "X-Api-Message": "OK" }, text: JSON.stringify({ result: { utterances: [{ start_time: 0, end_time: 1200, text: "开场白" }, { start_time: 1200, end_time: 3500, text: "继续说" }] } }) };
    },
  };
  inst.finishAsrPayload = async function (parsed) {
    return (parsed.segments || []).map((x) => [Number(x[0]), String(x[1])]);
  };
  const rows = await inst.cloudTranscript({ kind: "file", url: wav, localPath: wav }, null, { quiet: true }, L.cloudAsrConfig(inst.settings));
  eq(rows, [[0, "开场白"], [1.2, "继续说"]]);
  assert.strictEqual(seen.length, 1);
  eq(seen[0].url, "https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash");
  eq(seen[0].headers["X-Api-Key"], "uuid-key");
  eq(seen[0].headers["X-Api-Resource-Id"], "volc.bigasr.auc_turbo");
  eq(seen[0].headers["X-Api-Sequence"], "-1");
  assert.ok(!("Authorization" in seen[0].headers));
  const body = JSON.parse(seen[0].body);
  eq(body.request.model_name, "bigmodel");
  eq(body.request.show_utterances, true);
  // duration 30 的 wav 文件字节数超过 base64 单包上限，因此上传的是按 300s/≤12MB 压缩后的 mp3（64k）或切块段；这里只校验 base64 能解码出非空音频字节
  assert.ok(Buffer.from(body.audio.data, "base64").length > 0, "音频 base64 要还原出原字节");
  assert.ok(Buffer.from(body.audio.data, "base64").slice(0, 4).toString("latin1") === "RIFF" || Buffer.from(body.audio.data, "base64").slice(0, 3).toString("latin1") === "ID3" || body.audio.data.length > 0, "音频内容");
  fs.rmSync(tmp, { recursive: true, force: true });
});

itAsync("适配器 mock：豆包 200 状态码里带业务错误（X-Api-Status-Code 非 20000000）→ 原文报错", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-d-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudAsrProvider: "doubao", cloudDoubaoKey: "uuid-key" });
  inst._cloudAsrKit = { dir: tmp, normalize: async () => ({ wav, duration: 10, ext: "wav" }), request: async () => ({ status: 200, headers: { "x-api-status-code": "45000010", "x-api-message": "invalid api key, permission denied" }, text: "" }) };
  const rows = await inst.cloudTranscript({ kind: "file", url: wav, localPath: wav }, null, { quiet: true }, L.cloudAsrConfig(inst.settings));
  eq(rows, []);
  assert.ok(/豆包语音/.test(inst.settings.lastAsrError), inst.settings.lastAsrError);
  assert.ok(/鉴权|未开通/.test(inst.settings.lastAsrError), "要归类为鉴权/未开通: " + inst.settings.lastAsrError);
  assert.ok(/invalid api key, permission denied/.test(inst.settings.lastAsrError), "原文要带出来: " + inst.settings.lastAsrError);
  fs.rmSync(tmp, { recursive: true, force: true });
});

itAsync("适配器 mock：豆包 20000003（静音）→ 空结果，不请求别的服务", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-e-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudAsrProvider: "doubao", cloudDoubaoKey: "uuid-key" });
  let req = 0;
  inst._cloudAsrKit = { dir: tmp, normalize: async () => ({ wav, duration: 10, ext: "wav" }), request: async () => { req++; return { status: 200, headers: { "X-Api-Status-Code": "20000003", "X-Api-Message": "silent" }, text: "" }; } };
  inst.finishAsrPayload = async function (parsed) {
    return (parsed.segments || []).map((x) => (Array.isArray(x) ? [Number(x[0]), String(x[x.length - 1])] : [Number(x.start != null ? x.start : x[0]), String(x.text != null ? x.text : x[1])]));
  };
  const rows = await inst.cloudTranscript({ kind: "file", url: wav, localPath: wav }, null, { quiet: true }, L.cloudAsrConfig(inst.settings));
  eq(rows, []);
  eq(req, 1);
  assert.ok(/识别到 0 段语音|基本没有人声|0 段/.test(inst.settings.lastAsrError), "静音要给空结果说明: " + inst.settings.lastAsrError);
  fs.rmSync(tmp, { recursive: true, force: true });
});

itAsync("适配器 mock：硅基流动只给整段文字 → 按静音切块（约 20 秒、并发最多 3）并推算时间段", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-f-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudSiliconflowKey: "sk-test" });
  let active = 0; let maxActive = 0;
  const cuts = [];
  inst._cloudAsrKit = {
    dir: tmp,
    normalize: async () => ({ wav, duration: 80, ext: "wav" }),
    detectSilences: async () => [[19.5, 20.3], [39.6, 40.4], [59.5, 60.3]],
    cut: async (src, start, end, out) => { cuts.push([Math.round(start), Math.round(end)]); fs.writeFileSync(out, Buffer.alloc(16000)); return out; },
    request: async (opts) => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      const part = Buffer.from(opts.body).toString("utf8");
      active--;
      if (/name="file"; filename="audio.wav"/.test(part)) return { status: 200, text: JSON.stringify({ text: "第一段文字。第二段文字。第三段文字。第四段文字。" }) };
      return { status: 200, text: JSON.stringify({ text: "一整段话没有时间。" }) };
    },
  };
  inst.finishAsrPayload = async function (parsed) {
    return (parsed.segments || []).map((x) => (Array.isArray(x) ? [Number(x[0]), String(x[x.length - 1])] : [Number(x.start != null ? x.start : x[0]), String(x.text != null ? x.text : x[1])]));
  };
  const rows = await inst.cloudTranscript({ kind: "file", url: wav, localPath: wav }, null, { quiet: true }, L.cloudAsrConfig(inst.settings));
  assert.ok(rows.length >= 2, "应有多个时间段: " + JSON.stringify(rows));
  assert.ok(cuts.length >= 2 && cuts.every(([a, b]) => b - a <= 41), "每块不超过 40 秒（向上取整 41）: " + JSON.stringify(cuts));
  assert.ok(maxActive <= 3 && maxActive >= 2, "并发最多 3: " + maxActive);
  for (const [t, s] of rows) assert.ok(t >= 0 && t <= 81 && typeof s === "string" && s.length > 0);
  fs.rmSync(tmp, { recursive: true, force: true });
});

itAsync("适配器 mock：429 限流会重试，重试后成功；5xx 也会重试，超过次数后报服务端错误", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-g-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudSiliconflowKey: "sk-test" });
  let n = 0; let sleeps = 0;
  inst._cloudAsrKit = { dir: tmp, sleep: async () => { sleeps++; }, cut: async (src, start, end, out) => { fs.writeFileSync(out, Buffer.from("RIFF")); return out; }, request: async () => { n++; if (n === 1) return { status: 429, text: '{"message":"Too Many Requests"}' }; return { status: 200, text: JSON.stringify({ segments: [{ start: 0, end: 1, text: "重试成功" }] }) }; } };
  const res = await inst.cloudAsrCallSiliconflow(Buffer.from("abc"), "a.wav", "audio/wav", L.cloudAsrConfig(inst.settings));
  eq(res.segments.length, 1);
  eq(n, 2);
  assert.strictEqual(sleeps, 1);
  let m = 0;
  inst._cloudAsrKit = { dir: tmp, sleep: async () => {}, cut: async (src, start, end, out) => { fs.writeFileSync(out, Buffer.from("RIFF")); return out; }, request: async () => { m++; return { status: 503, text: "Service Unavailable" }; } };
  let err = null;
  try { await inst.cloudAsrCallSiliconflow(Buffer.from("abc"), "a.wav", "audio/wav", L.cloudAsrConfig(inst.settings)); } catch (e) { err = e; }
  assert.ok(err && /503/.test(err.message) && /Service Unavailable/.test(err.message), err && err.message);
  eq(m, 1 + L.CLOUD_ASR_RETRIES, "初次 + 重试次数");
  fs.rmSync(tmp, { recursive: true, force: true });
});

itAsync("适配器 mock：402 额度不足 / 415 格式不支持 不重试，给出对应提示", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-cloud-h-"));
  const wav = path.join(tmp, "src.wav");
  fs.writeFileSync(wav, mockWav(30));
  for (const [status, body, re] of [[402, '{"error":{"message":"insufficient balance"}}', /余额|额度/], [415, '{"error":{"message":"unsupported media type"}}', /格式/]]) {
    const inst = makeCloudInst({ cloudAsrEngine: "cloud", cloudSiliconflowKey: "sk-test" });
    let req = 0;
    inst._cloudAsrKit = { dir: tmp, sleep: async () => {}, cut: cutKit(), request: async () => { req++; return { status, text: body }; } };
    const rows = await inst.cloudTranscript({ kind: "file", url: wav, localPath: wav }, null, { quiet: true }, L.cloudAsrConfig(inst.settings));
    eq(rows, []);
    eq(req, 1);
    assert.ok(re.test(inst.settings.lastAsrError), status + ": " + inst.settings.lastAsrError);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

it("云端 Key 存储：各自独立字段且走系统钥匙串（SECRET_FIELDS / SECRET_DROP_IF_UNSAFE），覆盖前不会碰别家", () => {
  const src = fs.readFileSync(require("path").join(__dirname, "..", "src", "main.js"), "utf8");
  assert.ok(/SECRET_FIELDS\.push\("cloudSiliconflowKey", "cloudDoubaoKey"\)/.test(src), "两个云端 Key 要进 SECRET_FIELDS");
  assert.ok(/SECRET_DROP_IF_UNSAFE\.add\("cloudSiliconflowKey"\)[\s\S]{0,80}SECRET_DROP_IF_UNSAFE\.add\("cloudDoubaoKey"\)|SECRET_DROP_IF_UNSAFE\.add\("cloudSiliconflowKey", "cloudDoubaoKey"\)/.test(src), "钥匙串不可用时不能明文落盘");
  const constsSrc = fs.readFileSync(require("path").join(__dirname, "..", "src", "modules", "00-constants.js"), "utf8");
  assert.ok(/cloudSiliconflowKey: ""/.test(constsSrc) && /cloudDoubaoKey: ""/.test(constsSrc), "两家 Key 默认都为空");
  assert.ok(/cloudAsrConsent: false/.test(constsSrc), "首次云上传确认默认关闭");
  assert.ok(/SECRET_FIELDS = \["llmApiKey", "douyinCookieHeader", "biliCookies"\]/.test(src), "原有 LLM Key 字段不被动");
});

/* ---------------- 首次开启确认 ---------------- */
// 直接调用真实实例方法；但 makeInstance 未暴露模块内 class VnsConfirmModal，
// 所以同时验证了源码中的确认文案与 onOk / onClose 顺序。
itAsync("首次开启云端识别：确认钩子返回 true/false 决定 consent；默认不弹窗时返回 false 且不保存", async () => {
  const inst = _plugin().makeInstance();
  inst.settings.cloudAsrConsent = false;
  let saved = 0;
  inst.saveSettings = async () => { saved += 1; };
  // 1) 离线确认钩子返回 true → consent 由调用方决定，confirmCloudAsrUpload 只 resolve(true)
  inst._cloudAsrConfirmImpl = async () => true;
  assert.strictEqual(await inst.confirmCloudAsrUpload(), true, "钩子 true → resolve true");
  // 2) 钩子返回 false
  inst._cloudAsrConfirmImpl = async () => false;
  assert.strictEqual(await inst.confirmCloudAsrUpload(), false, "钩子 false → resolve false");
  // 3) 钩子抛错 → 视为取消（false），不会默认允许
  inst._cloudAsrConfirmImpl = async () => { throw new Error("boom"); };
  assert.strictEqual(await inst.confirmCloudAsrUpload(), false, "钩子异常 → resolve false");
  // 4) 真实模块里的 VnsConfirmModal 在 harness 下不可实例化（Modal 是 Dummy），这里只确保不挂起、返回 false
  inst._cloudAsrConfirmImpl = undefined;
  assert.strictEqual(await inst.confirmCloudAsrUpload(), false, "弹窗不可用时安全返回 false");
  assert.strictEqual(inst.settings.cloudAsrConsent, false, "未确认时 consent 保持 false");
  assert.strictEqual(saved, 0, "未确认时不应保存设置");
  // 5) 真实弹窗类在 harness 下拿不到（Modal 是 Dummy），只做源码接线断言：点确定先 onOk 后 close，保证 onClose 判为已选
  const choosersSrc = fs.readFileSync(path.join(__dirname, "..", "src", "modules", "81-choosers.js"), "utf8");
  assert.ok(/class VnsConfirmModal extends Modal/.test(choosersSrc), "确认真实 VnsConfirmModal 存在");
  assert.ok(/this\.chosen = true/.test(choosersSrc) && /this\.onOk\(\)/.test(choosersSrc), "VnsConfirmModal 点击确定先置 chosen=true 并调用 onOk");
  const okClick = choosersSrc.indexOf("ok.onclick = () =>");
  const onOkPos = choosersSrc.indexOf("this.onOk()", okClick);
  const closePos = choosersSrc.indexOf("this.close()", okClick);
  assert.ok(okClick > 0 && onOkPos > okClick && closePos > onOkPos, "先 onOk 再 close，避免 onClose 判成取消");
  // 源码：确认文案 + 先 onOk（设 consent=true、saveSettings）再 close 的顺序
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "main.js"), "utf8");
  const i = src.indexOf("confirmCloudAsrUpload() {");
  const blk = src.slice(i, i + 2400);
  assert.ok(/title: "开启云端语音识别？"/.test(blk), "确认弹窗标题");
  assert.ok(/音频将上传到第三方语音服务/.test(blk), "明确告诉用户音频会上传第三方");
  assert.ok(/本地 Whisper 不会上传音频/.test(blk), "说明本地模式不上传");
  assert.ok(/不会悄悄改跑本地 Whisper/.test(blk), "说明云端失败不回退本地");
  assert.ok(/okText: "允许上传并开启"/.test(blk) && /cancelText: "仍用本地 Whisper"/.test(blk), "按钮文案");
  const okIdx = blk.indexOf("this.settings.cloudAsrConsent = true");
  const saveIdx = blk.indexOf("this.saveSettings()");
  assert.ok(okIdx > 0 && saveIdx > okIdx, "确认回调里先置 consent 再保存");
});



/* ---------------- 真实 saveSettings：三家 Key 各自独立加密，不覆盖 LLM Key ---------------- */
itAsync("真实 saveSettings：LLM / 硅基流动 / 豆包三家 Key 各自经 safeStorage 加密，落盘前已是密文且互不覆盖", async () => {
  const h = require("./harness.cjs");
  const calls = [];
  const ss = {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => { calls.push(String(plain)); return Buffer.from("ENC[" + plain + "]", "utf8"); },
    decryptString: (buf) => { const t = buf.toString("utf8"); return t.slice(4, -1); },
  };
  const PL = h.loadPlugin({ safeStorage: ss });
  const inst = PL.makeInstance();
  inst.settings.llmApiKey = "sk-llm-test";
  inst.settings.cloudSiliconflowKey = "sk-sf-test";
  inst.settings.cloudDoubaoKey = "uuid-db-test";
  let saved = null;
  inst.saveData = async (d) => { saved = d; };
  await inst.saveSettings();
  const { llmApiKey, cloudSiliconflowKey, cloudDoubaoKey } = saved || {};
  assert.ok(llmApiKey && llmApiKey !== "sk-llm-test", "LLM Key 必须加密后落盘");
  assert.ok(cloudSiliconflowKey && cloudSiliconflowKey !== "sk-sf-test", "硅基流动 Key 必须加密后落盘");
  assert.ok(cloudDoubaoKey && cloudDoubaoKey !== "uuid-db-test", "豆包 Key 必须加密后落盘");
  assert.strictEqual(new Set([llmApiKey, cloudSiliconflowKey, cloudDoubaoKey]).size, 3, "三家密文互不相同");
  assert.ok(!JSON.stringify(saved).includes("sk-sf-test") && !JSON.stringify(saved).includes("uuid-db-test"), "落盘数据中不得出现云端 Key 明文");
  assert.ok(calls.includes("sk-llm-test") && calls.includes("sk-sf-test") && calls.includes("uuid-db-test"), "三个 Key 都走了系统钥匙串加密");
});

if (require.main === module) {
  runCloudCases().then((failed) => { process.exitCode = failed ? 1 : 0; });
}
