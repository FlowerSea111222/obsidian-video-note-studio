/* 小型纯工具函数（自动搬出，函数体无 this.） */

function raceTimeout(p, ms, fallback) {
  return Promise.race([
    Promise.resolve(p).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

/**
 * 带超时的 requestUrl：Obsidian 的 requestUrl 默认没有超时，网络半死时界面会一直挂着。
 * 超时后按失败拒绝（底层请求由运行时自行结束），opts 与 requestUrl 相同，返回同样的结果对象。
 */
function requestUrlTimeout(opts, timeoutMs) {
  const ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : 20000;
  const label = String((opts && opts.url) || "").slice(0, 90);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`请求超时（${Math.round(ms / 1000)}s）：${label}`));
    }, ms);
    Promise.resolve().then(() => requestUrl(opts)).then(
      (v) => { if (settled) return; settled = true; clearTimeout(timer); resolve(v); },
      (e) => { if (settled) return; settled = true; clearTimeout(timer); reject(e); },
    );
  });
}

/** 静默 catch 用的记录器：把被吞掉的错误写一条进诊断日志环形缓冲（不改流程、不改返回值） */
function swallow(tag, e) {
  try {
    if (e === undefined || e === null) return;
    const msg = (e && e.message) ? e.message : String(e);
    if (vnsLog && typeof vnsLog.push === "function") {
      vnsLog.push("warn", `${tag || "忽略"}：${String(msg).slice(0, 300)}`);
    }
  } catch (e2) { /* 记日志失败不能影响主流程 */ }
}

function isEncryptedSecret(value) {
  return typeof value === "string" && value.startsWith(SECRET_PREFIX);
}

/* ---------------- 术语表纠错（P1，本地替换，不花 token） ----------------
 * 转录里的专有名词经常错一两个字（Claude→Cluade、Ollama→Olama）。
 * 只做「同长度、纯替换」的近似匹配：不做增删，所以不会把「我们」改成「你们」；
 * 短词（≤2 字）只认精确匹配，宁缺毋滥。
 */

/** 笔记温度：钳到 0–1，非法值回到 0.25（老版本写死的值） */
/* 材料预算：超长材料按「头 30% + 均匀抽样 + 尾 30%」裁剪，保住开头结论与结尾结论 */

/**
 * 材料预算（1.8.5 起按结构选段）：
 * - 有标题 / 时间戳的材料：按分数挑关键块，保持原文顺序，缺口插「已省略」标记；
 * - 无结构的纯长文：退回「头尾保真 + 中段均匀抽样」。
 * 头尾各保 15%，比 1.8.3 的 30% 少，把省下的预算让给结构选段。
 */

function frameHashDistance(a, b) {
  if (!a || !b || !a.length || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) d += 1;
  return d;
}

function killAllProcs() {
  for (const p of LIVE_PROCS) { try { p.kill(); } catch (e) { /* ignore */ } }
  LIVE_PROCS.clear();
}

/**
 * 逐字稿跟随：行按起始秒升序，返回「最后一条 start <= sec」的下标；所有行都在 sec 之后就 -1。
 */
/**
 * 由 Python 解释器路径推出 yt-dlp 可能装在哪（pip 的 console script）：
 *   Windows：<解释器目录>\yt-dlp.exe、<目录>\Scripts\yt-dlp.exe、<目录>\..\Scripts\yt-dlp.exe
 *   macOS/Linux：<目录>/yt-dlp（venv 的 bin/）、<目录>/bin/yt-dlp、../bin/yt-dlp，
 *   再补 Homebrew（/opt/homebrew/bin、/usr/local/bin）与 ~/.local/bin（pip --user 的落点）
 */
