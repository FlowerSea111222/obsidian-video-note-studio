import test from "node:test";
import assert from "node:assert/strict";

// bridge.js talks to the Obsidian plugin over loopback HTTP (global fetch) and
// reads its token from chrome.storage.local (lib/browser.js). Install a fake
// chrome API and a programmable fetch before the module is imported.
const store = new Map();
const permissions = { requested: [], contains: [], requestResult: true, containsResult: true, requestThrows: false, containsThrows: false };
globalThis.chrome = {
  runtime: { id: "ext-test-id", lastError: null, getManifest: () => ({ version: "1.1.0" }) },
  storage: {
    local: {
      async get(keys) {
        if (keys == null) return Object.fromEntries(store);
        if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)]));
        if (typeof keys === "string") return store.has(keys) ? { [keys]: store.get(keys) } : {};
        return {};
      },
      async set(items) {
        for (const [key, value] of Object.entries(items)) store.set(key, value);
      },
      async remove(keys) {
        for (const key of Array.isArray(keys) ? keys : [keys]) store.delete(key);
      },
    },
    onChanged: { addListener() {}, removeListener() {} },
  },
  permissions: {
    async request(opts) {
      permissions.requested.push(opts);
      if (permissions.requestThrows) throw new Error("denied");
      return permissions.requestResult;
    },
    async contains(opts) {
      permissions.contains.push(opts);
      if (permissions.containsThrows) throw new Error("denied");
      return permissions.containsResult;
    },
  },
};

const calls = [];
let handler = async () => {
  throw new TypeError("fetch failed");
};
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), opts });
  return await handler(String(url), opts);
};

function json(data, { status = 200, type = "application/json" } = {}) {
  const body = typeof data === "string" ? data : JSON.stringify(data);
  return new Response(body, { status, headers: { "Content-Type": type } });
}

const BRIDGE_HELLO = { app: "video-note-studio", protocol: 1, version: "1.13.6" };

const {
  BridgeError,
  BRIDGE_PROTOCOL,
  BRIDGE_APP_ID,
  BRIDGE_PORTS,
  LOCALHOST_ORIGINS,
  pingBridge,
  discoverBridge,
  requestLocalhostPermission,
  hasLocalhostPermission,
  getBridgeStatus,
  pairBridge,
  disconnectBridge,
  getNoteConfig,
  generateNote,
  collectClipImages,
  sendClip,
  planClipImages,
  previewEnrichClippings,
  runEnrichClippings,
  appendAnnotation,
  checkNotesExist,
  getPluginStatus,
} = await import("../src/lib/bridge.js");
const { __resetSettingsCacheForTests: resetSettingsCache } = await import("../src/lib/settings.js");

function reset() {
  store.clear();
  if (resetSettingsCache) resetSettingsCache();
  calls.length = 0;
  permissions.requested.length = 0;
  permissions.contains.length = 0;
  permissions.requestResult = true;
  permissions.containsResult = true;
  permissions.requestThrows = false;
  permissions.containsThrows = false;
}

function isCode(code) {
  return (e) => e instanceof BridgeError && e.code === code;
}

test("protocol: ping accepts the plugin hello over the loopback port range", async () => {
  reset();
  assert.equal(BRIDGE_PROTOCOL, 1);
  assert.equal(BRIDGE_APP_ID, "video-note-studio");
  assert.equal(BRIDGE_PORTS.length, 10);
  assert.deepEqual([BRIDGE_PORTS[0], BRIDGE_PORTS[9]], [27125, 27134]);
  handler = async () => json(BRIDGE_HELLO);
  const info = await pingBridge(27125, 200);
  assert.equal(info.version, "1.13.6");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://127.0.0.1:27125/v1/ping");
  assert.equal(calls[0].opts.method, "GET");
  assert.equal(calls[0].opts.credentials, "omit");
  assert.equal(calls[0].opts.cache, "no-store");
  assert.equal(calls[0].opts.headers.Authorization, undefined);
  // Older plugins that send the protocol as a numeric string still match.
  handler = async () => json({ app: "video-note-studio", protocol: "1" });
  assert.equal((await pingBridge(27125, 200)).protocol, "1");
});

