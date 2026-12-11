// 抽帧策略选择：批量（顺序解码整段）还是逐帧 seek（只取需要的帧）。
//
// 两者成本模型完全不同，实测（133s / 720p / 60 帧）：
//   批量  6.5s   —— 耗时跟「视频时长」走（顺序解码，约 20x 实时）
//   逐帧 19.1s   —— 耗时跟「帧数」走（每次 seek 约 0.33s）
// 所以短视频批量赢，长视频逐帧赢。这里用这两个常数做估算，选便宜的那个。

const DECODE_SPEED = 20;   // 秒视频 / 秒解码（720p 实测）
const SEEK_MS = 330;       // 单次 seek+解码第一帧（实测）

/**
 * @param {number} dur 视频时长（秒），未知传 0
 * @param {number} maxFrames 帧数上限
 * @param {number} step 抽帧步长（秒）
 * @returns {{useBatch: boolean, estBatchMs: number, estSeekMs: number}}
 */
function estimateFrameStrategy(dur, maxFrames, step) {
  const d = Number(dur) || 0;
  const frames = d > 0 ? Math.min(Math.max(1, maxFrames || 60), Math.ceil(d / Math.max(0.5, step || 2))) : (maxFrames || 60);
  const estBatchMs = d > 0 ? Math.round((d / DECODE_SPEED) * 1000) : Number.POSITIVE_INFINITY;
  const estSeekMs = Math.round(frames * SEEK_MS);
  return { useBatch: estBatchMs <= estSeekMs, estBatchMs, estSeekMs };
}

module.exports = { estimateFrameStrategy, DECODE_SPEED, SEEK_MS };
