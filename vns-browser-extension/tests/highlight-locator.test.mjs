import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

// Both DOM-free helpers are classic page scripts (IIFE attaching to a global).
// They run in the same VM realm so plain values can be compared directly.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = { console };
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.runInNewContext(readFileSync(path.join(ROOT, "src/content/highlight-locator.js"), "utf8"), sandbox, { filename: "highlight-locator.js" });
vm.runInNewContext(readFileSync(path.join(ROOT, "src/editor/highlights.js"), "utf8"), sandbox, { filename: "highlights.js" });
const L = sandbox.vnsHighlightLocator;
const H = sandbox.vnsHighlights;
const plain = (x) => JSON.parse(JSON.stringify(x));

test("flattenSegments joins nodes with newlines and tracks offsets", () => {
  const flat = plain(L.flattenSegments(["第一段正文", "第二段", "第三段"]));
  assert.equal(flat.text, "第一段正文\n第二段\n第三段\n");
  assert.deepEqual(flat.starts, [0, 6, 10]);
  assert.deepEqual(flat.ends, [5, 9, 13]);
});

test("repeated quote resolves via saved surrounding context, not the first match", () => {
  const page = "甲说：好的。\n乙反驳：好的。\n丙总结：好的。\n";
  const second = page.indexOf("好的", page.indexOf("好的") + 1);
  const saved = { text: "好的", pageContext: L.buildPageContext(page, second, second + 2) };
  const hit = plain(L.locateInText(page, saved));
  assert.equal(hit.start, second, "should pick the occurrence matching saved context");
});

test("recorded offsets are trusted when the text still matches", () => {
  const page = "重复词 A\n重复词 B\n";
  const off = page.indexOf("重复词 B");
  assert.deepEqual(plain(L.locateInText(page, { text: "重复词 B", start: off })), { start: off, end: off + "重复词 B".length });
});

test("missing text yields null and whitespace-reflowed text is tolerated", () => {
  const hit = plain(L.locateInText("alpha beta gamma", { text: "alpha beta" }));
  assert.deepEqual(hit, { start: 0, end: 10 });
  assert.equal(L.locateInText("alpha   beta gamma", { text: "不存在" }), null);
});

test("normalizeHighlight keeps optional pageContext", () => {
  const list = plain(H.normalizeHighlights([{ text: "hello", pageContext: '{"before":"a","after":"b"}' }]));
  assert.equal(list[0].pageContext, '{"before":"a","after":"b"}');
  assert.equal(plain(H.normalizeHighlights([{ text: "x" }]))[0].pageContext, undefined);
});
