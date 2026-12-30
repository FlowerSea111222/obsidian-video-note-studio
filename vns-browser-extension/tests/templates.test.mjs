import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN_TEMPLATES,
  buildContext,
  buildNote,
  renderString,
  renderBody,
  normalizeTags,
  sanitizeFilename,
  sanitizeFolder,
  templateMatches,
  pickTemplate,
  parsePropertiesText,
  propertiesToText,
  newTemplate,
  cloneTemplate,
  templateDomainMatches,
  compileTemplate,
} from "../src/lib/templates.js";

const NOW = new Date("2026-12-22T10:30:00");

function page(extra = {}) {
  return {
    title: "测试文章",
    url: "https://example.com/a?b=1",
    content: "正文第一段\n\n## 小节\n\n更多内容",
    author: "张三",
    published: "2025-01-02",
    description: "页面描述",
    site: "Example",
    selection: "选中的纯文本",
    selectionMarkdown: "**选中**内容",
    highlights: "**选中**内容",
    wordCount: 123,
    readingMinutes: 2,
    ...extra,
  };
}

test("variables, date formats, tags and filters", () => {
  const ctx = buildContext(page(), { tags: "AI, 视频笔记", __now: NOW });
  assert.equal(renderString("{{title}}", ctx), "测试文章");
  assert.equal(renderString("{{date}}", ctx), "2026-12-22");
  assert.equal(renderString("{{date:YYYY/MM/DD HH:mm}}", ctx), "2026/12/22 10:30");
  assert.equal(renderString("{{tags}}", ctx), "#AI #视频笔记");
  assert.equal(renderString("{{content|trim|slice:0,4}}", ctx), "正文第一");
  assert.equal(renderString("{{author|upper}}", ctx), "张三");
  assert.equal(renderString("{{missing|default:\"未命名\"}}", ctx), "未命名");
  assert.equal(renderString("{{title|replace:\"测试\",\"演示\"}}", ctx), "演示文章");
  assert.equal(renderString("{{url|urlencode}}", ctx), encodeURIComponent("https://example.com/a?b=1"));
});

test("template matching supports wildcards and regex", () => {
  const article = BUILTIN_TEMPLATES.find((t) => t.id === "article");
  const video = BUILTIN_TEMPLATES.find((t) => t.id === "video");
  assert.equal(templateMatches(article, "https://any.example/"), true);
  assert.equal(templateMatches(video, "https://www.youtube.com/watch?v=1"), true);
  assert.equal(templateMatches(video, "https://www.bilibili.com/video/BV1"), true);
  assert.equal(templateMatches(video, "https://example.com/"), false);
  assert.equal(templateMatches({ match: ["/^https:\\/\\/news\\./" ] }, "https://news.example.com/a"), true);
});

test("pickTemplate honors a matching default, then auto-matches", () => {
  const templates = BUILTIN_TEMPLATES;
  const video = pickTemplate(templates, "https://www.youtube.com/watch?v=1", "");
  assert.equal(video.id, "video");
  const article = pickTemplate(templates, "https://example.com/post", "");
  assert.equal(article.id, "article");
  const forced = pickTemplate(templates, "https://www.youtube.com/watch?v=1", "article");
  assert.equal(forced.id, "article");
  // 自动识别页面类型优先于 URL 匹配：未知网站的视频页也能命中视频模板，
  // 视频网站上的文章页（页面类型=article）会命中文章模板。
  const unknownVideo = pickTemplate(templates, "https://tv.example.org/play/9", "", "video");
  assert.equal(unknownVideo.id, "video");
  const ytArticle = pickTemplate(templates, "https://www.youtube.com/community/post", "", "article");
  assert.equal(ytArticle.id, "article");
  // 显式选择默认模板时，只要类型/URL 匹配也会生效。
  const forcedVideo = pickTemplate(templates, "https://tv.example.org/play/9", "video", "video");
  assert.equal(forcedVideo.id, "video");
});

