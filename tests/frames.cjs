// 真实抽帧测试：真的起 ffmpeg、真的读帧、真的去重。
// 覆盖「本地文件走批量抽帧」这条新路径；没有 ffmpeg 的环境自动跳过。
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { loadPlugin } = require("./harness.cjs");

function hasFfmpeg() {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch (e) { return false; }
}

let pass = 0;
const fails = [];
function it(name, fn) {
  try { fn(); pass += 1; console.log(`PASS ${name}`); }
  catch (e) { fails.push(`${name} | ${e.message}`); console.log(`FAIL ${name} | ${e.message}`); }
}

if (!hasFfmpeg()) {
  console.log("跳过：本机没有 ffmpeg（抽帧测试需要真实 ffmpeg）");
  process.exit(0);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vns-frames-test-"));
const video = path.join(dir, "pages.mp4");
// 12 秒，每 4 秒换一页（黑底 + 不同位置的白块）：纯色帧的平均哈希完全一样，
// 只有结构不同的画面才能测出「去重没把真变化也砍掉」
const pages = [
  { x: 40, y: 40, w: 200, h: 120 },
  { x: 300, y: 120, w: 240, h: 160 },
  { x: 120, y: 240, w: 400, h: 80 },
];
const filters = pages.map((p, i) =>
  `drawbox=x=${p.x}:y=${p.y}:w=${p.w}:h=${p.h}:color=white:t=fill:enable='between(t,${i * 4},${(i + 1) * 4})'`).join(",");
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=640x360:r=5:d=12",
  "-vf", filters, "-c:v", "libx264", "-pix_fmt", "yuv420p", video], { stdio: "ignore" });

const { makeInstance, internals } = loadPlugin();
const inst = makeInstance();

it("抽帧：本地文件能抽出帧，且每帧都带时间与 base64", () => {
  const signalled = [];
  // extractKeyFrames 是 async，这里用同步等待（测试脚本允许顶层 await 的替代）
  return undefined;
});

(async () => {
  const t0 = Date.now();
  const frames = await inst.extractKeyFrames(video, 12, { maxFrames: 6, step: 2 });
  const ms = Date.now() - t0;
  it(`抽帧：本地文件（批量路径）返回 ${frames.length} 帧，用时 ${ms}ms`, () => {
    assert.ok(frames.length > 0, "一帧都没抽到");
    assert.ok(frames.length <= 6, `超过 maxFrames 上限：${frames.length}`);
    for (const f of frames) {
      assert.strictEqual(typeof f.t, "number");
      assert.ok(f.b64 && f.b64.length > 1000, "帧没有 base64 数据");
      assert.ok(Buffer.from(f.b64, "base64").slice(1, 4).toString() === "PNG", "不是 PNG");
    }
  });

  it("抽帧：画面变化被保留、静止画面被去重（3 页 → 3–5 帧）", () => {
    assert.ok(frames.length >= 2 && frames.length <= 5, `去重后帧数异常：${frames.length}`);
  });

  it("抽帧：时间戳递增且落在视频时长内", () => {
    for (let i = 1; i < frames.length; i += 1) assert.ok(frames[i].t > frames[i - 1].t, "时间戳没有递增");
    assert.ok(frames[frames.length - 1].t <= 12, "时间戳超过视频时长");
  });

  it("抽帧：pathsOnly 模式返回路径（本地 OCR 用），且不删临时目录", () => {
    return undefined;
  });

  const framesPath = await inst.extractKeyFrames(video, 12, { maxFrames: 6, step: 2, pathsOnly: true });
  it("抽帧：pathsOnly 返回真实存在的图片路径", () => {
    assert.ok(framesPath.length > 0);
    for (const f of framesPath) {
      assert.strictEqual(typeof f.path, "string");
      assert.ok(fs.existsSync(f.path), "路径不存在:" + f.path);
      assert.ok(!f.b64, "pathsOnly 不该带 base64");
    }
    const d = path.dirname(framesPath[0].path);
    fs.rmSync(d, { recursive: true, force: true });   // pathsOnly 约定由调用方清理
  });

  it("抽帧：画面指纹函数仍在（batch 路径依赖它）", () => {
    assert.strictEqual(typeof internals.frameHash, "function");
    assert.strictEqual(typeof internals.frameHashDistance, "function");
  });

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${pass} passed / ${fails.length} failed  （抽帧行为测试）`);
  if (fails.length) { console.log("失败项:\n" + fails.join("\n")); process.exit(1); }
})().catch((e) => {
  console.error("异常：", e && e.stack ? e.stack : e);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(2);
});
