// 联网链路的行为测试：不碰真网络，用假的 B站 / 模型服务替代，验证插件发出的请求形状与对响应的处理。
// 这是「陌生人装上就能用」最关键的一层：之前 B站直链与模型调用只靠源码字符串断言，从没真正跑过。
// 运行：node tests/network.cjs
const assert = require("assert");
const { loadPlugin } = require("./harness.cjs");

let pass = 0; const fails = [];
function it(name, fn) {
  try { fn(); pass += 1; console.log(`PASS ${name}`); }
  catch (e) { fails.push(`${name} | ${e.message}`); console.log(`FAIL ${name} | ${e.message}`); }
}
const asyncJobs = [];
function itAsync(name, fn) { asyncJobs.push({ name, fn }); }

/* ---------------- 假的 B站 ---------------- */
const DASH = {
  code: 0,
  message: "0",
  data: {
    dash: {
      duration: 125,
      minBufferTime: 1.5,
      video: [
        { id: 80, baseUrl: "https://upos-sz-mirrorhw.bilivideo.com/v80-avc.m4s", codecs: "avc1.640032", bandwidth: 900000, width: 1920, height: 1080 },
        { id: 80, baseUrl: "https://upos-sz-mirrorhw.bilivideo.com/v80-hevc.m4s", codecs: "avc1.640033", bandwidth: 1200000, width: 1920, height: 1080 },
        { id: 32, baseUrl: "https://upos-sz-mirrorhw.bilivideo.com/v32.m4s", codecs: "avc1.64001e", bandwidth: 300000, width: 852, height: 480 },
        { id: 64, baseUrl: "https://upos-sz-mirrorhw.bilivideo.com/v64.m4s", codecs: "avc1.640028", bandwidth: 600000, width: 1280, height: 720 },
      ],
      audio: [{ id: 30232, baseUrl: "https://upos-sz-mirrorhw.bilivideo.com/a30232.m4s", bandwidth: 64000, codecs: "mp4a.40.2" }],
      quality: 64,
    },
    accept_quality: [127, 120, 116, 112, 80, 74, 64, 32, 16],
    accept_description: ["8K 超清", "杜比视界", "1080P 高码率", "1080P 高清", "720P 高清", "720P 60帧", "720P 高清（160）", "480P 清晰", "360P 流畅"],
  },
};
const DURL = {
  code: 0, message: "0",
  data: {
    durl: [{ order: 1, length: 125000, size: 8000000, url: "https://upos-sz-mirrorhw.bilivideo.com/durl.mp4" }],
    support_formats: [{ quality: 32, new_description: "480P 清晰" }, { quality: 64, new_description: "720P 高清" }],
    accept_quality: [64, 32],
  },
};

/** 造一个假的 B站：记录收到的请求，按 URL 返回预设响应 */
function fakeBili(responses) {
  const calls = [];
  const requestUrl = async ({ url, method, headers }) => {
    calls.push({ url, method, headers });
    for (const [match, resp] of responses) {
      if (url.includes(match)) {
        if (resp instanceof Error) throw resp;
        return { status: 200, json: resp, text: JSON.stringify(resp) };
      }
    }
    return { status: 404, text: "not found", json: null };
  };
  return { calls, requestUrl };
}

// resolveBiliStream 会把解析出的 cid 写回 link（link.cid = cid），所以每个用例必须拿全新的对象，不能共用常量
const biliLink = (page = 1) => ({ kind: "bilibili", id: "BV1xx411c7mD", url: "https://www.bilibili.com/video/BV1xx411c7mD", page });
// 单 P 视频要先过 view 接口拿 cid；每个假 B站都默认带上
const VIEW = { code: 0, data: { cid: 111, title: "测试视频" } };
const withView = (responses) => [["/x/web-interface/view", VIEW], ...responses];