test("protocol: a different app, a different protocol or a malformed hello is rejected", async () => {
  reset();
  const badHellos = [
    { app: "some-other-tool", protocol: 1 },
    { app: "video-note-studio", protocol: 2 },
    { app: "video-note-studio" },
    { app: "video-note-studio", protocol: null },
    "<html>not json</html>",
    "",
  ];
  for (const hello of badHellos) {
    handler = async () => json(hello);
    await assert.rejects(pingBridge(27125, 200), isCode("NOT_VNS"), JSON.stringify(hello));
  }
});

test("allowlist: discovery prefers the stored port and falls back to the fixed range", async () => {
  reset();
  handler = async (url) => {
    if (url === "http://127.0.0.1:27130/v1/ping") return json(BRIDGE_HELLO);
    throw new TypeError("fetch failed");
  };
  const found = await discoverBridge(27130, 200);
  assert.equal(found.port, 27130);
  assert.equal(found.info.app, "video-note-studio");
  // The stored port is the first probe; the rest of the range is only raced
  // alongside it, never instead of it, and each port is probed once.
  assert.equal(calls[0].url, "http://127.0.0.1:27130/v1/ping");
  const ports = calls.map((c) => new URL(c.url).port);
  assert.equal(new Set(ports).size, ports.length);
  assert.ok(ports.length <= BRIDGE_PORTS.length + 1);
});

test("allowlist: discovery skips non-plugin ports and fails cleanly when nothing answers", async () => {
  reset();
  handler = async (url) => {
    if (url.includes(":27127/")) return json({ app: "some-other-tool", protocol: 1 });
    if (url.includes(":27131/")) return json(BRIDGE_HELLO);
    throw new TypeError("fetch failed");
  };
  const found = await discoverBridge(0, 300);
  assert.equal(found.port, 27131);

  reset();
  handler = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(discoverBridge(0, 200), isCode("BRIDGE_NOT_FOUND"));
  assert.deepEqual(calls.map((c) => new URL(c.url).port), BRIDGE_PORTS.map(String));
  for (const c of calls) assert.match(c.url, /^http:\/\/127\.0\.0\.1:\d+\/v1\/ping$/);
});

test("allowlist: localhost permission only asks for the two loopback origins", async () => {
  reset();
  assert.deepEqual(LOCALHOST_ORIGINS, ["http://127.0.0.1/*", "http://localhost/*"]);
  assert.equal(await requestLocalhostPermission(), true);
  assert.deepEqual(permissions.requested, [{ origins: LOCALHOST_ORIGINS }]);
  assert.equal(await hasLocalhostPermission(), true);
  assert.deepEqual(permissions.contains, [{ origins: LOCALHOST_ORIGINS }]);
  permissions.requestThrows = true;
  permissions.containsThrows = true;
  assert.equal(await requestLocalhostPermission(), false);
  assert.equal(await hasLocalhostPermission(), false);
});

test("auth: pairing rejects an empty code before touching the network", async () => {
  reset();
  await assert.rejects(pairBridge("   "), isCode("EMPTY_CODE"));
  await assert.rejects(pairBridge(), isCode("EMPTY_CODE"));
  assert.equal(calls.length, 0);
});

test("auth: pairing sends the code and client identity and stores the returned token", async () => {
  reset();
  let pairBody = null;
  handler = async (url, opts) => {
    if (url.endsWith("/v1/ping")) return json(BRIDGE_HELLO);
    if (url.endsWith("/v1/pair")) {
      pairBody = JSON.parse(opts.body);
      assert.equal(opts.headers.Authorization, undefined);
      return json({ token: "tok-123", status: { version: "1.13.6" } });
    }
    throw new TypeError("fetch failed");
  };
  const res = await pairBridge(" 123456 ");
  assert.equal(res.token, "tok-123");
  assert.equal(res.port, 27125);
  assert.deepEqual(res.status, { version: "1.13.6" });
  assert.deepEqual(pairBody, {
    code: "123456",
    client: { name: "Video Note Studio 浏览器扩展", version: "1.1.0", id: "ext-test-id" },
  });
  const pairCall = calls.find((c) => c.url.endsWith("/v1/pair"));
  assert.equal(pairCall.url, "http://127.0.0.1:27125/v1/pair");
  assert.equal(pairCall.opts.method, "POST");
  assert.equal(pairCall.opts.headers["Content-Type"], "application/json");
  const saved = store.get("vns.settings");
  assert.equal(saved.bridgeToken, "tok-123");
  assert.equal(saved.bridgePort, 27125);
  assert.equal(saved.bridgeClientId, "ext-test-id");
  assert.ok(saved.bridgeConnectedAt > 0);
});

