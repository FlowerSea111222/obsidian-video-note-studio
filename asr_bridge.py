#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""asr_bridge.py — 给 Obsidian 插件用的本地转录桥。

用法：
  python asr_bridge.py --url <视频链接> [--media-url <直链>] [--model large-v3]
                       [--language zh] [--device auto|cuda|cpu] [--prompt "热词,术语"]
                       [--ytdlp yt-dlp]

输出（stdout 最后一行）：
  {"segments": [[秒, "文本", 0或1], ...], "language": "zh", "duration": 294.3,
   "device": "cuda", "model": "large-v3", "count": 42, "vad": true, "lowconf": 3}
segments 每段第三项：1 = 置信度低（插件只校对这类段）。
日志一律走 stderr，不影响插件解析。
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("HF_HUB_OFFLINE", "0")

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def run_bytes(cmd, timeout=1800):
    log("$ " + " ".join("Cookie: [redacted]" if arg.lower().startswith("cookie:") else arg for arg in cmd))
    return subprocess.run(cmd, capture_output=True, timeout=timeout)


def download_audio(url, ytdlp, tmp, cookie="", cookie_args=None, outfile=None):
    out = str(outfile) if outfile else str(tmp / "audio.%(ext)s")
    cmd = [ytdlp, "-f", "bestaudio[ext=m4a]/bestaudio/best",
           "--no-warnings", "--no-playlist"]
    if cookie:
        cmd += ["--add-header", f"Cookie: {cookie}"]
    if cookie_args:
        cmd += list(cookie_args)
    cmd += ["-o", out, url]
    p = run_bytes(cmd)
    files = [f for f in tmp.glob("audio.*") if f.is_file()]
    if not files:
        raise RuntimeError("音频下载失败: " + (p.stderr or b"").decode("utf-8", "replace")[-500:])
    return files[0]


# 抖音这类平台没有平台字幕、也不给 yt-dlp 抓（要新鲜 Cookie），
# 播放器里能直接拿到 CDN 直链，这里就用 urllib 直下，绕开 yt-dlp。
DIRECT_MEDIA_RE = re.compile(r"\.(mp4|m4a|mp3|webm|aac|m4s)(\?|$)", re.I)


