import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// Load bridge.js with a tiny chrome.* stub; subscribeBridgeEvents needs no
// storage access, only global fetch + AbortController.
globalThis.chrome = globalThis.chrome || {
  runtime: { id: "ext-test-id", lastError: null, getManifest: () => ({ version: "1.3.0" }) },
  storage: {
    local: {
      async get(keys) { return Array.isArray(keys) ? Object.fromEntries(keys.map((k) => [k, undefined])) : {}; },
      async set() {},
      onChanged: { addListener() {} },
    },
  },
  permissions: { contains: async () => true, request: async () => true },
};
const { subscribeBridgeEvents } = await import("../src/lib/bridge.js");

test("subscribeBridgeEvents parses SSE frames and sends the Bearer header", async () => {
  let seenAuth = "";
  let connections = 0;
  const server = http.createServer((req, res) => {
    connections += 1;
    seenAuth = String(req.headers.authorization || "");
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`event: hello\ndata: ${JSON.stringify({ client: { name: "Obsidian" } })}\n\n`);
    res.write(': ping\n\n');
    setTimeout(() => res.write(`event: clip-saved\ndata: ${JSON.stringify({ path: "Clippings/a.md" })}\n\n`), 20);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const events = [];
  const sub = subscribeBridgeEvents(port, "tok-123", (type, data) => events.push({ type, data }));
  assert.ok(sub, "returns a closeable handle");
  await new Promise((resolve) => setTimeout(resolve, 250));
  sub.close();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(connections, 1);
  assert.equal(seenAuth, "Bearer tok-123");
  assert.deepEqual(events.map((e) => e.type), ["hello", "clip-saved"]);
  assert.equal(events[1].data.path, "Clippings/a.md");
  server.close();
});

test("subscribeBridgeEvents returns null without a token or port", () => {
  assert.equal(subscribeBridgeEvents(0, "tok"), null);
  assert.equal(subscribeBridgeEvents(27125, ""), null);
});