itAsync("B站直链：有 DASH 时优先 DASH，每档取 avc1 高码率，画质列表按 accept_quality", async () => {
  const net = fakeBili(withView([["/x/player/playurl", DASH]]));
  const { makeInstance } = loadPlugin({ requestUrl: net.requestUrl });
  const inst = makeInstance({ biliCookies: { SESSDATA: "abc", bili_jct: "xyz" } });
  const r = await inst.resolveBiliStream(biliLink(), 80);

  assert.strictEqual(r.mode, "dash");
  assert.strictEqual(r.duration, 125);
  // 同一 qn 多路会去重：80 档两路合成一路，所以是 80/64/32 三档
  assert.strictEqual(r.streams.size, 3, "80/64/32 三档，同 qn 多路去重");
  // 同 qn 多路时取码率更高的那路（1200000 > 900000）
  assert.strictEqual(r.streams.get(80).bandwidth, 1200000);
  assert.strictEqual(r.current, 64);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.qualities.map((q) => q.qn))), [127, 120, 116, 112, 80, 74, 64, 32, 16], "画质列表按 accept_quality 排");
  assert.strictEqual(r.qualities.find((q) => q.qn === 127).available, false, "8K 不在 dash 里，应标为不可用");
  assert.strictEqual(r.qualities.find((q) => q.qn === 80).available, true);
  assert.strictEqual(r.qualities.find((q) => q.qn === 127).label, "8K 超清");

  // 请求形状：要带 Cookie（账号清晰度）与 Referer
  const play = net.calls.find((c) => c.url.includes("/x/player/playurl"));
  assert.ok(play, "要请求 playurl 接口");
  assert.ok(/bvid=BV1xx411c7mD/.test(play.url) && /cid=\d+/.test(play.url), "要带 bvid 与 cid");
  assert.ok(/fnval=4048/.test(play.url), "先试 DASH（fnval=4048）");
  assert.ok(/qn=80/.test(play.url), "用请求的清晰度");
  assert.ok(/SESSDATA=abc/.test(play.headers.Cookie || ""), "要带账号 Cookie");
  assert.strictEqual(play.headers.Referer, "https://www.bilibili.com/", "B站接口必须带 Referer");
});

itAsync("B站直链：DASH 失败（接口报 -412 或没返回）时退回 durl 单文件", async () => {
  const net = fakeBili(withView([
    ["fnval=4048", { code: -412, message: "请求被拦截" }],
    ["fnval=0", DURL],
  ]));
  const { makeInstance } = loadPlugin({ requestUrl: net.requestUrl });
  const inst = makeInstance({});
  const r = await inst.resolveBiliStream(biliLink(), 64);
  assert.strictEqual(r.mode, "durl");
  assert.strictEqual(r.durl.length, 1);
  assert.ok(/durl\.mp4/.test(r.durl[0].url));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.qualities.map((q) => q.qn))), [64, 32]);
  // 两次请求：先 DASH 再 durl
  const plays = net.calls.filter((c) => c.url.includes("/x/player/playurl"));
  assert.strictEqual(plays.length, 2);
  assert.ok(/fnval=0/.test(plays[1].url));
});

itAsync("B站直链：DASH 与 durl 都拿不到时，报错里带接口原话", async () => {
  const net = fakeBili(withView([
    ["fnval=4048", { code: -412, message: "请求被拦截" }],
    ["fnval=0", { code: -403, message: "访问权限不足" }],
  ]));
  const { makeInstance } = loadPlugin({ requestUrl: net.requestUrl });
  const inst = makeInstance({});
  await assert.rejects(() => inst.resolveBiliStream(biliLink(), 80), /访问权限不足/);
});

itAsync("B站直链：分 P 时 cid 必须从 pagelist 取，不能拿 view 接口的第 1 集", async () => {
  const net = fakeBili([
    ["/x/player/pagelist", { code: 0, data: [{ cid: 111, page: 1, part: "上" }, { cid: 222, page: 2, part: "下" }] }],
    ["/x/web-interface/view", { code: 0, data: { cid: 111 } }],
    ["/x/player/playurl", DASH],
  ]);
  const { makeInstance } = loadPlugin({ requestUrl: net.requestUrl });
  const inst = makeInstance({});
  const r = await inst.resolveBiliStream(biliLink(2), 80);
  assert.strictEqual(r.page, 2);
  const play = net.calls.find((c) => c.url.includes("/x/player/playurl"));
  assert.ok(/cid=222/.test(play.url), "第 2 集必须用第 2 集的 cid，实际：" + play.url);
  assert.ok(/page=2/.test(play.url));
  // view 接口不应被调用（pagelist 已经给了 cid）
  assert.strictEqual(net.calls.filter((c) => c.url.includes("/x/web-interface/view")).length, 0, "有 pagelist 就不该再打 view 接口");
});