function ytDlpPythonCandidates(pyPath, win, home) {
  const p = String(pyPath || "");
  const sep = win ? "\\" : "/";
  const exe = win ? "yt-dlp.exe" : "yt-dlp";
  const sub = win ? "Scripts" : "bin";
  const out = [];
  if (/[\\/]/.test(p)) {
    const dir = p.replace(/[\\/][^\\/]*$/, "");
    if (dir) {
      out.push(dir + sep + exe);
      out.push(dir + sep + sub + sep + exe);
      out.push(dir + sep + ".." + sep + sub + sep + exe);
    }
  }
  if (!win) {
    out.push("/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp");
    const h = String(home || "").replace(/[\\/]+$/, "");
    if (h) out.push(h + "/.local/bin/yt-dlp");
  }
  return [...new Set(out)];
}

/**
 * 从 asr_bridge 的输出里挑出「用户能看懂的那一句」。
 * 原始 lastAsrError 会把整段 stderr 塞进来（CUDA DLL 路径、$ GET 命令行、[asr] 日志），
 * 800 多字里真正的错误只有最后一行——比如「Fresh cookies ... are needed」。
 */
function asrErrorText(raw) {
  const text = String(raw || "");
  if (!text.trim()) return "";
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const noise = (l) => /^\[asr\]/i.test(l)
    || /^\$/.test(l)
    || /^(GET|POST)\s+https?:/i.test(l)
    || /cublas|cudnn|cuda_nvrtc|site-packages|\.dll\b/i.test(l);
  const keep = lines.filter((l) => !noise(l));
  // 整段都是日志（没有一句人话）时别把日志当错误原样回显，直接给兜底文案
  if (!keep.length) return "本地转录失败（详情见诊断日志）";
  let pick = keep[keep.length - 1];
  pick = pick.replace(/^\[error\]\s*/i, "").replace(/^ERROR:\s*/i, "").replace(/^(https?:\/\/\S+):\s*/, (m, u) => (/\.(com|cn|net)\//.test(u) ? "" : m));
  pick = pick.replace(/\s+/g, " ").trim();
  if (!pick) return "本地转录失败（详情见诊断日志）";
  return pick.length > 160 ? pick.slice(0, 160) + "…" : pick;
}

/**
 * 从一串 Python 候选的探测结果里选出最终结论。
 * 规则：谁真的装上了 faster-whisper / opencc 就用谁（venv 排在最前，所以优先）；
 * 都没有时退回第一个能跑起来的解释器，再没有就报错——不再因为第一个候选是
 * Windows 商店占位符（退出码 9009）就断定为「未安装」。
 */
function pickAsrDeps(list) {
  const arr = Array.isArray(list) ? list.filter(Boolean) : [];
  if (!arr.length) return null;
  const withPkg = arr.find((x) => x.ok && (x.fasterWhisper || x.opencc));
  if (withPkg) return withPkg;
  const ran = arr.find((x) => x.ok);
  return ran || arr[0];
}

/** 本地转录要求 Python ≥ 3.11（faster-whisper 与 asr_bridge.py 的语法/API 依赖） */
function pythonVersionOk(ver) {
  const m = String(ver || "").match(/^(\d+)\.(\d+)/);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > 3 || (major === 3 && minor >= 11);
}

/* ---------------- 播放器快捷键（设置里可自定义）+ 长按倍速 ---------------- */

/** 动作表：键盘存 settings.playerKeys（动作 id → code 数组），鼠标存 settings.playerMouse（动作 id → 手势） */
const PLAYER_SHORTCUT_ACTIONS = [
  { id: "playPause", name: "播放 / 暂停", defaults: ["Space", "KeyK"], mouse: "click" },
  { id: "seekBack", name: "后退 5 秒", defaults: ["ArrowLeft"], mouse: "" },
  { id: "seekForward", name: "前进 5 秒", defaults: ["ArrowRight"], mouse: "" },
  { id: "volumeUp", name: "音量 +", defaults: ["ArrowUp"], mouse: "" },
  { id: "volumeDown", name: "音量 −", defaults: ["ArrowDown"], mouse: "" },
  { id: "mute", name: "静音", defaults: ["KeyM"], mouse: "" },
  { id: "fullscreen", name: "全屏", defaults: ["KeyF"], mouse: "dblclick" },
];

/** 按住这么久才进入长按态（短按仍只跳 5 秒） */
const PLAYER_HOLD_DELAY_MS = 320;
/** 长按快退 / 暂停态快进：每 80ms 移动 0.16 秒 = 2 倍速步进 */
const PLAYER_HOLD_TICK_MS = 80;
const PLAYER_HOLD_SPEED = 2;
/** 鼠标单击 → 双击 的判定窗口（毫秒）：两次点击落在这个窗口内只触发双击动作，单击等窗口超时再触发 */
const PLAYER_MOUSE_DBL_MS = 280;

/** 当前生效键位：{ 动作 id: [code] }；settings.playerKeys 没写的动作沿用默认 */
function playerShortcutCodes(settings) {
  const over = settings && settings.playerKeys && typeof settings.playerKeys === "object" ? settings.playerKeys : {};
  const out = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    const own = over[act.id];
    const codes = Array.isArray(own) ? own.filter((c) => typeof c === "string" && c) : act.defaults.slice();
    out[act.id] = codes.slice(0, 4);
  }
  return out;
}

/** { code: 动作 id }；同一个键绑了多个动作时以动作表排前面的为准 */
function playerShortcutMap(settings) {
  const codes = playerShortcutCodes(settings);
  const map = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    for (const code of codes[act.id]) if (!map[code]) map[code] = act.id;
  }
  return map;
}

