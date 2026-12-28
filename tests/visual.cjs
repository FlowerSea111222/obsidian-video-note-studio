// 视觉回归基线：把设置页（magpie 开/关两种状态）的渲染结果序列化成静态 HTML 快照，
// 与 tests/visual/settings.snapshot.html 逐行比对。结构 / 类名 / 文案 / 行顺序 / 显隐（display）变了都要更新基线，
// 防止重构悄悄改掉界面。更新基线：npm run visual:update
// 运行: node tests/visual.cjs
const fs = require("fs");
const path = require("path");
const { renderSettingsTab } = require("./settings-harness.cjs");

const BASELINE = path.join(__dirname, "visual", "settings.snapshot.html");

const esc = (v) => String(v == null ? "" : v)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const clsOf = (el) => String((el && el.cls) || "").split(/\s+/).filter(Boolean).sort().join(" ");

/** 按文档顺序输出节点树；Setting 行（Obsidian 里会插进 container）按创建顺序输出在所属容器下 */
function serializeTab(root, settingsSeen) {
  const rowsOf = new Map();
  for (const st of settingsSeen) {
    const c = st.container;
    if (!rowsOf.has(c)) rowsOf.set(c, []);
    rowsOf.get(c).push(st);
  }
  const out = [];
  const rowHtml = (st) => {
    const attrs = [
      `class="setting-item"`,
      `name="${esc(st.name)}"`,
      st.desc ? `desc="${esc(st.desc)}"` : "",
    ].filter(Boolean).join(" ");
    const parts = [];
    for (const b of st.buttons || []) if (b.buttonText) parts.push(`<button>${esc(b.buttonText)}</button>`);
    for (const t of st.toggles || []) parts.push(`<toggle value="${esc(t.value)}" />`);
    for (const t of st.texts || []) parts.push(`<text value="${esc(t.value)}" placeholder="${esc(t.placeholder)}" />`);
    for (const d of st.dropdowns || []) parts.push(`<dropdown value="${esc(d.value)}" />`);
    for (const s of st.sliders || []) parts.push(`<slider value="${esc(s.value)}" />`);
    for (const t of st.textAreas || []) parts.push(`<textarea value="${esc(t.value)}" />`);
    return `<div ${attrs}>${parts.join("")}</div>`;
  };
  const walk = (el, pad) => {
    if (!el) return;
    const tag = String(el.tagName || "div").toLowerCase();
    const attrs = [];
    if (clsOf(el)) attrs.push(`class="${esc(clsOf(el))}"`);
    if (el.dataset && el.dataset.sec) attrs.push(`data-sec="${esc(el.dataset.sec)}"`);
    if (el.style && el.style.display) attrs.push(`style="display:${esc(el.style.display)}"`);
    if (el.attrs) {
      for (const k of Object.keys(el.attrs).sort()) attrs.push(`${esc(k)}="${esc(el.attrs[k])}"`);
    }
    const text = el.text ? esc(el.text) : "";
    const rows = rowsOf.get(el) || [];
    const children = (el.children || []).filter(Boolean);
    if (!text && !rows.length && !children.length && attrs.length <= 1) return;
    out.push(`${pad}<${tag}${attrs.length ? " " + attrs.join(" ") : ""}>${text}`);
    for (const r of rows) out.push(`${pad}  ${rowHtml(r)}`);
    for (const c of children) walk(c, pad + "  ");
    out.push(`${pad}</${tag}>`);
  };
  walk(root, "");
  return out.join("\n");
}

const blocks = [];
for (const magpie of [true, false]) {
  const { tab, settingsSeen } = renderSettingsTab(magpie);
  blocks.push(`<!-- magpie=${magpie} · ${settingsSeen.length} 个设置项 -->\n${serializeTab(tab.containerEl, settingsSeen)}`);
}
const generated = blocks.join("\n\n") + "\n";

if (process.argv.includes("--update")) {
  fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
  fs.writeFileSync(BASELINE, generated, "utf8");
  console.log(`已更新视觉基线：${path.relative(process.cwd(), BASELINE)}（${generated.split("\n").length} 行）`);
  process.exit(0);
}

if (!fs.existsSync(BASELINE)) {
  console.error(`缺少视觉基线 ${BASELINE}，先运行 npm run visual:update`);
  process.exit(1);
}
const expected = fs.readFileSync(BASELINE, "utf8").replace(/\r\n/g, "\n");
const a = expected.split("\n");
const b = generated.replace(/\r\n/g, "\n").split("\n");
if (expected === generated.replace(/\r\n/g, "\n")) {
  console.log(`PASS 视觉回归：设置页快照一致（${b.length - 1} 行，magpie 开/关两种状态）`);
  process.exit(0);
}
console.log("FAIL 视觉回归：设置页渲染快照与基线不一致（确认改动符合预期后运行 npm run visual:update）");
let shown = 0;
const max = Math.max(a.length, b.length);
for (let i = 0; i < max && shown < 12; i += 1) {
  if (a[i] !== b[i]) {
    console.log(`  第 ${i + 1} 行`);
    console.log(`    - 基线: ${a[i] === undefined ? "(无)" : a[i].slice(0, 160)}`);
    console.log(`    + 现在: ${b[i] === undefined ? "(无)" : b[i].slice(0, 160)}`);
    shown += 1;
  }
}
console.log(`  基线 ${a.length} 行 / 现在 ${b.length} 行`);
process.exit(1);