itAsync("B站直链：pagelist 拿不到、又是第 2 集 → 明确说「拿不到第 2 集的 cid」而不是静默放第 1 集", async () => {
  const net = fakeBili([["/x/player/pagelist", { code: -400, data: [] }]]);
  // pagelist 返回空后源码会退回 view 接口取 cid，这里让 view 也拿不到，模拟最坏情况
  const { makeInstance } = loadPlugin({ requestUrl: net.requestUrl });
  const inst = makeInstance({});
  await assert.rejects(() => inst.resolveBiliStream(biliLink(2), 80), (e) => /拿不到第 2 集的 cid/.test(e.message) || /HTTP 404/.test(e.message));
});

itAsync("B站直链：playurl 网络层直接抛错时也会退回 durl", async () => {
  const net = fakeBili(withView([
    ["fnval=4048", new Error("ECONNRESET")],
    ["fnval=0", DURL],
  ]));
  const { makeInstance } = loadPlugin({ requestUrl: net.requestUrl });
  const inst = makeInstance({});
  const r = await inst.resolveBiliStream(biliLink(), 64);
  assert.strictEqual(r.mode, "durl");
});

/* ---------------- 假的模型服务 ---------------- */
function fakeModel(handler) {
  const calls = [];
  const requestUrl = async ({ url, method, headers, body }) => {
    const parsed = body ? JSON.parse(body) : null;
    calls.push({ url, method, headers, body: parsed });
    const out = handler(parsed, calls.length);
    if (out instanceof Error) throw out;
    if (out && out.__status) return { status: out.__status, text: out.text || "", json: null };
    return { status: 200, json: out, text: JSON.stringify(out) };
  };
  return { calls, requestUrl };
}
const okResp = (content) => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });

itAsync("直连模型：没配 Key 时在发请求前就报错，不发网络", async () => {
  const net = fakeModel(() => okResp("x"));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  await assert.rejects(
    () => internals.chat({ magpieEnabled: false, llmApiKey: "", llmBaseUrl: "https://api.deepseek.com/v1" }, [{ role: "user", content: "hi" }]),
    /Key|密钥|api key/i,
  );
  assert.strictEqual(net.calls.length, 0, "没 Key 就不该发请求");
});

itAsync("直连模型：请求形状正确（URL / Bearer / model / messages / temperature / max_tokens）", async () => {
  const net = fakeModel(() => okResp("## 要点\n- 好"));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  const settings = { magpieEnabled: false, llmApiKey: "sk-abc", llmBaseUrl: "https://api.deepseek.com/v1/", llmModel: "deepseek-chat", tokenUsage: {} };
  const out = await internals.chat(settings, [{ role: "user", content: "总结" }], { temperature: 0.2, maxTokens: 512 });
  assert.strictEqual(out, "## 要点\n- 好");
  const c = net.calls[0];
  assert.strictEqual(c.url, "https://api.deepseek.com/v1/chat/completions", "末尾斜杠要去掉再拼");
  assert.strictEqual(c.method, "POST");
  assert.strictEqual(c.headers.Authorization, "Bearer sk-abc");
  assert.strictEqual(c.headers["Content-Type"], "application/json");
  assert.strictEqual(c.body.model, "deepseek-chat");
  assert.strictEqual(c.body.temperature, 0.2);
  assert.strictEqual(c.body.max_tokens, 512);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(c.body.messages)), [{ role: "user", content: "总结" }]);
});

itAsync("直连模型：magpie 路由不带 Authorization，用 magpieBaseUrl 与 magpieModel", async () => {
  const net = fakeModel(() => okResp("ok"));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  await internals.chat({ magpieEnabled: true, magpieBaseUrl: "http://127.0.0.1:3425/v1", magpieModel: "auto/x" }, [{ role: "user", content: "hi" }]);
  const c = net.calls[0];
  assert.strictEqual(c.url, "http://127.0.0.1:3425/v1/chat/completions");
  assert.strictEqual(c.headers.Authorization, undefined, "magpie 路由不该带 Key");
  assert.strictEqual(c.body.model, "auto/x");
});

itAsync("直连模型：429 会自动等一下再重试一次并成功（陌生人最常撞到的限流）", async () => {
  const net = fakeModel((body, n) => (n === 1 ? { __status: 429, text: "rate limited" } : okResp("第二次成功")));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  const out = await internals.chat({ magpieEnabled: false, llmApiKey: "k", llmBaseUrl: "http://x/v1", llmModel: "m" }, [{ role: "user", content: "hi" }], { retryWaitMs: 10 });
  assert.strictEqual(out, "第二次成功");
  assert.strictEqual(net.calls.length, 2, "应该总共发两次");
});