test("builtin templates use the same frontmatter as the plugin note", () => {
  for (const t of BUILTIN_TEMPLATES) {
    assert.deepEqual(t.properties.map((p) => p.name), ["title", "source", "author"]);
    assert.equal(t.folder, "Clippings");
    assert.ok(t.kind === "video" || t.kind === "article");
  }
  assert.equal(BUILTIN_TEMPLATES.find((t) => t.id === "video").kind, "video");
  assert.equal(BUILTIN_TEMPLATES.find((t) => t.id === "article").kind, "article");
  assert.equal(BUILTIN_TEMPLATES.find((t) => t.id === "social").kind, "article");
});

test("normalizeTags splits on commas/spaces, strips hashes and dedupes", () => {
  assert.deepEqual(normalizeTags("#AI, 视频 笔记; ai"), ["AI", "视频", "笔记"]);
  assert.deepEqual(normalizeTags(["a", "b", "a"]), ["a", "b"]);
  assert.deepEqual(normalizeTags(""), []);
});

test("filename and folder sanitization rejects traversal and unsafe characters", () => {
  assert.equal(sanitizeFilename('a/b:c*?"<>|#^[]'), "a b c");
  assert.equal(sanitizeFilename("..."), "未命名剪藏");
  assert.equal(sanitizeFilename("  "), "未命名剪藏");
  assert.equal(sanitizeFolder("Clippings/../../etc/passwd"), "Clippings/etc/passwd");
  assert.equal(sanitizeFolder("/绝对/路径/"), "绝对/路径");
  assert.equal(sanitizeFolder(""), "Clippings");
});

