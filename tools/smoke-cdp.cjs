#!/usr/bin/env node
/**
 * 真机冒烟（需要 Obsidian 开着并带 --remote-debugging-port）
 *
 * 用法：
 *   1) 关掉 Obsidian，用带调试端口的命令启动：
 *        "D:\obsidian\Obsidian.exe" --remote-debugging-port=9223
 *   2) node tools/smoke-cdp.cjs [--port 9223]
 *
 * 覆盖：插件加载 / 版本 / PDF 引擎（解包+校验+能 getDocument）/ 设置页渲染 /
 *       收藏卡片墙能打开 / 期间没有 vns 相关异常。
 * 退出码：0 全过，1 有失败。
 */
const http = require("http");

const argPort = (() => {
  const i = process.argv.indexOf("--port");
  return i > 0 ? Number(process.argv[i + 1]) : 9223;
})();
const PORT = Number.isFinite(argPort) ? argPort : 9223;

function getJson(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port: PORT, path: urlPath, timeout: 8000 }, (res) => {
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (d) => { buf += d; });
      res.on("end", () => {
        try { resolve(JSON.parse(buf)); } catch (e) { reject(new Error("CDP 返回不是 JSON")); }
      });
    });
    req.on("timeout", () => { req.destroy(new Error("连不上调试端口 " + PORT)); });
    req.on("error", reject);
  });
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method) events.push(m);
    };
    ws.onopen = () => resolve({
      ws, events,
      send(method, params = {}) {
        return new Promise((res, rej) => {
          const mid = ++id;
          pending.set(mid, (m) => (m.error ? rej(new Error(method + ": " + m.error.message)) : res(m.result)));
          ws.send(JSON.stringify({ id: mid, method, params }));
          setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error("timeout " + method)); } }, 180000);
        });
      },
      async evaluate(expr) {
        const r = await this.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1200));
        return r.result.value;
      },
    });
    ws.onerror = () => reject(new Error("WebSocket 连接失败"));
  });
}

let pass = 0;
const fails = [];
const ok = (name, cond, extra) => {
  if (cond) { pass += 1; console.log("PASS " + name); }
  else { fails.push(name + (extra ? " | " + extra : "")); console.log("FAIL " + name + (extra ? " | " + extra : "")); }
};