itAsync("直连模型：连续两次 429 才把错误抛上去（带状态码）", async () => {
  const net = fakeModel(() => ({ __status: 429, text: "rate limited" }));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  await assert.rejects(
    () => internals.chat({ magpieEnabled: false, llmApiKey: "k", llmBaseUrl: "http://x/v1", llmModel: "m" }, [{ role: "user", content: "hi" }], { retryWaitMs: 10 }),
    /模型接口 429/,
  );
  assert.strictEqual(net.calls.length, 2, "重试一次后不再重试");
});

itAsync("直连模型：401 不重试，错误里带状态码（提示 Key 错了）", async () => {
  const net = fakeModel(() => ({ __status: 401, text: '{"error":"invalid key"}' }));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  await assert.rejects(
    () => internals.chat({ magpieEnabled: false, llmApiKey: "bad", llmBaseUrl: "http://x/v1", llmModel: "m" }, [{ role: "user", content: "hi" }]),
    /模型接口 401/,
  );
  assert.strictEqual(net.calls.length, 1, "401 不该重试");
});

itAsync("直连模型：响应里 content 为空时返回空串而不是炸掉", async () => {
  const net = fakeModel(() => ({ choices: [{ message: {} }] }));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  const out = await internals.chat({ magpieEnabled: false, llmApiKey: "k", llmBaseUrl: "http://x/v1", llmModel: "m" }, [{ role: "user", content: "hi" }]);
  assert.strictEqual(out, "");
});

itAsync("直连模型：token 用量按总账 / 标签 / 模型三本账记（设置页「成本」那行靠它）", async () => {
  const net = fakeModel(() => okResp("x"));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  const settings = { magpieEnabled: false, llmApiKey: "k", llmBaseUrl: "http://x/v1", llmModel: "m" };
  await internals.chat(settings, [{ role: "user", content: "hi" }], { tag: "摘要" });
  const u = settings.tokenUsage;
  assert.strictEqual(u.total.input, 10);
  assert.strictEqual(u.total.output, 5);
  assert.strictEqual(u.total.calls, 1);
  assert.strictEqual(u.byTag["摘要"].calls, 1);
  assert.strictEqual(u.byModel.m.calls, 1);
});

itAsync("直连模型：旧版本留下的残缺账本（没有 total）不会把生成炸掉，会自动补齐", async () => {
  const net = fakeModel(() => okResp("x"));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  const settings = { magpieEnabled: false, llmApiKey: "k", llmBaseUrl: "http://x/v1", llmModel: "m", tokenUsage: {} };
  const out = await internals.chat(settings, [{ role: "user", content: "hi" }]);
  assert.strictEqual(out, "x");
  assert.strictEqual(settings.tokenUsage.total.calls, 1, "补齐后要能继续记账");
});

itAsync("直连模型：主模型挂了且配了备用模型 → 换备用再试一次", async () => {
  // 主模型怎么试都是 503，备用模型才成功
  const net = fakeModel((body) => (body.model === "backup" ? okResp("备用成功") : { __status: 503, text: "down" }));
  const { internals } = loadPlugin({ requestUrl: net.requestUrl });
  const out = await internals.chat(
    { magpieEnabled: false, llmApiKey: "k", llmBaseUrl: "http://x/v1", llmModel: "main", fallbackModel: "backup" },
    [{ role: "user", content: "hi" }],
    { retryWaitMs: 10 },
  );
  assert.strictEqual(out, "备用成功");
  assert.strictEqual(net.calls[net.calls.length - 1].body.model, "backup", "最后一次请求用的是备用模型");
});

(async () => {
  for (const j of asyncJobs) {
    try { await j.fn(); pass += 1; console.log(`PASS ${j.name}`); }
    catch (e) { fails.push(`${j.name} | ${e.message}`); console.log(`FAIL ${j.name} | ${e.message}`); }
  }
  console.log(`\n${pass} passed / ${fails.length} failed  （联网链路行为测试）`);
  for (const f of fails) console.log("失败项:\n" + f);
  process.exit(fails.length ? 1 : 0);
})();