test("auth: a refused pairing code or a tokenless response does not store anything", async () => {
  reset();
  handler = async (url) => {
    if (url.endsWith("/v1/ping")) return json(BRIDGE_HELLO);
    return json({ error: "bad code", code: "BAD_PAIRING_CODE" }, { status: 400 });
  };
  await assert.rejects(pairBridge("000000"), isCode("BAD_PAIRING_CODE"));
  assert.equal(store.has("vns.settings"), false);

  reset();
  handler = async (url) => {
    if (url.endsWith("/v1/ping")) return json(BRIDGE_HELLO);
    return json({ ok: true });
  };
  await assert.rejects(pairBridge("123456"), isCode("BAD_RESPONSE"));
  assert.equal(store.has("vns.settings"), false);

  reset();
  handler = async (url) => {
    if (url.endsWith("/v1/ping")) return json(BRIDGE_HELLO);
    return json("not json at all");
  };
  await assert.rejects(pairBridge("123456"), isCode("BAD_RESPONSE"));
  assert.equal(store.has("vns.settings"), false);
});

test("auth: authed calls need a stored token and send it as a bearer header to the stored port", async () => {
  reset();
  await assert.rejects(getPluginStatus(), isCode("NOT_PAIRED"));
  assert.equal(calls.length, 0);

  await (await import("../src/lib/settings.js")).saveSettings({ bridgeToken: "tok-9", bridgePort: 27128 });
  handler = async (url) => {
    assert.equal(url, "http://127.0.0.1:27128/v1/status");
    return json({ vault: "vault", version: "1.13.6" });
  };
  const status = await getPluginStatus();
  assert.equal(status.vault, "vault");
  assert.equal(calls[0].opts.headers.Authorization, "Bearer tok-9");
});

test("auth: a 401 clears the stored pairing and reports UNAUTHORIZED", async () => {
  reset();
  await (await import("../src/lib/settings.js")).saveSettings({ bridgeToken: "tok-9", bridgePort: 27128, bridgeConnectedAt: 123 });
  handler = async () => json({ error: "unauthorized" }, { status: 401 });
  await assert.rejects(getPluginStatus(), isCode("UNAUTHORIZED"));
  const saved = store.get("vns.settings");
  assert.equal(saved.bridgeToken, "");
  assert.equal(saved.bridgeConnectedAt, 0);
});

test("auth: malformed and failing responses map to stable error codes", async () => {
  reset();
  const { saveSettings } = await import("../src/lib/settings.js");
  await saveSettings({ bridgeToken: "tok-9", bridgePort: 27128 });
  handler = async () => json("<html>bad gateway</html>", { status: 502 });
  await assert.rejects(getPluginStatus(), isCode("HTTP_502"));
  handler = async () => json({ error: "busy", code: "BUSY" }, { status: 503 });
  await assert.rejects(getPluginStatus(), (e) => isCode("BUSY")(e) && e.message === "busy");
  handler = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(pingBridge(27125, 200), isCode("UNREACHABLE"));
  handler = async (url, opts) =>
    await new Promise((_, reject) => {
      opts.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    });
  await assert.rejects(pingBridge(27125, 20), isCode("TIMEOUT"));
});

