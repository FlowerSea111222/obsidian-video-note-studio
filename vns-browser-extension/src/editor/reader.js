/** A14: Reader mode overlay (open/close, font-size cycle, Esc to leave).
 *  Kept apart from editor.js so the clipping editor stays focused on notes.
 */
export function createReader({ $, state, renderMarkdownPreview, composeNote, saveSettings }) {
  function readerFontClass() {
    const size = (state.settings && state.settings.readerFontSize) || "md";
    return size === "sm" ? "font-sm" : size === "lg" ? "font-lg" : "font-md";
  }
  function applyReaderFont() {
    const box = $("readerMode");
    if (!box) return;
    box.classList.remove("font-sm", "font-md", "font-lg");
    box.classList.add(readerFontClass());
  }
  async function cycleReaderFont(dir) {
    const sizes = ["sm", "md", "lg"];
    const cur = (state.settings && state.settings.readerFontSize) || "md";
    let i = sizes.indexOf(cur);
    if (i < 0) i = 1;
    i = Math.max(0, Math.min(sizes.length - 1, i + dir));
    state.settings = await saveSettings({ readerFontSize: sizes[i] });
    applyReaderFont();
  }
  function openReader() {
    const overlay = $("readerMode");
    if (!overlay) return;
    const note = composeNote();
    const html = renderMarkdownPreview(note.markdown);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    $("readerArticle").replaceChildren(...Array.from(parsed.body.childNodes));
    const hint = $("readerSourceHint");
    if (hint) hint.textContent = note.noteName || state.noteName || state.page.title || "";
    applyReaderFont();
    overlay.classList.remove("hidden");
    state.readerOpen = true;
    const scroll = $("readerScroll");
    if (scroll) scroll.scrollTop = 0;
  }
  function closeReader() {
    const overlay = $("readerMode");
    if (!overlay) return;
    overlay.classList.add("hidden");
    state.readerOpen = false;
  }
  function bindReader() {
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
    on("readerModeBtn", openReader);
    on("readerCloseBtn", closeReader);
    on("readerFontDown", () => cycleReaderFont(-1));
    on("readerFontUp", () => cycleReaderFont(1));
    on("readerFontReset", async () => {
      state.settings = await saveSettings({ readerFontSize: "md" });
      applyReaderFont();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.readerOpen) closeReader();
    });
  }
  return { bindReader, openReader, closeReader };
}