def download_direct(url, tmp, referer="https://www.douyin.com/", cookie=""):
    import urllib.request

    out = tmp / "audio.mp4"
    # 抖音 CDN 的防盗链只认 Referer + 登录态 Cookie：缺 Cookie 时常见 403（和浏览器里能播不一致）
    headers = {
        "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                       "(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"),
        "Referer": referer or "https://www.douyin.com/",
        "Accept": "*/*",
        "Accept-Language": "zh-CN,zh;q=0.9",
        "Accept-Encoding": "identity",
    }
    if cookie:
        headers["Cookie"] = cookie
    req = urllib.request.Request(url, headers=headers)
    log(f"$ GET {url[:120]}…")
    with urllib.request.urlopen(req, timeout=180) as resp, open(out, "wb") as f:
        shutil.copyfileobj(resp, f)
    if out.stat().st_size < 10 * 1024:
        raise RuntimeError("直链下载的文件太小，可能是防盗链或已过期")
    return out


def load_audio(path, sr=16000):
    import numpy as np
    p = run_bytes(["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
                   "-i", str(path), "-f", "s16le", "-ac", "1", "-ar", str(sr), "-"])
    if p.returncode != 0 or not p.stdout:
        raise RuntimeError("ffmpeg 解码失败: " + (p.stderr or b"").decode("utf-8", "replace")[-400:])
    return np.frombuffer(p.stdout, dtype=np.int16).astype("float32") / 32768.0


try:
    from opencc import OpenCC
    T2S = OpenCC("t2s")
except Exception:
    T2S = None


def simplified(text):
    """Whisper 在中文口音/中英混说时可能吐出繁体，统一转简体。"""
    if not text:
        return text
    return T2S.convert(text) if T2S else text


NOISE_RE = re.compile(r"^[\s♪🎵*\[\(（]*(music|音乐|applause|掌声|静音|silence)[\s♪🎵*\]\)）]*$", re.I)


def drop_noise(items):
    """whisper 对纯音乐视频会吐出 "Music" 这类标签，不能当转录用。"""
    out = []
    for start, text, unsure in items:
        t = (text or "").strip()
        if not t or NOISE_RE.match(t):
            continue
        out.append([start, t, unsure])
    return out


def merge(items, min_chars=24, max_gap=8.0, max_chars=140):
    out = []
    for start, text, unsure in items:
        if out:
            ls, lt, lu = out[-1]
            ended = bool(re.search(r"[。？！?!.；;]$", lt)) and len(lt) >= min_chars
            if (not ended and len(lt) < max_chars and len(lt) < min_chars * 4
                    and start - ls <= max_gap and len(lt) + len(text) <= max_chars):
                out[-1] = [ls, (lt + " " + text).strip(), 1 if (lu or unsure) else 0]
                continue
        out.append([start, text, unsure])
    return out


def split_words(words, stamps):
    """按词边界切字幕。跨越静音的词只在起点落在静音区时向后校正。"""
    rows = []
    cursor = 0
    aligned = []
    for start, end, text, unsure in words:
        while cursor < len(stamps) and stamps[cursor]["end"] <= start * 16000:
            cursor += 1
        if cursor < len(stamps):
            onset = stamps[cursor]["start"] / 16000
            if start < onset < end:
                start = onset
        if aligned and start < aligned[-1][0]:
            raise ValueError("逐词时间戳倒序")
        aligned.append((start, end, text, unsure))

    first = 0
    while first < len(aligned):
        begin = aligned[first][0]
        stop = first + 1
        size = len(aligned[first][2])
        while stop < len(aligned):
            start, end, text, _ = aligned[stop]
            if start - aligned[stop - 1][1] >= 0.8 or end - begin > 7 or size + len(text) > 30:
                break
            size += len(text)
            stop += 1

        def score(i):
            _, end, text, _ = aligned[i - 1]
            gap = aligned[i][0] - end
            following = "".join(w[2] for w in aligned[i:i + 4]).strip()
            punctuation = bool(re.search(r"[。！？!?，,]$", text))
            transition = bool(re.match(r"然后|但是|包括|所以|就是|比如|因为|还有|其实|那你|我觉得", following))
            duration = end - begin
            return (4 * punctuation + min(3, gap * 7) + 2 * transition
                    - 0.4 * abs(duration - 5) - 4 * (duration < 3))

        if stop < len(aligned) and aligned[stop][0] - aligned[stop - 1][1] < 0.8:
            stop = max(range(first + 1, stop + 1), key=score)
        chunk = aligned[first:stop]
        text = simplified("".join(w[2] for w in chunk).strip())
        rows.append([round(begin, 2), text, int(any(w[3] for w in chunk))])
        first = stop
    return drop_noise(rows)


def batch_transcribe(model, samples, stamps, lang, prompt, beam):
    from faster_whisper import BatchedInferencePipeline
    segments, info = BatchedInferencePipeline(model).transcribe(
        samples, language=lang, initial_prompt=prompt, beam_size=beam,
        batch_size=4, vad_filter=True, word_timestamps=True,
        without_timestamps=True, condition_on_previous_text=False,
    )
    words = []
    for seg in segments:
        if seg.text.strip() and not seg.words:
            raise ValueError("缺少逐词时间戳")
        unsure = seg.avg_logprob < -0.85 and seg.no_speech_prob < 0.45
        words.extend((w.start, w.end, w.word, unsure) for w in seg.words)
    rows = split_words(words, stamps)
    if not rows:
        raise ValueError("没有可用的逐词字幕")
    return rows, info, sum(row[2] for row in rows), True


def setup_cuda_dlls():
    """Windows 上 pip 装的 nvidia-*-cu12 的 DLL 不在 PATH 里，ctranslate2 找不到 cublas64_12.dll。
    这里把 site-packages/nvidia/{cublas,cudnn,cuda_nvrtc}/bin 加进 DLL 搜索路径。"""
    if not sys.platform.startswith("win"):
        return []
    added = []
    try:
        import site
        bases = []
        try:
            bases.extend(site.getsitepackages())
        except Exception:
            pass
        try:
            bases.append(site.getusersitepackages())
        except Exception:
            pass
        for base in bases:
            for sub in ("cublas", "cudnn", "cuda_nvrtc", "cuda_runtime"):
                p = os.path.join(base, "nvidia", sub, "bin")
                if not os.path.isdir(p):
                    continue
                try:
                    os.add_dll_directory(p)
                except Exception:
                    pass
                os.environ["PATH"] = p + os.pathsep + os.environ.get("PATH", "")
                added.append(p)
    except Exception as exc:
        log(f"[asr] 添加 CUDA DLL 路径失败：{exc}")
    if added:
        log("[asr] CUDA DLL 路径：" + "; ".join(added))
    return added


def has_audio_stream(path):
    """直链下回来的可能是抖音的占位视频（只有画面、没有音轨），先探一下再解码。"""
    try:
        p = run_bytes(["ffmpeg", "-nostdin", "-hide_banner", "-i", str(path)], timeout=120)
    except Exception:
        return True  # 探测失败就别拦，交给后面解码报真实错误
    err = (p.stderr or b"").decode("utf-8", "replace")
    if "Stream #" not in err:
        return True
    return "Audio:" in err


def cuda_libs_ready():
    """Windows 上 cublas/cudnn 的 DLL 缺失时，模型能加载但 transcribe 会崩，提前判掉。"""
    if not sys.platform.startswith("win"):
        return True
    try:
        import ctypes
        ctypes.WinDLL("cublas64_12.dll")
        return True
    except Exception:
        pass
    try:
        import site
        bases = list(site.getsitepackages()) + [site.getusersitepackages()]
    except Exception:
        bases = []
    for base in bases:
        for sub in ("cublas", "cudnn"):
            d = os.path.join(base, "nvidia", sub, "bin")
            if not os.path.isdir(d):
                continue
            try:
                os.add_dll_directory(d)
            except Exception:
                pass
            os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
            try:
                import ctypes
                ctypes.WinDLL("cublas64_12.dll")
                return True
            except Exception:
                continue
    return False


def load_model(name, want):
    """加载所选设备上的模型，GPU 不可用时回退 CPU。"""
    from faster_whisper import WhisperModel
    want = (want or "auto").lower()
    if want == "mps":
        try:
            model = WhisperModel(name, device="mps", compute_type="float16")
            log(f"[asr] 模型 {name} 已加载到 Apple Metal（float16）")
            return model, "mps", "float16"
        except Exception as exc:
            log(f"[asr] Apple Metal 加载失败，退回 CPU：{exc}")
    if want in ("cuda", "auto"):
        try:
            import ctranslate2
            n = 0
            try:
                n = ctranslate2.get_cuda_device_count()
            except Exception:
                n = 0
            if n <= 0 and want == "cuda":
                log("[asr] 没检测到 CUDA 设备，改走 CPU")
            elif n > 0 and not cuda_libs_ready():
                log("[asr] 检测到 GPU，但缺少 cublas64_12.dll（需 pip install nvidia-cublas-cu12 nvidia-cudnn-cu12），改走 CPU")
            elif n > 0:
                setup_cuda_dlls()
                for compute in ("int8_float16", "float16", "int8"):
                    try:
                        m = WhisperModel(name, device="cuda", compute_type=compute)
                        log(f"[asr] 模型 {name} 已加载到 GPU（{compute}）")
                        return m, "cuda", compute
                    except Exception as exc:
                        log(f"[asr] GPU 加载失败（{compute}）：{exc}")
        except Exception as exc:
            log(f"[asr] 探测 CUDA 失败：{exc}")
        if want == "cuda":
            log("[asr] GPU 不可用，退回 CPU")
    m = WhisperModel(name, device="cpu", compute_type="int8")
    log(f"[asr] 模型 {name} 已加载到 CPU（int8）")
    return m, "cpu", "int8"


def load_ocr():
    """加载本地 OCR 引擎，返回 (engine, 版本代次)。

    两代包的模块名与返回值都不一样，这里统一收口：
      - rapidocr（2.x 起，模块名就是 rapidocr）：返回 RapidOCROutput(boxes/txts/scores)
      - rapidocr-onnxruntime（1.x）：返回 ([[box, text, score], ...], elapse)
    新版优先：装了新版就用新版，只装了旧版就照旧走。
    """
    try:
        from rapidocr import RapidOCR  # 2.x / 3.x
        return RapidOCR(), 2
    except Exception:
        pass
    try:
        from rapidocr_onnxruntime import RapidOCR  # 1.x
        return RapidOCR(), 1
    except Exception as exc:
        raise RuntimeError(
            "没装本地 OCR。到插件设置 → 转录与环境 → 本地 OCR 点「安装」，"
            "或 pip install rapidocr（新版）/ pip install rapidocr-onnxruntime（旧版）。") from exc


def ocr_frame_text(engine, generation, path):
    """读一张图，返回识别出的文本（两代返回值都归一成一句话）。"""
    raw = engine(str(path))
    if generation == 1:
        res, _ = raw
        return " ".join((x[1] or "").strip() for x in (res or []) if x and len(x) > 1).strip()
    txts = getattr(raw, "txts", None)
    if txts is not None:
        return " ".join((t or "").strip() for t in txts).strip()
    # 少数版本仍按 (res, elapse) 返回
    if isinstance(raw, (list, tuple)) and len(raw) == 2 and isinstance(raw[0], (list, tuple)):
        res = raw[0] or []
        return " ".join((x[1] or "").strip() for x in res if x and len(x) > 1).strip()
    return ""


def ocr_dir(paths, lang="ch", engine=None, generation=None):
    """本地 OCR：把插件裁好的字幕条逐张读成文字（0 token，不联网）。

    paths: 形如 .../f-<秒*10>.png 的图片列表，文件名里的数字就是该帧时间。
    engine: 常驻模式里复用同一个 RapidOCR 实例（省掉每次约 15 秒的初始化）
    generation: 引擎来自哪一代包（1=rapidocr-onnxruntime，2=rapidocr）
    """
    from pathlib import Path
    if engine is None:
        engine, generation = load_ocr()
    out = []
    files = [Path(p) for p in paths if p]
    if not files:
        # 没给具体文件就当整个目录
        return out
    for idx, f in enumerate(files):
        if not f.is_file():
            continue
        # 插件抽的字幕帧叫 f-<秒*10>.png；普通图片（img.png）没有时间，用序号占位
        try:
            t = int(f.stem.split("-")[1]) / 10.0
        except Exception:
            t = float(idx)
        try:
            text = ocr_frame_text(engine, generation or 1, f)
        except Exception as exc:
            log(f"[ocr] {f.name} 识别失败：{exc}")
            continue
        if text:
            out.append([round(t, 2), text])
    return out


# 常驻模式下的模型缓存：同一个模型只加载一次
_MODEL_CACHE = {}

_MEMORY_ERROR_RE = re.compile(
    r"bad allocation|bad_alloc|MemoryError|out of memory|alloc failed|cannot allocate"
    r"|CUDA_ERROR_OUT_OF_MEMORY|CUBLAS_STATUS_ALLOC_FAILED|std::bad_alloc",
    re.I,
)


def model_chain(name):
    """主模型加载/运行内存不足时的降级链：large-v3 → medium → small → base。
    本地模型路径或自定义模型名不做猜测，只试它自己。"""
    base = str(name or "").strip()
    if not base or os.path.exists(base) or "/" in base or "\\" in base:
        return [base]
    order = ["large-v3", "large-v2", "large-v1", "large", "medium", "small", "base", "tiny"]
    if base not in order:
        return [base]
    chain = order[order.index(base):]
    # "large" 是别名，避免和 large-v3 重复尝试
    if base != "large" and "large" in chain:
        chain = [x for x in chain if x != "large"]
    if len(chain) <= 1:
        return chain
    # 降级时优先用已经下载在本地的模型，避免为了降级又去联网下一个 1.5 GB 的 medium
    rest = chain[1:]
    rest.sort(key=lambda x: (0 if _model_cached(x) else 1, order.index(x)))
    return [chain[0]] + rest


def _model_cached(name):
    """这个模型权重是否已经在本地（HF 缓存或插件的 ~/.vns/models）。"""
    try:
        roots = []
        for env in ("HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE"):
            v = os.environ.get(env)
            if v:
                roots.append(v)
        hf_home = os.environ.get("HF_HOME")
        if hf_home:
            roots.append(os.path.join(hf_home, "hub"))
        roots.append(os.path.join(os.path.expanduser("~"), ".cache", "huggingface", "hub"))
        repo = f"models--Systran--faster-whisper-{name}"
        for r in roots:
            if os.path.isdir(os.path.join(r, repo)):
                return True
        local = os.path.join(os.path.expanduser("~"), ".vns", "models", f"faster-whisper-{name}", "model.bin")
        return os.path.isfile(local)
    except Exception:
        return False


def get_model(name, want, cache=None):
    cache = _MODEL_CACHE if cache is None else cache
    key = (name, (want or "auto").lower())
    if key in cache:
        log(f"[asr] 复用已加载的模型 {name}")
        return cache[key]
    last = None
    for cand in model_chain(name):
        try:
            m = load_model(cand, want)
            if cand != name:
                log(f"[asr] 模型 {name} 内存不足，已降级为 {cand}")
            cache[key] = m
            return m
        except Exception as exc:
            if not _MEMORY_ERROR_RE.search(str(exc)):
                raise
            last = exc
            log(f"[asr] 模型 {cand} 加载失败（内存不足）：{str(exc)[:160]}")
    raise RuntimeError(
        f"本地转录内存不足：无法加载模型 {name}（已尝试降级）。"
        "请改用 small 模型、关闭其他占用内存的程序，或安装 GPU 依赖后重试。"
    ) from last


def transcribe_job(o, cache=None):
    """跑一次完整转录，返回 payload dict（不打印）。

    o: url / media_url / referer / cookie / model / language / device / prompt / beam / ytdlp
    """
    url = o.get("url") or ""
    media_url = o.get("media_url") or ""
    referer = o.get("referer") or ""
    cookie = o.get("cookie") or ""
    model_name = o.get("model") or "small"
    device_want = o.get("device") or "auto"
    beam = int(o.get("beam") or 5)
    want_prompt = (o.get("prompt") or "").strip() or None
    ytdlp = o.get("ytdlp") or "yt-dlp"
    # YouTube：Google 不允许应用内登录时，用 --cookies <file> 或 --cookies-from-browser <browser>
    cookie_args = []
    if o.get("cookies"):
        cookie_args = ["--cookies", str(o.get("cookies"))]
    elif o.get("cookies_from_browser"):
        cookie_args = ["--cookies-from-browser", str(o.get("cookies_from_browser"))]

    setup_cuda_dlls()
    tmp = tempfile.mkdtemp(prefix="vns-asr-")
    try:
        from pathlib import Path
        tmp_path = Path(tmp)
        if o.get("local_path"):
            audio = Path(o["local_path"])
            if not audio.is_absolute() or not audio.is_file():
                raise ValueError("本地媒体文件不可读")
        elif media_url and (DIRECT_MEDIA_RE.search(media_url) or "douyinvod" in media_url
                          or "bytecdn" in media_url):
            try:
                audio = download_direct(media_url, tmp_path, referer, cookie)
            except Exception as exc:
                log(f"[asr] 直链下载失败，回退 yt-dlp：{exc}")
                audio = download_audio(url, ytdlp, tmp_path, cookie, cookie_args)
        else:
            audio = download_audio(url, ytdlp, tmp_path, cookie, cookie_args)
        log(f"[asr] 音频就绪 {audio.stat().st_size // 1024} KB")
        if not has_audio_stream(audio):
            raise RuntimeError(
                "下载回来的文件只有画面没有音轨：这条抖音直链是站点的占位视频（如 uuu_265.mp4），"
                "或者直链已过期。请重试（插件会重新解析直链），或先在抖音里播一下这条视频。")
        samples = load_audio(audio)
        log(f"[asr] 采样点 {len(samples)}")

        # 先做一次 VAD（很便宜，不加载识别模型）：纯音乐视频直接判「没人声」返回，
        # 省掉加载 large-v3（约 10s）+ 整段识别的时间
        stamps = []
        speech_sec = 0.0
        try:
            from faster_whisper.vad import get_speech_timestamps, VadOptions
            stamps = get_speech_timestamps(samples, VadOptions())
            speech_sec = sum(float(s["end"] - s["start"]) for s in stamps) / 16000.0
            log(f"[asr] VAD 人声时长 {speech_sec:.1f}s / 总时长 {len(samples)/16000:.1f}s")
        except Exception as exc:
            log(f"[asr] VAD 预检失败（继续正常识别）：{exc}")
            speech_sec = -1.0

        total_sec = len(samples) / 16000.0 if len(samples) else 0.0
        if speech_sec >= 0 and total_sec > 5 and speech_sec < max(1.0, total_sec * 0.03):
            return {
                "segments": [], "language": "", "duration": round(total_sec, 2),
                "count": 0, "vad": True, "device": "", "model": model_name,
                "lowconf": 0, "no_speech": True, "speech_seconds": round(speech_sec, 2),
            }

        model, device, compute = get_model(model_name, device_want, cache)
        lang = o.get("language") or None
        prompt = want_prompt
        if prompt:
            log(f"[asr] 使用热词 initial_prompt（{len(prompt)} 字）")

        def collect(use_vad):
            segs, info = model.transcribe(
                samples, language=lang, vad_filter=use_vad, beam_size=beam,
                condition_on_previous_text=False,
                initial_prompt=prompt,
                temperature=[0.0, 0.2, 0.4, 0.6, 0.8, 1.0],
                compression_ratio_threshold=2.4,
                log_prob_threshold=-1.0,
                no_speech_threshold=0.6,
            )
            got = []
            low = 0
            for seg in segs:
                text = simplified(seg.text.strip())
                if not text:
                    continue
                try:
                    lp = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
                    ns = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
                    unsure = lp < -0.85 and ns < 0.45
                except Exception:
                    unsure = False
                if unsure:
                    low += 1
                # 第三项 1 = 拿不准（插件只把这类段送模型校对，省 token）
                got.append([round(float(seg.start), 2), text, 1 if unsure else 0])
            return got, info, low

        def decode():
            items, info, low = collect(True)
            if items:
                return items, info, low, True
            log("[asr] VAD 过滤后没有语音，关掉 VAD 再试一次")
            items, info, low = collect(False)
            return items, info, low, False

        fast = False
        if o.get("fast") and device == "mps":
            try:
                items, info, low, used_vad = batch_transcribe(model, samples, stamps, lang, prompt, beam)
                fast = True
                log(f"[asr] Metal 高速转录完成，得到 {len(items)} 段字幕")
            except Exception as exc:
                log(f"[asr] 批量转录失败，改用普通 Metal：{str(exc)[:200]}")
        try:
            if not fast:
                items, info, low, used_vad = decode()
        except Exception as exc:
            msg = str(exc)
            cuda_error = device == "cuda" and re.search(r"cublas|cudnn|cannot be loaded|CUDA", msg, re.I)
            mem_error = bool(_MEMORY_ERROR_RE.search(msg))
            if device != "mps" and not cuda_error and not mem_error:
                raise
            models = _MODEL_CACHE if cache is None else cache
            models.pop((model_name, device_want.lower()), None)
            if mem_error and device == "cpu":
                # CPU 也内存不足：换更小的模型再试，而不是直接把 bad allocation 丢给用户
                chain = model_chain(model_name)[1:]
                if not chain:
                    raise RuntimeError(
                        f"本地转录内存不足：模型 {model_name} 无法运行。"
                        "请改用 small 模型、关闭其他占用内存的程序后重试。"
                    ) from exc
                log(f"[asr] CPU 内存不足，改用更小模型 {chain[0]} 重试：{msg[:160]}")
                model, device, compute = get_model(chain[0], "cpu", cache)
            else:
                device_label = "Apple Metal" if device == "mps" else ("GPU" if device == "cuda" else "CPU")
                log(f"[asr] {device_label} 转录失败，改 CPU 重试：{msg[:200]}")
                model, device, compute = get_model(model_name, "cpu", cache)
            models[(model_name, device_want.lower())] = (model, device, compute)
            items, info, low, used_vad = decode()
        if not fast:
            items = merge(drop_noise(items))
        return {
            "segments": items,
            "language": getattr(info, "language", ""),
            "duration": round(float(getattr(info, "duration", 0) or 0), 2),
            "count": len(items),
            "vad": used_vad,
            "device": device,
            "compute": compute,
            "fast": fast,
            "model": model_name,
            "lowconf": low,
            "prompt": bool(prompt),
        }
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


DIRECT_VIDEO_RE = re.compile(r"\.(mp4|m4v|mov|flv|mkv|webm)(\?|$)", re.I)
AUDIO_EXTS = (".m4a", ".mp3", ".aac", ".flac", ".ogg", ".opus", ".wav", ".amr", ".aiff", ".aif")


def fetch_media(o):
    """只下载录音（给云端语音识别上传用）：返回 {local_path, ext, bytes}。

    走和本地转录完全一样的下载策略（直链 urllib / yt-dlp），但绝不加载 Whisper 模型、不做转写。
    o: url / media_url / referer / cookie / ytdlp / out_dir（可选，不传则新开一个 vns-dl- 临时目录）
    """
    from pathlib import Path

    url = o.get("url") or ""
    media_url = o.get("media_url") or ""
    referer = o.get("referer") or ""
    cookie = o.get("cookie") or ""
    ytdlp = o.get("ytdlp") or "yt-dlp"
    cookie_args = []
    if o.get("cookies"):
        cookie_args = ["--cookies", str(o.get("cookies"))]
    elif o.get("cookies_from_browser"):
        cookie_args = ["--cookies-from-browser", str(o.get("cookies_from_browser"))]
    out_dir = o.get("out_dir") or ""
    tmp_path = Path(out_dir) if out_dir else Path(tempfile.mkdtemp(prefix="vns-dl-"))
    tmp_path.mkdir(parents=True, exist_ok=True)
    audio = None
    if o.get("local_path"):
        audio = Path(o["local_path"])
        if not audio.is_absolute() or not audio.is_file():
            raise ValueError("本地媒体文件不可读")
    elif media_url and (DIRECT_MEDIA_RE.search(media_url) or "douyinvod" in media_url
                      or "bytecdn" in media_url):
        try:
            audio = download_direct(media_url, tmp_path, referer, cookie)
        except Exception as exc:
            log(f"[dl] 直链下载失败，回退 yt-dlp：{exc}")
            audio = download_audio(url, ytdlp, tmp_path, cookie, cookie_args)
    else:
        audio = download_audio(url, ytdlp, tmp_path, cookie, cookie_args)
    if not audio or not Path(audio).is_file():
        raise RuntimeError("音频下载失败：没有拿到文件")
    ext = Path(audio).suffix.lower()
    # 抖音占位片：只有画面没有音轨 → 换个能抽音的容器，交给 ffmpeg 转码提取
    if ext not in AUDIO_EXTS and not has_audio_stream(audio):
        raise RuntimeError("下载回来的文件只有画面没有音轨：这条抖音直链是站点的占位视频（如 uuu_265.mp4），请换一条直链（重新解析播放地址）再试")
    return {"local_path": str(Path(audio).resolve()), "ext": ext, "bytes": Path(audio).stat().st_size}


def serve():
    """常驻模式：一次加载模型，之后用 JSON 行收发（插件生成笔记时复用，省掉每次加载的 10-35 秒）。

    stdin 每行一个请求 {"id":..,"cmd":"transcribe"|"ocr"|"ping"|"quit", ...}
    stdout 每行一个响应，带同样的 id。
    """
    model_cache = {}
    ocr_engine = [None]
    ocr_gen = [0]

    def get_ocr():
        """返回 (engine, generation)；只加载一次，两代包都认。"""
        if ocr_engine[0] is None:
            ocr_engine[0], ocr_gen[0] = load_ocr()
        return ocr_engine[0], ocr_gen[0]

    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            cmd = req.get("cmd") or ""
            if cmd == "quit":
                out = {"ok": True}
            elif cmd == "ping":
                out = {"ok": True, "models": list(model_cache.keys()), "ocr": ocr_engine[0] is not None}
            elif cmd == "ocr":
                ocr, gen = get_ocr()
                items = ocr_dir(req.get("images") or [], engine=ocr, generation=gen)
                out = {"segments": items, "engine": "rapidocr" if gen == 1 else "rapidocr2", "count": len(items)}
            elif cmd == "download":
                out = fetch_media(req)
            elif cmd == "transcribe":
                out = transcribe_job(req, model_cache)
            else:
                out = {"error": f"unknown cmd: {cmd}"}
        except Exception as exc:
            out = {"error": str(exc)}
            log(f"[serve][error] {exc}")
        out["id"] = req_id
        print(json.dumps(out, ensure_ascii=False), flush=True)
        if req_id is not None and isinstance(locals().get("req", None), dict) and req.get("cmd") == "quit":
            return 0
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="", help="视频地址（--ocr / --serve 模式下可省略）")
    ap.add_argument("--ocr", action="store_true", help="本地 OCR 模式：读 --images 里的字幕条图片")
    ap.add_argument("--serve", action="store_true", help="常驻模式：stdin/stdout 收发 JSON 行，模型只加载一次")
    ap.add_argument("--images", nargs="*", default=[], help="OCR 模式要读的图片路径")
    ap.add_argument("--model", default="small")
    ap.add_argument("--language", default="")
    ap.add_argument("--ytdlp", default="yt-dlp")
    ap.add_argument("--cookie", default="")
    ap.add_argument("--cookies", default="", help="cookies.txt 文件路径（YouTube）")
    ap.add_argument("--cookies-from-browser", default="", help="从系统浏览器读取 Cookie（firefox / edge / chrome…）")
    ap.add_argument("--media-url", default="", help="播放器抓到的 CDN 直链（优先于 yt-dlp）")
    ap.add_argument("--referer", default="")
    ap.add_argument("--timeout", type=int, default=1800)
    ap.add_argument("--device", default="auto", help="auto / cuda / mps / cpu")
    ap.add_argument("--prompt", default="", help="热词/术语表（initial_prompt，降低专有名词错字）")
    ap.add_argument("--fast", action="store_true")
    ap.add_argument("--local-path", default="")
    ap.add_argument("--download", action="store_true", help="只下载录音给云端识别上传（不加载模型、不转写）")
    ap.add_argument("--out-dir", default="", help="--download 时录音落盘目录（不传则用临时目录）")
    ap.add_argument("--beam", type=int, default=5)
    args = ap.parse_args()

    if args.serve:
        return serve()

    if args.download:
        try:
            res = fetch_media({
                "url": args.url, "media_url": args.media_url, "referer": args.referer,
                "cookie": args.cookie, "ytdlp": args.ytdlp, "out_dir": args.out_dir,
            })
            print(json.dumps(res, ensure_ascii=False))
            return 0
        except Exception as exc:
            print(json.dumps({"error": str(exc)}, ensure_ascii=False))
            log(f"[download][error] {exc}")
            return 1

    # OCR 模式：不需要下载、不需要模型，直接读插件裁好的图
    if args.ocr:
        try:
            engine, generation = load_ocr()
            items = ocr_dir(args.images, engine=engine, generation=generation)
            print(json.dumps({
                "segments": items,
                "engine": "rapidocr" if generation == 1 else "rapidocr2",
                "count": len(items),
            }, ensure_ascii=False))
            return 0
        except Exception as exc:
            print(json.dumps({"error": str(exc)}, ensure_ascii=False))
            log(f"[ocr][error] {exc}")
            return 1

    if not args.url:
        print(json.dumps({"error": "缺少 --url"}, ensure_ascii=False))
        return 1

    try:
        payload = transcribe_job({
            "url": args.url, "local_path": args.local_path, "media_url": args.media_url, "referer": args.referer,
            "cookie": args.cookie, "cookies": args.cookies, "cookies_from_browser": args.cookies_from_browser,
            "model": args.model, "language": args.language,
            "device": args.device, "fast": args.fast, "prompt": args.prompt, "beam": args.beam, "ytdlp": args.ytdlp,
        })
        print(json.dumps(payload, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        log(f"[error] {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