(async () => {
  const list = await getJson("/json/list");
  const mainT = (list || []).find((t) => t.type === "page" && String(t.url).startsWith("app://obsidian.md"));
  if (!mainT) throw new Error("没找到 Obsidian 主窗口（确认带 --remote-debugging-port 启动）");
  const c = await connect(mainT.webSocketDebuggerUrl);
  await c.send("Runtime.enable").catch(() => {});
  await c.send("Log.enable").catch(() => {});

  // 1) 插件加载与版本
  const env = JSON.parse(await c.evaluate(`(async () => {
    const P = window.app.plugins.plugins["video-note-studio"];
    return JSON.stringify({
      loaded: !!P,
      version: P && P.manifest && P.manifest.version,
      enabled: !!(P && window.app.plugins.enabledPlugins && window.app.plugins.enabledPlugins.has("video-note-studio")),
      hasPdfjs: !!(P && typeof P.pdfAssetBase === "function"),
      hasCheckDeps: !!(P && typeof P.checkDependencies === "function"),
    });
  })()`));
  ok("插件已加载且启用", env.loaded && env.enabled, JSON.stringify(env));
  console.log("     版本：" + env.version);

  // 2) PDF 引擎：解包 + 校验 + getDocument 可用
  const pdf = JSON.parse(await c.evaluate(`(async () => {
    const P = window.app.plugins.plugins["video-note-studio"];
    try {
      const t0 = Date.now();
      const base = await P.pdfAssetBase();
      const lib = await P.loadPdfjs(base);
      return JSON.stringify({ ok: !!(lib && lib.getDocument), ms: Date.now() - t0, base: String(base).slice(0, 40) });
    } catch (e) { return JSON.stringify({ ok: false, err: String((e && e.message) || e).slice(0, 200) }); }
  })()`));
  ok("PDF 引擎可解包并加载（pdf.js getDocument）", pdf.ok, pdf.err || "");

  // 3) 依赖自检能跑（pdfjs 行必须绿）
  const dep = JSON.parse(await c.evaluate(`(async () => {
    const P = window.app.plugins.plugins["video-note-studio"];
    try {
      const r = await P.checkDependencies({ silent: true });
      const pdfRow = (r.rows || []).find((x) => x.id === "pdfjs");
      return JSON.stringify({
        rows: (r.rows || []).length,
        pdfOk: !!(pdfRow && pdfRow.ok),
        pdfDetail: pdfRow ? pdfRow.detail : "",
        missingRequired: (r.missingRequired || []).map((x) => x.id),
      });
    } catch (e) { return JSON.stringify({ err: String((e && e.message) || e).slice(0, 200) }); }
  })()`));
  ok("依赖自检可执行且 PDF 行是绿的", !dep.err && dep.pdfOk, dep.err || dep.pdfDetail);

  // 4) 设置页渲染（弹窗可能开在 popout 窗口里，两个都查）
  await c.evaluate('window.app.setting.open(); window.app.setting.openTabById("video-note-studio"); "ok"');
  await new Promise((r) => setTimeout(r, 2500));
  const list2 = await getJson("/json/list");
  const settingsTarget = (list2 || []).find((t) => t.type === "page" && /设置/.test(String(t.title || "")));
  let settingsInfo = null;
  if (settingsTarget) {
    const sc = await connect(settingsTarget.webSocketDebuggerUrl);
    settingsInfo = JSON.parse(await sc.evaluate(`(() => {
      const pop = document.querySelector(".vns-settings") ? document : document;
      return JSON.stringify({
        sections: [...pop.querySelectorAll(".vns-set-section h3")].length,
        rows: pop.querySelectorAll(".setting-item").length,
        folds: pop.querySelectorAll("details.vns-set-fold").length,
        hasAdv: [...pop.querySelectorAll(".setting-item-name")].some((n) => /高级选项/.test(n.textContent || "")),
      });
    })()`));
    sc.ws.close();
  }
  ok("设置页能渲染（5 分区 / ≥40 行 / 无「高级选项」）",
    !!settingsInfo && settingsInfo.sections === 5 && settingsInfo.rows >= 40 && !settingsInfo.hasAdv,
    settingsInfo ? JSON.stringify(settingsInfo) : "找不到设置窗口");

  // 5) 收藏卡片墙能打开（先关设置弹窗：面板会开在「当前活动窗口」，设置还开着就落到 popout 里了）
  await c.evaluate('try { window.app.setting.close(); } catch (e) {} "ok"');
  await new Promise((r) => setTimeout(r, 800));
  const hub = JSON.parse(await c.evaluate(`(async () => {
    try {
      window.app.commands.executeCommandById("video-note-studio:open-fav-hub");
      await new Promise((r) => setTimeout(r, 3500));
      const modal = document.querySelector(".modal");
      const out = { opened: !!modal, text: modal ? String(modal.textContent || "").slice(0, 60) : "" };
      for (const b of [...document.querySelectorAll(".modal-close-button")].slice(0, 3)) { try { b.click(); } catch (e) {} }
      return JSON.stringify(out);
    } catch (e) { return JSON.stringify({ err: String((e && e.message) || e).slice(0, 200) }); }
  })()`));
  ok("收藏卡片墙能打开（平台选择弹窗）", hub.opened && /收藏/.test(hub.text || ""), JSON.stringify(hub));

  // 6) 期间没有 vns 相关异常
  const errs = c.events
    .filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Log.entryAdded" && e.params.entry.level === "error"))
    .map((e) => (e.method === "Runtime.exceptionThrown"
      ? "EXC " + ((e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description) || e.params.exceptionDetails.text || "")
      : "LOG " + (e.params.entry.text || "")))
    .filter((s) => /vns|video-note/i.test(s));
  ok("期间没有 vns 相关异常", errs.length === 0, errs.slice(0, 3).join(" || "));

  c.ws.close();
  console.log(`\n${pass} passed / ${fails.length} failed  （真机冒烟）`);
  if (fails.length) {
    console.log("失败项：\n" + fails.join("\n"));
    process.exit(1);
  }
})().catch((e) => {
  console.error("真机冒烟无法进行：" + ((e && e.message) || e));
  console.error("提示：先带 --remote-debugging-port=9223 启动 Obsidian，再运行本脚本。");
  process.exit(2);
});
