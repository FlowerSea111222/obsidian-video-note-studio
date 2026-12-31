import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = { console };
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.runInNewContext(readFileSync(path.join(ROOT, "src/editor/pending-annotations.js"), "utf8"), sandbox, { filename: "pending-annotations.js" });
const P = sandbox.vnsPendingAnnotations;

const entry = { path: "Clippings/a.md", draftKey: "d1", anchor: "a-1", text: "第一条批注", ts: 1 };

test("pushPending dedupes identical anchor+text entries and caps at MAX_ITEMS", () => {
  const one = P.pushPending([], entry);
  assert.equal(one.length, 1);
  const dup = P.pushPending(one, { ...entry, path: "Clippings/b.md" });
  assert.equal(dup.length, 1, "same anchor/ts/text should merge");
  let big = [];
  for (let i = 0; i < 150; i++) big = P.pushPending(big, { anchor: "a-" + i, text: "t" + i, ts: i });
  assert.equal(big.length, P.MAX_ITEMS);
  assert.equal(big[big.length - 1].anchor, "a-149");
});

test("removePending deletes by stable key, not object identity", () => {
  const copy = JSON.parse(JSON.stringify(entry));
  const rest = P.removePending(P.pushPending([], entry), copy);
  assert.equal(rest.length, 0, "re-serialized copy must still match the stored entry");
});

test("matchesPending binds by draftKey first, then note path", () => {
  assert.equal(P.matchesPending(entry, "", "d1"), true);
  assert.equal(P.matchesPending(entry, "Clippings/a.md", "other"), true);
  assert.equal(P.matchesPending(entry, "Clippings/other.md", "d2"), false);
  assert.equal(P.matchesPending({ ...entry, draftKey: "" }, "Clippings/a.md", "d1"), true);
  assert.equal(P.matchesPending(null, "x", "y"), false);
});

test("isConfirmed only accepts a positive syncedAt", () => {
  assert.equal(P.isConfirmed({ ...entry, syncedAt: 123 }), true);
  assert.equal(P.isConfirmed(entry), false);
  assert.equal(P.isConfirmed({ ...entry, syncedAt: 0 }), false);
});
