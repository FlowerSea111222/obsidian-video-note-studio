import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdownPreview, escapeHtml } from "../src/lib/preview.js";

test("renders frontmatter properties and body", () => {
  const md = `---\ntitle: "测试"\ntags:\n  - "AI"\n  - "视频"\n---\n\n# 标题\n\n正文 **加粗** 和 *斜体*。\n`;
  const html = renderMarkdownPreview(md);
  assert.match(html, /preview-fm/);
  assert.match(html, /title/);
  assert.match(html, /测试/);
  assert.match(html, /AI, 视频/);
  assert.match(html, /<h1>标题<\/h1>/);
  assert.match(html, /<strong>加粗<\/strong>/);
  assert.match(html, /<em>斜体<\/em>/);
});

test("renders links, images, lists, code and blockquotes", () => {
  const md = `- one\n- two\n\n1. first\n\n> quote\n\n\`\`\`js\nconst a = 1;\n\`\`\`\n\n[link](https://example.com) ![alt](https://example.com/a.png)`;
  const html = renderMarkdownPreview(md);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<ol><li>first<\/li><\/ol>/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<pre><code class="language-js">const a = 1;<\/code><\/pre>/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">link<\/a>/);
  assert.match(html, /<img src="https:\/\/example\.com\/a\.png" alt="alt" loading="lazy">/);
});

test("escapes raw HTML and rejects javascript URLs", () => {
  const md = `<script>alert(1)</script>\n\n[click](javascript:alert(1))\n\n<img src=x onerror=alert(1)>`;
  const html = renderMarkdownPreview(md);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img"));
  assert.ok(!/<img[^>]*onerror/i.test(html));
  assert.ok(!html.includes("javascript:"));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal(escapeHtml(`<b>"x"&'`), "&lt;b&gt;&quot;x&quot;&amp;&#39;");
});

test("renders tables and highlight marks", () => {
  const md = `| A | B |\n| --- | --- |\n| 1 | 2 |\n\n==重点==`;
  const html = renderMarkdownPreview(md);
  assert.match(html, /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
  assert.match(html, /<mark>重点<\/mark>/);
});
