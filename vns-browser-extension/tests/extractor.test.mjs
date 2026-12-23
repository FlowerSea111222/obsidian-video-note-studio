import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";

const FIXTURE = `<!doctype html>
<html lang="zh-CN">
<head>
  <title>文章标题 - 示例站点</title>
  <meta property="og:title" content="OG 标题">
  <meta name="author" content="李四">
  <meta property="article:published_time" content="2025-02-03T04:05:06Z">
  <meta property="og:description" content="页面描述">
  <meta property="og:image" content="/cover.jpg">
  <meta property="og:site_name" content="示例站点">
  <link rel="canonical" href="https://example.com/post/1">
  <link rel="icon" href="/favicon.ico">
  <script type="application/ld+json">{"@type":"Article","datePublished":"2025-02-03","author":{"name":"JSON 作者"}}</script>
</head>
<body>
  <nav>导航菜单不应出现</nav>
  <article>
    <h1>OG 标题</h1>
    <p>这是第一段很长的正文内容，用来测试提取器是否能够选中文章主体。这里有逗号，有句号，有足够多的文字。</p>
    <p>第二段也很长，包含<strong>加粗</strong>和<a href="/link">链接</a>，以及更多内容。</p>
    <pre><code class="language-js">const x = 1;</code></pre>
    <img src="/a.png" alt="示意图">
  </article>
  <aside>侧栏内容不应出现</aside>
  <footer>页脚内容不应出现</footer>
</body>
</html>`;

function setup(html = FIXTURE, selection = null) {
  const { document, window } = parseHTML(html);
  globalThis.document = document;
  globalThis.window = window;
  globalThis.location = new URL("https://example.com/post/1");
  Object.defineProperty(globalThis, "navigator", { value: { language: "zh-CN" }, configurable: true });
  window.getSelection = () => {
    if (!selection) return { rangeCount: 0, isCollapsed: true, toString: () => "" };
    return {
      rangeCount: 1,
      isCollapsed: false,
      toString: () => selection,
      getRangeAt: () => {
        throw new Error("range cloning is not available in this test");
      },
    };
  };
  return { document, window };
}

async function extract(options = {}) {
  await import("../src/content/extractor.js");
  return globalThis.__VNS_EXTRACTOR__.extractPage(options);
}

test("extracts metadata and readable article content", async () => {
  setup();
  const page = await extract();
  assert.equal(page.title, "OG 标题");
  assert.equal(page.author, "李四");
  assert.equal(page.published, "2025-02-03T04:05:06Z");
  assert.equal(page.description, "页面描述");
  assert.equal(page.image, "https://example.com/cover.jpg");
  assert.equal(page.site, "示例站点");
  assert.equal(page.url, "https://example.com/post/1");
  assert.equal(page.language, "zh-CN");
  assert.match(page.content, /第一段很长的正文内容/);
  assert.match(page.content, /\*\*加粗\*\*/);
  assert.match(page.content, /\[链接\]\(https:\/\/example\.com\/link\)/);
  assert.match(page.content, /```js\nconst x = 1;\n```/);
  assert.match(page.content, /!\[示意图\]\(https:\/\/example\.com\/a\.png\)/);
  assert.ok(!page.content.includes("导航菜单"));
  assert.ok(!page.content.includes("侧栏内容"));
  assert.ok(!page.content.includes("页脚内容"));
  assert.equal(page.selectionOnly, false);
  assert.equal(page.highlights, "");
});

test("JSON-LD fills missing metadata when meta tags are absent", async () => {
  const html = `<!doctype html><html><head><script type="application/ld+json">{"@type":"Article","headline":"LD 标题","datePublished":"2024-01-02","author":{"name":"LD 作者"},"description":"LD 描述"}</script></head><body><article><p>${"正文内容。".repeat(40)}</p></article></body></html>`;
  setup(html);
  const page = await extract();
  assert.equal(page.title, "LD 标题");
  assert.equal(page.author, "LD 作者");
  assert.equal(page.description, "LD 描述");
  assert.equal(page.published, "2024-01-02");
});

test("selection is captured and selectionOnly replaces the body", async () => {
  setup(FIXTURE, "选中的一段文字");
  const page = await extract({ selectionOnly: true });
  assert.equal(page.selection, "选中的一段文字");
  assert.equal(page.selectionMarkdown, "选中的一段文字");
  assert.equal(page.content, "选中的一段文字");
  assert.equal(page.selectionOnly, true);
  assert.equal(page.highlights, "");
});

test("normal extraction keeps selection as highlights", async () => {
  setup(FIXTURE, "选中的一段文字");
  const page = await extract({ selectionOnly: false });
  assert.equal(page.selection, "选中的一段文字");
  assert.equal(page.selectionOnly, false);
  assert.equal(page.highlights, "选中的一段文字");
  assert.match(page.content, /第一段很长的正文内容/);
});

test("empty selectionOnly falls back to the full page", async () => {
  setup(FIXTURE, null);
  const page = await extract({ selectionOnly: true });
  assert.equal(page.selectionOnly, false);
  assert.match(page.content, /第一段很长的正文内容/);
});

test("word count handles CJK characters and Latin words", async () => {
  setup(FIXTURE, null);
  const page = await extract();
  assert.ok(page.wordCount > 20);
  assert.ok(page.readingMinutes >= 1);
});
