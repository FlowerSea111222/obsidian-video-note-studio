import { test } from "node:test";
import assert from "node:assert/strict";
import { createBatchQueue } from "../src/background/batch.js";

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

function makeQueue(overrides = {}) {
  const store = {};
  let seq = 0;
  const deps = {
    api: { storage: { local: { get: async (k) => (k in store ? { [k]: store[k] } : {}), set: async (o) => { Object.assign(store, o); } } } },
    BATCH_STATE_KEY: "vns.batch.state",
    getSettings: async () => ({ bridgeToken: "tok", defaultFolder: "Clippings", defaultTemplateId: "article", customTemplates: [], includeHighlights: true, saveMode: "create" }),
    getTab: async (id) => ({ id, url: "https://example.com/page/" + id, title: "T" + id }),
    isRestrictedUrl: (u) => /^chrome:|^about:/.test(u),
    runExtractor: async () => ({ title: "p", url: "https://example.com/p", content: "正文" }),
    queryHighlights: async () => ({ ok: true, highlightList: [] }),
    allTemplates: () => [{ id: "article", folder: "Clippings", noteName: "{{title}}", body: "{{content}}" }],
    pickTemplate: (t) => t[0],
    buildContext: () => ({ title: "页", content: "正文" }),
    renderString: (s) => s,
    renderBody: () => "正文",
    buildNote: () => ({ body: "正文", folder: "Clippings", filename: "页", markdown: "# 页" }),
    sanitizeFilename: (s) => s || "未命名剪藏",
    sendClip: async () => ({ ok: true, path: "Clippings/页.md" }),
    addClipHistory: async () => {},
    summarizeClipBatch: async () => ({ ok: true, text: "摘要" }),
    notify: async () => {},
    newId: () => "id" + (++seq),
    ...overrides,
  };
  return { queue: createBatchQueue(deps), store, deps };
}

test("batch queue: cancel while in flight stops remaining jobs and marks the active one cancelled", async () => {
  const gate = deferred();
  const started = [];
  const savedPaths = [];
  const { queue } = makeQueue({
    getTab: async (id) => ({ id, url: "https://example.com/" + id, title: "T" + id }),
    runExtractor: async (id) => {
      started.push(id);
      if (started.length <= 2) await gate.promise;
      return { title: "p" + id, url: "https://example.com/" + id, content: "正文" + id };
    },
    sendClip: async (note) => { savedPaths.push(note.filename); return { ok: true, path: "Clippings/" + note.filename + ".md" }; },
  });
  const run = queue.startBatchJobs([1, 2, 3]);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(started.length, 2, "two workers may start, but the third job is still queued");
  const cancelled = await queue.cancelCurrentBatch();
  assert.equal(cancelled.ok, true);
  gate.resolve();
  const result = await run;
  assert.equal(result.state, "cancelled");
  assert.equal(started.length, 2, "queued jobs never start after cancel");
  assert.equal(result.items.filter((i) => i.state === "cancelled").length, 3);
  assert.equal(result.saved, 0);
});

test("batch queue: saved jobs are counted and a failed job can be retried", async () => {
  let attempts = 0;
  const { queue } = makeQueue({
    sendClip: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("boom");
      return { ok: true, path: "Clippings/页.md" };
    },
  });
  const result = await queue.startBatchJobs(["a", "b"]);
  assert.equal(result.total, 2);
  assert.equal(result.saved, 2 - 1);
  assert.equal(result.failed, 1);
  const failed = result.items.find((i) => i.state === "failed");
  assert.ok(failed);
  const retried = await queue.retryBatchJob(failed.id);
  assert.equal(retried.items.find((i) => i.id === failed.id).state, "saved");
});

test("batch queue: rejects when no bridge token or no eligible tabs", async () => {
  const { queue } = makeQueue({ getSettings: async () => ({ bridgeToken: "" }) });
  await assert.rejects(queue.startBatchJobs(["a"]), /还没有连接 Video Note Studio 插件/);
  const ok = makeQueue({ isRestrictedUrl: () => true });
  await assert.rejects(ok.queue.startBatchJobs(["a"]), /没有可剪藏的普通网页标签/);
});

test("batch queue: saved snapshot items carry ok:true so the summary dependency receives them", async () => {
  let seen = null;
  const { queue } = makeQueue({
    summarizeClipBatch: async (items) => { seen = items; return { ok: true, count: items.length }; },
  });
  const result = await queue.startBatchJobs(["a"], { summarize: true });
  assert.ok(seen && seen.length === 1, "summary receives the completed item");
  assert.equal(seen[0].state, "saved");
  assert.equal(seen[0].ok, true);
  assert.equal(result.summary.ok, true);
});
