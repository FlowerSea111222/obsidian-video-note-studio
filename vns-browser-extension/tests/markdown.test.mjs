import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { htmlToMarkdown, escapeMarkdownText } from "../src/lib/markdown.js";

function convert(html, baseUrl = "https://example.com/post") {
  const { document } = parseHTML(`<html><body><article>${html}</article></body></html>`);
  return htmlToMarkdown(document.querySelector("article"), { baseUrl });
}

test("headings, paragraphs, emphasis and links", () => {
  const md = convert('<h1>Title</h1><p>Hello <strong>bold</strong> and <em>italic</em> and <a href="/x">link</a>.</p>');
  assert.match(md, /^# Title/);
  assert.match(md, /Hello \*\*bold\*\* and \*italic\* and \[link\]\(https:\/\/example\.com\/x\)\./);
});

test("relative image sources and lazy attributes resolve against the page", () => {
  const md = convert('<p><img src="/a.png" alt="A"><img data-src="b.jpg" alt="B"></p>');
  assert.match(md, /!\[A\]\(https:\/\/example\.com\/a\.png\)/);
  assert.match(md, /!\[B\]\(https:\/\/example\.com\/b\.jpg\)/);
});

test("unordered, ordered and nested lists", () => {
  const md = convert("<ul><li>One</li><li>Two<ul><li>Nested</li></ul></li></ul><ol><li>First</li><li>Second</li></ol>");
  assert.match(md, /- One/);
  assert.match(md, /- Two/);
  assert.match(md, /- Nested/);
  assert.match(md, /1\. First/);
  assert.match(md, /2\. Second/);
});

test("blockquotes and fenced code blocks", () => {
  const md = convert('<blockquote><p>Quoted <b>text</b></p></blockquote><pre><code class="language-js">const a = 1 &lt; 2;</code></pre>');
  assert.match(md, /> Quoted \*\*text\*\*/);
  assert.match(md, /```js\nconst a = 1 < 2;\n```/);
});

test("tables become GFM tables and escape pipes", () => {
  const md = convert("<table><tr><th>A</th><th>B|C</th></tr><tr><td>1</td><td>2</td></tr></table>");
  assert.match(md, /\| A \| B\\\|C \|/);
  assert.match(md, /\| --- \| --- \|/);
  assert.match(md, /\| 1 \| 2 \|/);
});

test("script/style/nav and hidden nodes are skipped", () => {
  const md = convert('<nav>menu</nav><script>alert(1)</script><p style="display:none">secret</p><p>Keep <span aria-hidden="true">no</span> this</p>');
  assert.ok(!md.includes("menu"));
  assert.ok(!md.includes("alert"));
  assert.ok(!md.includes("secret"));
  assert.ok(!md.includes("no"));
  assert.match(md, /Keep\s+this/);
});

test("dangerous URLs are removed", () => {
  const md = convert('<p><a href="javascript:alert(1)">bad</a> <img src="javascript:alert(2)" alt="x"> <a href="https://ok.example/">ok</a></p>');
  assert.ok(!md.includes("javascript:"));
  assert.match(md, /bad/);
  assert.match(md, /\[ok\]\(https:\/\/ok\.example\/\)/);
});

test("text is escaped so HTML-like content stays literal", () => {
  const md = convert("<p>1 &lt; 2 and *not italic* and [not a link]</p>");
  assert.match(md, /1 \\< 2/);
  assert.match(md, /\\\*not italic\\\*/);
  assert.match(md, /\\\[not a link\\\]/);
  assert.equal(escapeMarkdownText("a_b"), "a\\_b");
});

test("inline code and Obsidian highlight marks", () => {
  const md = convert("<p>Use <code>npm test</code> and <mark>important</mark>.</p>");
  assert.match(md, /Use `npm test` and ==important==\./);
});


test("lazy-loaded images prefer real sources over placeholders", () => {
  assert.match(convert('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="https://cdn.example.com/real.jpg" alt="A">'), /!\[A\]\(https:\/\/cdn\.example\.com\/real\.jpg\)/);
  assert.match(convert('<img src="https://example.com/loading.gif" data-original="https://cdn.example.com/pic.png" alt="B">'), /https:\/\/cdn\.example\.com\/pic\.png/);
  assert.match(convert('<img src="https://cdn.example.com/small.jpg" srcset="https://cdn.example.com/small.jpg 320w, https://cdn.example.com/large.jpg 1280w" alt="S">'), /https:\/\/cdn\.example\.com\/large\.jpg/);
});


test("PDF viewer placeholder text is preserved as a note", () => {
  const md = convert('<blockquote><p>[!info] PDF 文档</p><p>浏览器内置 PDF 阅读器不能导出文字层</p></blockquote>');
  assert.match(md, /PDF/);
});