test("buildNote writes frontmatter, tags, body and highlights", () => {
  const ctx = buildContext(page(), { __now: NOW });
  const note = buildNote({
    template: BUILTIN_TEMPLATES[0],
    context: ctx,
    tags: "AI, 视频笔记",
    folder: "Clippings",
    noteName: "测试文章",
  });
  assert.match(note.markdown, /^---\n/);
  assert.match(note.markdown, /title: "测试文章"/);
  assert.match(note.markdown, /source: "https:\/\/example\.com\/a\?b=1"/);
  assert.match(note.markdown, /author: "张三"/);
  assert.match(note.markdown, /tags:\n {2}- "AI"\n {2}- "视频笔记"/);
  assert.ok(!note.markdown.includes("created:"), "插件生成的笔记没有 created 属性");
  assert.match(note.markdown, /## 高亮\n\n> \*\*选中\*\*内容/);
  assert.equal(note.folder, "Clippings");
  assert.equal(note.filename, "测试文章.md");
  assert.equal(note.tags.length, 2);
});

test("selection-only content replaces the body and does not duplicate highlights", () => {
  const ctx = buildContext(page(), { __now: NOW });
  ctx.content = "**选中**内容";
  ctx.highlights = "";
  const body = renderBody(BUILTIN_TEMPLATES[0], ctx, { includeHighlights: true });
  assert.equal(body, "**选中**内容");
  assert.ok(!body.includes("## 高亮"));
});

test("empty properties are omitted and invalid keys are skipped", () => {
  const ctx = buildContext(page({ description: "", author: "" }), { __now: NOW });
  const note = buildNote({
    template: BUILTIN_TEMPLATES[0],
    context: ctx,
    propertyValues: { title: "自定义标题", source: "https://x.example/", author: "", published: "", created: "2026-12-22", description: "" },
    tags: "",
  });
  assert.match(note.markdown, /title: "自定义标题"/);
  assert.ok(!note.markdown.includes("author:"));
  assert.ok(!note.markdown.includes("description:"));
  assert.ok(!note.markdown.includes("tags:"));
});

test("literal braces in content are not re-expanded", () => {
  const ctx = buildContext(page({ content: "代码里的 {{title}} 不应被替换" }), { __now: NOW });
  const note = buildNote({ template: BUILTIN_TEMPLATES[0], context: ctx, tags: "" });
  assert.match(note.markdown, /代码里的 \{\{title\}\} 不应被替换/);
});

test("template property text round-trips", () => {
  const text = "title: {{title}}\nsource: {{url}}\n# comment\nempty:";
  const props = parsePropertiesText(text);
  assert.deepEqual(props, [
    { name: "title", value: "{{title}}" },
    { name: "source", value: "{{url}}" },
    { name: "empty", value: "" },
  ]);
  assert.equal(propertiesToText(props), "title: {{title}}\nsource: {{url}}\nempty: ");
});

test("custom template helpers create independent copies", () => {
  const custom = newTemplate({ name: "我的模板", match: ["*example.com*"] });
  assert.equal(custom.builtin, false);
  assert.equal(custom.includeHighlights, true);
  const copy = cloneTemplate(BUILTIN_TEMPLATES[0]);
  assert.notEqual(copy.id, BUILTIN_TEMPLATES[0].id);
  assert.equal(copy.builtin, false);
  assert.match(copy.name, /副本/);
});

test("extraFrontmatter appends plugin-style frontmatter lines without overriding template keys", () => {
  const ctx = buildContext(page(), { __now: NOW });
  const note = buildNote({
    template: BUILTIN_TEMPLATES[0],
    context: ctx,
    tags: "AI",
    extraFrontmatter: "type: Clippings\n# comment\ntitle: 不要覆盖\nstatus: draft",
  });
  assert.match(note.markdown, /^---\n/);
  assert.match(note.markdown, /type: Clippings/);
  assert.match(note.markdown, /status: draft/);
  // 已有 title 不被额外 Frontmatter 覆盖
  assert.equal((note.markdown.match(/^title:/gm) || []).length, 1);
  assert.match(note.markdown, /title: "测试文章"/);
});

test("conditional blocks: if/else/unless, comparisons, nested", () => {
  assert.equal(renderString("{{#if author}}BY {{author}}{{else}}NO{{/if}}", {author:"Ann"}), "BY Ann");
  assert.equal(renderString("{{#if author}}BY {{author}}{{else}}NO{{/if}}", {author:""}), "NO");
  assert.equal(renderString("{{#if wordCount > 100}}LONG{{else}}SHORT{{/if}}", {wordCount:"150"}), "LONG");
  assert.equal(renderString("{{#unless tags}}无标签{{/unless}}", {tags:""}), "无标签");
  assert.equal(renderString("{{#if author}}外{{#if language}}内{{/if}}{{/if}}", {author:"A", language:"zh"}), "外内");
  assert.equal(renderString("{{#if kind == \"video\"}}V{{/if}}", {kind:"video"}), "V");
});
test("regex filter replaces all matches and tolerates invalid patterns", () => {
  assert.equal(renderString("{{title|regex:/[a-z]+/g,X}}", {title:"ab cd"}), "X X");
  assert.equal(renderString("{{title|regex:/a|b/g,Y}}", {title:"AB cd"}), "AB cd");
  assert.equal(renderString("{{title|regex:[|X}}", {title:"abc"}), "abc");
  assert.equal(renderString("{{title|regex:/ab/i,cd}}", {title:"AB x"}), "cd x");
});
test("domain overrides take priority over patterns and page type", () => {
  const custom = [{ id:"zhihu", name:"知乎", domains:["zhihu.com"], match:[] }, { id:"article", name:"文章", match:["*"] }];
  assert.equal(pickTemplate(custom, "https://www.zhihu.com/question/1", "article", "article").id, "zhihu");
  assert.equal(pickTemplate(custom, "https://sub.zhihu.com/q/1").id, "zhihu");
  assert.equal(pickTemplate(custom, "https://example.com/1").id, "article");
  assert.equal(templateDomainMatches({domains:["*.mp.weixin.qq.com"]}, "https://mp.weixin.qq.com/s/a"), true);
  assert.equal(templateDomainMatches({domains:["weixin.qq.com"]}, "https://qq.com/a"), false);
});



test("B7: compileTemplate returns a reusable renderer identical to renderString", () => {
  const ctx = buildContext(page(), { __now: NOW });
  const compiled = compileTemplate("{{title}} / {{author|upper}} / {{#if tags}}{{tags}}{{else}}none{{/if}}");
  assert.equal(compiled.render(ctx), renderString("{{title}} / {{author|upper}} / {{#if tags}}{{tags}}{{else}}none{{/if}}", ctx));
  assert.equal(compiled.render(ctx), compiled.render(ctx), "repeated renders stay stable");
});