test("status: getBridgeStatus reports discovered, unpaired, paired and expired states", async () => {
  reset();
  handler = async () => {
    throw new TypeError("fetch failed");
  };
  let st = await getBridgeStatus({ bridgeToken: "", bridgePort: 0 });
  assert.equal(st.connected, false);
  assert.equal(st.paired, false);
  assert.equal(st.error, "BRIDGE_NOT_FOUND");

  handler = async (url, opts) => {
    if (url.endsWith("/v1/ping")) return json(BRIDGE_HELLO);
    if (url.endsWith("/v1/status")) {
      assert.equal(opts.headers.Authorization, "Bearer tok-status");
      return json({ version: "1.13.6", vault: "vault" });
    }
    throw new TypeError("fetch failed");
  };
  st = await getBridgeStatus({ bridgeToken: "", bridgePort: 0 });
  assert.equal(st.connected, false);
  assert.equal(st.paired, false);
  assert.equal(st.port, 27125);
  assert.equal(st.bridge.app, "video-note-studio");
  assert.equal(store.get("vns.settings").bridgePort, 27125);

  st = await getBridgeStatus({ bridgeToken: "tok-status", bridgePort: 27125 });
  assert.equal(st.connected, true);
  assert.equal(st.status.vault, "vault");

  // The discovered port is already stored: a second status check must not
  // rewrite settings (that would re-fire storage.onChanged listeners).
  const persistedBefore = store.get("vns.settings");
  st = await getBridgeStatus({ ...persistedBefore, bridgeToken: "tok-status" });
  assert.equal(st.connected, true);
  assert.equal(store.get("vns.settings"), persistedBefore);

  handler = async (url) => {
    if (url.endsWith("/v1/ping")) return json(BRIDGE_HELLO);
    return json({ error: "no" }, { status: 401 });
  };
  st = await getBridgeStatus({ bridgeToken: "tok-status", bridgePort: 27125 });
  assert.equal(st.connected, false);
  assert.equal(st.paired, false);
  assert.equal(st.error, "UNAUTHORIZED");
});

test("clip: sendClip posts the documented body and omits images unless downloadImages is on", async () => {
  reset();
  const { saveSettings } = await import("../src/lib/settings.js");
  await saveSettings({ bridgeToken: "tok-clip", bridgePort: 27128, downloadImages: false });
  let clipBody = null;
  handler = async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:27128/v1/clips");
    assert.equal(opts.method, "POST");
    assert.equal(opts.headers.Authorization, "Bearer tok-clip");
    clipBody = JSON.parse(opts.body);
    return json({ ok: true, path: "Clippings/a.md" });
  };
  const res = await sendClip({ title: "标题", markdown: "![x](https://img.example/a.png)", sourceUrl: "https://example.com/post" });
  assert.equal(res.path, "Clippings/a.md");
  assert.deepEqual(clipBody, {
    title: "标题",
    folder: "",
    filename: "",
    markdown: "![x](https://img.example/a.png)",
    sourceUrl: "https://example.com/post",
    mode: "create",
    open: true,
  });
});

test("clip: collectClipImages dedupes URLs, skips failures and keeps small images as base64", async () => {
  reset();
  const png = new Uint8Array([137, 80, 78, 71]);
  handler = async (url) => {
    if (url === "https://img.example/a.png") return new Response(png, { status: 200, headers: { "Content-Type": "image/png" } });
    return new Response("missing", { status: 404 });
  };
  const md = "![a](https://img.example/a.png) ![again](https://img.example/a.png) ![c](https://img.example/missing.png) [link](https://example.com/x.png)";
  const images = await collectClipImages(md);
  assert.equal(images.length, 1);
  assert.equal(images[0].url, "https://img.example/a.png");
  assert.equal(images[0].filename, "a.png");
  assert.equal(images[0].mime, "image/png");
  assert.equal(images[0].base64, Buffer.from(png).toString("base64"));
  assert.equal(calls.length, 2);
});

test("note: generateNote normalizes kind and disconnectBridge clears the pairing", async () => {
  reset();
  const { saveSettings } = await import("../src/lib/settings.js");
  await saveSettings({ bridgeToken: "tok-note", bridgePort: 27128, bridgeConnectedAt: 456 });
  let noteBody = null;
  handler = async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:27128/v1/note");
    noteBody = JSON.parse(opts.body);
    return json({ ok: true });
  };
  await generateNote({ kind: "weird", material: "m", title: "t", url: "https://example.com", prompt: "p" });
  assert.deepEqual(noteBody, { kind: "article", material: "m", title: "t", url: "https://example.com", prompt: "p" });

  await disconnectBridge();
  const saved = store.get("vns.settings");
  assert.equal(saved.bridgeToken, "");
  assert.equal(saved.bridgePort, 0);
  assert.equal(saved.bridgeConnectedAt, 0);
});

