// 自带 PDF 阅读器：pdf.js 渲染 + 文本层（可选中复制）+ 翻页/缩放
import * as pdfjsLib from "./pdf.min.mjs";
import { TextLayerBuilder } from "./pdf_viewer.mjs";

const params = new URLSearchParams(location.search);
const fileUrl = params.get("file");
const titleParam = params.get("title") || "";

const el = {
  viewer: document.getElementById("viewer"),
  container: document.getElementById("viewerContainer"),
  pageNo: document.getElementById("pageNo"),
  pageCount: document.getElementById("pageCount"),
  prev: document.getElementById("prev"),
  next: document.getElementById("next"),
  zoomIn: document.getElementById("zoomIn"),
  zoomOut: document.getElementById("zoomOut"),
  zoomLabel: document.getElementById("zoomLabel"),
  fitWidth: document.getElementById("fitWidth"),
  fitPage: document.getElementById("fitPage"),
  docTitle: document.getElementById("docTitle"),
  err: document.getElementById("err"),
};

function showError(msg) {
  el.err.hidden = false;
  el.err.textContent = msg;
}

pdfjsLib.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";

const state = {
  doc: null,
  page: 1,
  zoom: 1,
  fit: "width", // width | page | zoom
  rendering: false,
  pending: false,
  baseViewport: null,
};

function currentScale() {
  if (!state.baseViewport) return 1;
  const pad = 32;
  const availW = Math.max(160, el.container.clientWidth - pad);
  const availH = Math.max(160, el.container.clientHeight - pad);
  if (state.fit === "page") {
    const s = Math.min(availW / state.baseViewport.width, availH / state.baseViewport.height);
    return Math.max(0.2, s * state.zoom);
  }
  if (state.fit === "width") return Math.max(0.2, (availW / state.baseViewport.width) * state.zoom);
  return state.zoom;
}

async function renderPage() {
  if (!state.doc) return;
  if (state.rendering) { state.pending = true; return; }
  state.rendering = true;
  try {
    const page = await state.doc.getPage(state.page);
    if (!state.baseViewport) state.baseViewport = page.getViewport({ scale: 1 });
    const scale = currentScale();
    const viewport = page.getViewport({ scale });

    el.viewer.textContent = "";
    const pageEl = document.createElement("div");
    pageEl.className = "page";
    pageEl.style.width = `${Math.floor(viewport.width)}px`;
    pageEl.style.height = `${Math.floor(viewport.height)}px`;
    el.viewer.appendChild(pageEl);

    const ratio = window.devicePixelRatio || 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    pageEl.appendChild(canvas);

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(ratio, ratio);
    await page.render({ canvasContext: ctx, viewport, background: "#ffffff", intent: "display" }).promise;

    // 文本层（选中复制）
    try {
      const builder = new TextLayerBuilder({
        pdfPage: page,
        onAppend: (div) => {
          div.style.setProperty("--scale-factor", String(scale));
          pageEl.appendChild(div);
        },
      });
      await builder.render({ viewport });
    } catch (e) {
      console.warn("[vns-pdf] 文本层失败", e && e.message);
    }

    el.pageNo.value = String(state.page);
    el.pageCount.textContent = `/ ${state.doc.numPages}`;
    el.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    el.prev.disabled = state.page <= 1;
    el.next.disabled = state.page >= state.doc.numPages;
  } catch (e) {
    showError(`这一页渲染失败：${(e && e.message) || e}`);
  } finally {
    state.rendering = false;
    if (state.pending) {
      state.pending = false;
      renderPage();
    }
  }
}

function goTo(n) {
  if (!state.doc) return;
  const p = Math.min(Math.max(1, n), state.doc.numPages);
  if (p === state.page) return;
  state.page = p;
  renderPage();
}

el.prev.onclick = () => goTo(state.page - 1);
el.next.onclick = () => goTo(state.page + 1);
el.pageNo.onchange = () => goTo(Number(el.pageNo.value) || 1);
el.zoomIn.onclick = () => { state.zoom = Math.min(4, state.zoom * 1.2); state.fit = state.fit === "page" ? "page" : "width"; renderPage(); };
el.zoomOut.onclick = () => { state.zoom = Math.max(0.3, state.zoom / 1.2); state.fit = state.fit === "page" ? "page" : "width"; renderPage(); };
el.fitWidth.onclick = () => { state.fit = "width"; state.zoom = 1; renderPage(); };
el.fitPage.onclick = () => { state.fit = "page"; state.zoom = 1; renderPage(); };

document.addEventListener("keydown", (ev) => {
  if (ev.target && ev.target.tagName === "INPUT") return;
  if (ev.key === "ArrowLeft" || ev.key === "PageUp") goTo(state.page - 1);
  else if (ev.key === "ArrowRight" || ev.key === "PageDown" || ev.key === " ") { ev.preventDefault(); goTo(state.page + 1); }
  else if (ev.key === "Home") goTo(1);
  else if (ev.key === "End") goTo(state.doc ? state.doc.numPages : 1);
  else if (ev.key === "+" || ev.key === "=") el.zoomIn.click();
  else if (ev.key === "-") el.zoomOut.click();
});

el.container.addEventListener("wheel", (ev) => {
  if (!ev.ctrlKey) return;
  ev.preventDefault();
  if (ev.deltaY < 0) el.zoomIn.click();
  else el.zoomOut.click();
}, { passive: false });

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.fit !== "zoom") renderPage(); }, 180);
});

async function main() {
  if (!fileUrl) { showError("没有拿到 PDF 地址"); return; }
  try {
    el.docTitle.textContent = titleParam || "";
    const task = pdfjsLib.getDocument({
      url: fileUrl,
      cMapUrl: "./cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "./standard_fonts/",
      wasmUrl: "./wasm/",
      iccUrl: "./iccs/",
      isEvalSupported: false,
    });
    state.doc = await task.promise;
    el.pageCount.textContent = `/ ${state.doc.numPages}`;
    document.title = titleParam || "PDF";
    renderPage();
  } catch (e) {
    showError(`打不开这个 PDF：${(e && e.message) || e}`);
  }
}

main();
