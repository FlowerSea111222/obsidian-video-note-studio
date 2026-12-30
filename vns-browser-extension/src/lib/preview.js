/**
 * Minimal, safe Markdown preview renderer for the clip editor.
 * The source is escaped first; only a small allow-list of formatting is
 * turned back into HTML. No raw HTML from the page is ever rendered.
 */

export function escapeHtml(text) {
  return String(text == null ? "" : text)
    .replaceAll("\u0000", "")
    .replaceAll("\uE000", "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(raw) {
  const s = String(raw || "").trim().replace(/^<|>$/g, "");
  if (/^(https?:|mailto:)/i.test(s)) return s;
  return "";
}

function inline(text) {
  let s = escapeHtml(text);
  const stash = [];
  const hold = (html) => {
    stash.push(html);
    return `\uE000${stash.length - 1}\uE000`;
  };
  // Inline code first, so its content is not formatted.
  s = s.replace(/`([^`]+)`/g, (_, code) => hold(`<code>${code}</code>`));
  // Images and links (URLs are already HTML-escaped; decode &amp; for href).
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, url) => {
    const href = safeUrl(url.replace(/&amp;/g, "&"));
    if (!href || !/^https?:/i.test(href)) return alt;
    return hold(`<img src="${escapeHtml(href)}" alt="${alt}" loading="lazy">`);
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const href = safeUrl(url.replace(/&amp;/g, "&"));
    if (!href) return label;
    return hold(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  });
  s = s.replace(/&lt;(https?:\/\/[^&\s]+)&gt;/g, (_, url) => hold(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`));
  // Emphasis.
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/==([^=]+)==/g, '<mark>$1</mark>');
  s = s.replace(/\\([\\`*_[\]<>#|~.-])/g, (_, ch) => hold(escapeHtml(ch)));
  // Restore placeholders last.
  s = s.replace(/\uE000(\d+)\uE000/g, (_, i) => stash[Number(i)] || "");
  return s;
}

function parseFrontmatter(markdown) {
  const m = String(markdown || "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { props: [], body: String(markdown || "") };
  const props = [];
  let current = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (/^\s+-\s+/.test(line) && current) {
      const value = line.replace(/^\s+-\s+/, "").trim().replace(/^"|"$/g, "");
      current.values.push(value);
      continue;
    }
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const raw = line.slice(idx + 1).trim();
    current = { key, values: [], scalar: raw.replace(/^"|"$/g, "") };
    props.push(current);
  }
  return { props, body: String(markdown || "").slice(m[0].length) };
}

function renderTable(lines) {
  if (lines.length < 2) return `<p>${inline(lines.join(" "))}</p>`;
  const split = (line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
  const head = split(lines[0]);
  const body = lines.slice(2).map(split);
  const html = [`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>`];
  for (const row of body) html.push(`<tr>${row.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`);
  html.push("</tbody></table>");
  return html.join("");
}

function renderBlocks(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    // Fenced code.
    const fence = line.match(/^(`{3,}|~{3,})(.*)$/);
    if (fence) {
      const marker = fence[1][0].repeat(fence[1].length);
      const lang = fence[2].trim();
      const buf = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith(marker)) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1;
      out.push(`<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ""}>${escapeHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }
    // Heading.
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      i += 1;
      continue;
    }
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      out.push("<hr>");
      i += 1;
      continue;
    }
    // Table.
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const buf = [line, lines[i + 1]];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i += 1;
      }
      out.push(renderTable(buf));
      continue;
    }
    // Blockquote.
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${renderBlocks(buf.join("\n"))}</blockquote>`);
      continue;
    }
    // Lists (single level + indented continuation).
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items = [];
      while (i < lines.length && /^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
        const item = lines[i].replace(/^\s*(?:[-*+]|\d+\.)\s+/, "");
        items.push(item);
        i += 1;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
          items[items.length - 1] += ` ${lines[i].trim()}`;
          i += 1;
        }
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((it) => `<li>${inline(it)}</li>`).join("")}</${tag}>`);
      continue;
    }
    // Paragraph: collect until a blank line or a block start.
    const buf = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6})\s+|^\s*>|^\s*(?:[-*+]|\d+\.)\s+|^`{3,}|^\s*\|.*\|\s*$/.test(lines[i])) {
      buf.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${inline(buf.join("\n"))}</p>`);
  }
  return out.join("\n");
}

export function renderMarkdownPreview(markdown) {
  const { props, body } = parseFrontmatter(markdown);
  let fm = "";
  if (props.length) {
    fm = `<div class="preview-fm"><div class="preview-fm-title">属性</div>${props.map((p) => {
      const val = p.values.length ? p.values.join(", ") : p.scalar;
      return `<div class="preview-fm-row"><span>${escapeHtml(p.key)}</span><b>${escapeHtml(val)}</b></div>`;
    }).join("")}</div>`;
  }
  return `${fm}<div class="preview-body">${renderBlocks(body)}</div>`;
}