test("note: getNoteConfig wraps discovery failures in a BridgeError", async () => {
  reset();
  handler = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(getNoteConfig(), isCode("BRIDGE_NOT_FOUND"));
});


test("clip: planClipImages drops what would exceed the 8 MB request budget but keeps small images alongside long text", () => {
  const long = "a".repeat(5 * 1024 * 1024);
  const imgA = { url: "https://img.example/a.png", filename: "a.png", mime: "image/png", base64: "A".repeat(1500000) };
  const imgB = { url: "https://img.example/b.png", filename: "b.png", mime: "image/png", base64: "B".repeat(4500000) };
  const note = { title: "长文", folder: "Clippings", filename: "长文.md", markdown: long, sourceUrl: "https://example.com/long", mode: "create", open: false };
  const plan = planClipImages(note, [imgA, imgB]);
  assert.ok(plan.total <= 8 * 1024 * 1024);
  assert.ok(plan.skipped.length === 1);
  assert.deepEqual(plan.images.map((x) => x.filename), ["a.png"]);
  assert.deepEqual(plan.skipped.map((x) => x.filename), ["b.png"]);
});

test("clip: sendClip warns when some images were skipped and still saves the note", async () => {
  reset();
  const { saveSettings } = await import("../src/lib/settings.js");
  await saveSettings({ bridgeToken: "tok-clip", bridgePort: 27128, downloadImages: true });
  handler = async (url) => {
    if (url.includes("img.example")) return new Response(new Uint8Array(1700000), { status: 200, headers: { "Content-Type": "image/png" } });
    if (url.endsWith("/v1/clips")) return json({ ok: true, path: "Clippings/big.md" });
    return json({ error: "no" }, { status: 404 });
  };
  let receivedImages = 0;
  const realHandler = handler;
  handler = async (url, opts) => {
    if (url.endsWith("/v1/clips")) receivedImages = JSON.parse(opts.body).images.length;
    return realHandler(url, opts);
  };
  const links = ["https://img.example/1.png", "https://img.example/2.png", "https://img.example/3.png", "https://img.example/4.png"];
  const markdown = links.map((u, i) => `![${i}](${u})`).join("\n\n");
  const res = await sendClip({ title: "大图", markdown });
  assert.equal(res.path, "Clippings/big.md");
  assert.ok(receivedImages >= 1 && receivedImages < 4);
  assert.equal(res.skippedImages, 4 - receivedImages);
  assert.match(res.warning, /未能随本次请求本地化/);
});


test("bridge: enrich preview/run, annotation and note-exists use authenticated routes", async () => {
  reset();
  const { saveSettings } = await import("../src/lib/settings.js");
  await saveSettings({ bridgeToken: "tok-x", bridgePort: 27128 });
  const seen = [];
  handler = async (url, opts) => { seen.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : null, auth: opts.headers.Authorization }); return json({ ok: true, count: 1, items: [{ path: "Clippings/a.md" }] }); };
  await previewEnrichClippings({ scope: "current", path: "Clippings/a.md" });
  await runEnrichClippings({ scope: "folder", path: "" });
  await appendAnnotation({ path: "Clippings/a.md", anchor: "a1", text: "批注" });
  await checkNotesExist(["Clippings/a.md"]);
  assert.deepEqual(seen.map((s) => new URL(s.url).pathname), ["/v1/enrich-preview", "/v1/enrich", "/v1/annotation", "/v1/notes-exist"]);
  assert.ok(seen.every((s) => s.method === "POST" && s.auth === "Bearer tok-x"));
});


test("clip: sendClip rejects exact oversized body with TOO_LARGE", async () => {
  reset();
  const { saveSettings } = await import("../src/lib/settings.js");
  await saveSettings({ bridgeToken: "tok-clip", bridgePort: 27128, downloadImages: false });
  let calls = 0;
  handler = async () => { calls += 1; return json({ ok: true }); };
  const huge = "a".repeat(8 * 1024 * 1024);
  await assert.rejects(sendClip({ title: "大", folder: "C", filename: "x.md", markdown: huge, sourceUrl: "https://example.com" }), (e) => e && e.code === "TOO_LARGE");
  assert.equal(calls, 0);
});