/** 这个键（KeyboardEvent.code）对应什么动作；没绑返回 "" */
function playerShortcutAction(code, settings) {
  if (!code) return "";
  return playerShortcutMap(settings)[String(code)] || "";
}

/** 键码的显示名：KeyP → P，Digit1 → 1，Space → 空格，ArrowLeft → ← */
function playerShortcutLabel(code) {
  const s = String(code || "");
  const beauty = {
    Space: "空格", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
    Enter: "回车", Escape: "Esc", Tab: "Tab", Backspace: "退格", Delete: "Delete",
    Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  };
  if (beauty[s]) return beauty[s];
  if (/^Key[A-Z]$/.test(s)) return s.slice(3);
  if (/^Digit[0-9]$/.test(s)) return s.slice(5);
  if (/^Numpad/.test(s)) return "小键盘 " + s.slice(6);
  return s || "—";
}

/** 设置页显示用：某个动作当前的键位文案 */
function playerShortcutText(settings, actionId) {
  const codes = playerShortcutCodes(settings)[actionId] || [];
  return codes.length ? codes.map(playerShortcutLabel).join(" / ") : "（未绑定）";
}

/** 给某动作换一个新键：返回新的 playerKeys 对象（同一个键从其它动作里移除，避免一个键两用） */
function playerShortcutWithCode(prev, actionId, code) {
  if (!code || !PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerShortcutCodes({ playerKeys: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    next[act.id] = act.id === actionId ? [String(code)] : (cur[act.id] || []).filter((c) => c !== code);
  }
  return next;
}

/** 清除某动作的键盘绑定（写一个显式空数组覆盖默认键位），其它动作不变 */
function playerShortcutClear(prev, actionId) {
  if (!PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerShortcutCodes({ playerKeys: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    next[act.id] = act.id === actionId ? [] : (cur[act.id] || []);
  }
  return next;
}

/** 当前生效的鼠标手势：{ 动作 id: "click" | "dblclick" | "" }；settings.playerMouse 显式写过的覆盖默认 */
function playerMouseBindings(settings) {
  const over = settings && settings.playerMouse && typeof settings.playerMouse === "object" ? settings.playerMouse : {};
  const out = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    const own = over[act.id];
    const gesture = own === "click" || own === "dblclick" ? own : "";
    out[act.id] = Object.prototype.hasOwnProperty.call(over, act.id) ? gesture : (act.mouse || "");
  }
  return out;
}

/** 某个鼠标手势绑定到哪个动作；没绑返回 "" */
function playerMouseAction(gesture, settings) {
  if (gesture !== "click" && gesture !== "dblclick") return "";
  const map = playerMouseBindings(settings);
  for (const act of PLAYER_SHORTCUT_ACTIONS) if (map[act.id] === gesture) return act.id;
  return "";
}

/** 设置页显示用：某个动作当前的鼠标手势文案 */
function playerMouseText(settings, actionId) {
  const g = playerMouseBindings(settings)[actionId] || "";
  return g === "click" ? "单击" : g === "dblclick" ? "双击" : "（未绑定）";
}

/** 给某动作换一个鼠标手势：返回新的 playerMouse 对象（同一个手势从其它动作里移除，避免重复绑定） */
function playerMouseWithGesture(prev, actionId, gesture) {
  if ((gesture !== "click" && gesture !== "dblclick") || !PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerMouseBindings({ playerMouse: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    if (act.id === actionId) next[act.id] = gesture;
    else next[act.id] = cur[act.id] === gesture ? "" : cur[act.id];
  }
  return next;
}

/** 清除某动作的鼠标绑定（写显式 "" 覆盖默认），其它动作不变 */
function playerMouseClear(prev, actionId) {
  if (!PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerMouseBindings({ playerMouse: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) next[act.id] = act.id === actionId ? "" : cur[act.id];
  return next;
}

/**
 * 鼠标单击 / 双击识别状态机：
 *  - 每次 click 先进入待定；在 delayMs（默认 280ms）内再来一次 click → 判定为双击，取消待定的单击，只触发一次 onGesture("dblclick")；
 *  - 窗口内没有第二次点击 → 超时后触发 onGesture("click")；
 *  - 浏览器自带 detail >= 3 的多余点击忽略；非左键忽略；同一个事件对象重复调用忽略。
 * 返回 { onClick, cancel, pending }。
 */
function createMouseClickRecognizer(opts) {
  const options = opts || {};
  const delay = Number(options.delayMs) > 0 ? Number(options.delayMs) : PLAYER_MOUSE_DBL_MS;
  let timer = null;
  let lastEv = null;
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const fire = (kind) => { try { if (typeof options.onGesture === "function") options.onGesture(kind); } catch (e) { /* ignore */ } };
  const onClick = (ev) => {
    if (ev === lastEv) return false;
    lastEv = ev;
    if (ev && typeof ev.button === "number" && ev.button !== 0) return false;
    const detail = ev && typeof ev.detail === "number" ? ev.detail : 0;
    if (detail >= 3) { clear(); return false; }
    if (detail === 2 || timer) { clear(); fire("dblclick"); return true; }
    timer = setTimeout(() => { timer = null; fire("click"); }, delay);
    return true;
  };
  return { onClick, cancel: clear, pending: () => !!timer };
}

/** 长按时的倍数：设置里只能选 1.5 / 2 / 3 / 4（默认 2） */
function playerHoldFactor(settings) {
  const n = Number(settings && settings.playerHoldRate);
  return n === 1.5 || n === 2 || n === 3 || n === 4 ? n : PLAYER_HOLD_SPEED;
}

/** 长按方向键倍速播放的总开关（默认开） */
function playerHoldSeekOn(settings) {
  return !(settings && settings.playerHoldSeek === false);
}

/** 长按时的临时倍速 / 快退速度：当前倍速 × 倍数，封顶 8x */
function holdPlayRate(rate, factor) {
  const cur = Number(rate) > 0 ? Number(rate) : 1;
  const f = Number(factor) > 0 ? Number(factor) : PLAYER_HOLD_SPEED;
  return Math.min(8, Math.max(1, Math.round(cur * f * 100) / 100));
}

/** 把事件还原成 KeyboardEvent.code（旧内核 / 合成事件可能没有 code） */
function keyCodeOf(ev) {
  if (!ev) return "";
  if (ev.code) return String(ev.code);
  const k = String(ev.key || "");
  if (k === " ") return "Space";
  if (/^[a-zA-Z]$/.test(k)) return "Key" + k.toUpperCase();
  if (/^[0-9]$/.test(k)) return "Digit" + k;
  return k;
}

/** 给 Obsidian scope.register 用的按键名（字母小写、空格是 " "、方向键原名） */
function keyScopeName(code) {
  const s = String(code || "");
  if (/^Key[A-Z]$/.test(s)) return s.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(s)) return s.slice(5);
  if (/^Numpad[0-9]$/.test(s)) return s.slice(6);
  if (s === "Space") return " ";
  return s;
}

/**
 * 播放器键盘的公共状态机：
 *  - 普通动作（播放暂停 / 音量 / 静音 / 全屏）：按一次执行一次，忽略系统自动重复
 *  - 后退 / 前进键：按下立刻单步跳 5 秒；继续按住超过 delayMs 进入长按（onHoldStart("back"|"forward")），
 *    松开当前键或 cancel() 时结束（onHoldEnd）；系统自动重复的 keydown 一律忽略。
 * 返回 { onKeyDown, onKeyUp, cancel, isHolding, heldAction }。
 */
function createPlayerKeys(opts) {
  const options = opts || {};
  const delay = Number(options.delayMs) > 0 ? Number(options.delayMs) : PLAYER_HOLD_DELAY_MS;
  let pending = "";
  let timer = null;
  let holding = "";
  let lastHandledEv = null;
  const stopHold = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (holding) {
      const dir = holding;
      holding = "";
      try { if (typeof options.onHoldEnd === "function") options.onHoldEnd(dir); } catch (e) { /* ignore */ }
    }
    pending = "";
  };
  const isText = (ev) => {
    const t = ev && ev.target;
    if (!t) return false;
    const tag = t.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!t.isContentEditable;
  };
  const markHandled = (ev) => {
    lastHandledEv = ev;
    try { ev.__vnsKeyHandled = true; } catch (e) { /* ignore */ }
  };
  const onKeyDown = (ev) => {
    if (!ev) return false;
    if (ev === lastHandledEv || ev.__vnsKeyHandled) return true;
    if (isText(ev)) return false;
    const code = keyCodeOf(ev);
    if (!code) return false;
    const action = typeof options.actionOf === "function" ? options.actionOf(code) : "";
    if (!action) return false;
    try { ev.preventDefault(); } catch (e) { /* ignore */ }
    if (ev.repeat) { markHandled(ev); return true; }
    if (action === "seekBack" || action === "seekForward") {
      stopHold();
      pending = action;
      markHandled(ev);
      try { if (typeof options.onAction === "function") options.onAction(action, ev); } catch (e) { /* ignore */ }
      const holdOn = typeof options.holdEnabled === "function" ? !!options.holdEnabled() : options.holdEnabled !== false;
      if (holdOn) {
        timer = setTimeout(() => {
          timer = null;
          if (pending !== action) return;
          holding = action === "seekForward" ? "forward" : "back";
          try { if (typeof options.onHoldStart === "function") options.onHoldStart(holding); } catch (e) { /* ignore */ }
        }, delay);
      }
      return true;
    }
    markHandled(ev);
    stopHold();
    try { if (typeof options.onAction === "function") options.onAction(action, ev); } catch (e) { /* ignore */ }
    return true;
  };
  const onKeyUp = (ev) => {
    if (!pending && !holding) return false;
    const code = keyCodeOf(ev);
    const action = typeof options.actionOf === "function" ? options.actionOf(code) : "";
    if (action !== pending && !(holding && ((holding === "forward" && action === "seekForward") || (holding === "back" && action === "seekBack")))) return false;
    try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (e) { /* ignore */ }
    stopHold();
    return true;
  };
  return {
    onKeyDown, onKeyUp,
    cancel: stopHold,
    isHolding: () => !!holding,
    heldAction: () => pending || (holding === "forward" ? "seekForward" : holding === "back" ? "seekBack" : ""),
  };
}
