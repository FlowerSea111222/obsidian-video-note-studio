// 确认弹窗行为测试（不启动 Obsidian）：从逻辑源码切出 VnsConfirmModal，点「继续」必须真正执行回调，
// 点「取消」/直接关窗不执行。之前出现过 close() 先于 onOk 调用、把结果误判成取消的问题，这里锁住。
const assert = require("assert");
const { readLogicalSource, sliceClass: sliceClassOf } = require("./logical-src.cjs");
const src = readLogicalSource().src;
const sliceClass = (name) => sliceClassOf(src, name);

class ModalStub {
  constructor(app) { this.app = app; this.closed = false; }
  open() { if (typeof this.onOpen === "function") this.onOpen(); }
  close() { this.closed = true; if (typeof this.onClose === "function") this.onClose(); }
}
function mkEl() {
  const el = {
    children: [], text: "",
    createEl(tag, o) { const c = mkEl(); c.tag = tag; c.text = (o && o.text) || ""; c.cls = (o && o.cls) || ""; this.children.push(c); return c; },
    createDiv(o) { return this.createEl("div", o); },
    empty() { this.children.length = 0; },
  };
  return el;
}

const clsSrc = sliceClass("VnsConfirmModal");
assert.ok(clsSrc, "VnsConfirmModal 应存在");
const VnsConfirmModal = new Function("Modal", `${clsSrc}\nreturn VnsConfirmModal;`)(ModalStub);

function makeModal() {
  let hits = 0;
  const modal = new VnsConfirmModal({}, { title: "确认", detail: "详情", okText: "继续", cancelText: "取消" }, () => { hits += 1; });
  modal.contentEl = mkEl();
  return { modal, hits: () => hits };
}

let pass = 0;
function ok(name, cond) { assert.ok(cond, name); pass += 1; console.log("PASS " + name); }

{
  const { modal, hits } = makeModal();
  modal.open();
  assert.ok(modal.contentEl.children.some((c) => c.text === "确认"), "标题已渲染");
  const row = modal.contentEl.children.find((c) => c.cls === "vns-confirm-row");
  assert.ok(row && row.children.length === 2, "有两个按钮");
  row.children[0].onclick();
  ok("点「继续」执行回调并关闭弹窗", hits() === 1 && modal.closed === true);
}
{
  const { modal, hits } = makeModal();
  modal.open();
  const row = modal.contentEl.children.find((c) => c.cls === "vns-confirm-row");
  row.children[1].onclick();
  ok("点「取消」不执行回调并关闭弹窗", hits() === 0 && modal.closed === true);
}
{
  // 模拟 confirmExternalAction 的包装方式：onClose 里根据 modal.chosen 判定
  for (const click of ["ok", "cancel"]) {
    let settled = null;
    const modal = new VnsConfirmModal({}, { title: "t" }, () => { if (!settled) settled = true; });
    modal.contentEl = mkEl();
    const origClose = modal.onClose.bind(modal);
    modal.onClose = () => { try { origClose(); } catch (e) {} if (settled === null) settled = modal.chosen === true; };
    modal.open();
    const row = modal.contentEl.children.find((c) => c.cls === "vns-confirm-row");
    row.children[click === "ok" ? 0 : 1].onclick();
    ok(`confirmExternalAction 包装下点 ${click === "ok" ? "继续" : "取消"} → ${click === "ok"}`, settled === (click === "ok"));
  }
}

console.log(`\n${pass} passed / 0 failed （确认弹窗行为测试）`);
