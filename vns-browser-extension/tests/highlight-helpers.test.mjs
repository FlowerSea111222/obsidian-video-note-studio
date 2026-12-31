import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const src = fs.readFileSync(path.join(root, "src/editor/highlights.js"), "utf8");
new Function(src)();
const H = globalThis.vnsHighlights;
assert.ok(H, "vnsHighlights exported on globalThis");

test("highlights: add / note / markdown / body helpers", () => {
  const page = { url: "https://example.com/a", title: "示例", highlightList: [], highlights: "" };
  let list = [];
  list = H.addHighlight(list, { text: "  重点  内容 ", quote: "上下文", color: "yellow", note: "", url: page.url, title: page.title });
  assert.equal(list.length, 1);
  assert.equal(list[0].text, "重点  内容");
  assert.equal(list[0].color, "yellow");
  assert.ok(list[0].id);
  const md = H.highlightsToMarkdown(list);
  assert.ok(md.includes("重点  内容"));
  list = H.updateHighlightNote(list, list[0].id, "我的想法");
  assert.equal(list[0].note, "我的想法");
  assert.ok(H.highlightsToMarkdown(list).includes("我的想法"));
  const filtered = H.filterHighlights(list, "想法");
  assert.equal(filtered.length, 1);
  assert.equal(H.filterHighlights(list, "不存在").length, 0);
  assert.ok(H.buildHighlightsOnlyBody(list).length > 0);
  assert.ok(H.applyHighlightsToMarkdown("正文", list, "append").includes("正文"));
  assert.ok(H.pageKeyForUrl("https://example.com/a").length > 0);
  assert.equal(H.removeHighlight(list, list[0].id).length, 0);
});

test("highlights: normalize drops invalid items and dedupes by id", () => {
  const { normalizeHighlights } = H;
  const out = normalizeHighlights([
    null,
    { id: "fixed-id", text: "a", url: "https://e.com" },
    { id: "fixed-id", text: "a", url: "https://e.com" },
    { text: "" },
    "junk",
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].text, "a");
  // Same content with different generated ids is kept (same-selection re-highlight is deduped by addHighlight).
  const twice = H.addHighlight(H.addHighlight([], { text: "a", url: "https://e.com", start: 1, end: 2, color: "yellow" }), { text: "a", url: "https://e.com", start: 1, end: 2, color: "yellow" });
  assert.equal(twice.length, 1);
});
