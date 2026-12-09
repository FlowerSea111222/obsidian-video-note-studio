#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""asr_bridge.py — 给 Obsidian 插件用的本地转录桥。

用法：
  python3 asr_bridge.py --url <视频链接> [--media-url <直链>] [--model large-v3]
                       [--language zh] [--device auto|cuda|cpu] [--prompt "热词,术语"]
                       [--ytdlp yt-dlp]

输出（stdout 最后一行）：
  {"segments": [[秒, "文本"], ...], "language": "zh", "duration": 294.3,
   "device": "cuda", "model": "large-v3", "count": 42, "vad": true, "lowconf": 3}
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


def redact_cookie(message, cookie):
    if cookie:
        message = message.replace(cookie, "[已隐藏]")
        for pair in cookie.split(";"):
            value = pair.partition("=")[2].strip()
            if len(value) >= 6:
                message = message.replace(value, "[已隐藏]")
    return re.sub(r"\bCookie\s*:[^\r\n]*", "Cookie: [已隐藏]", message, flags=re.I)


def run_bytes(cmd, timeout=1800):
    return subprocess.run(cmd, capture_output=True, timeout=timeout)


def download_audio(url, ytdlp, tmp, cookie=""):
    out = str(tmp / "audio.%(ext)s")
    cmd = [*ytdlp, "-f", "bestaudio[ext=m4a]/bestaudio/best",
           "--no-warnings", "--no-playlist"]
    if cookie:
        cmd += ["--add-header", f"Cookie: {cookie}"]
    cmd += ["-o", out, url]
    log("[asr] 正在下载音频")
    try:
        p = run_bytes(cmd)
    except FileNotFoundError:
        raise RuntimeError("找不到 yt-dlp，请在插件的「转录与环境」中安装") from None
    files = [f for f in tmp.glob("audio.*") if f.is_file()]
    if not files:
        error = redact_cookie((p.stderr or b"").decode("utf-8", "replace"), cookie)
        raise RuntimeError("音频下载失败: " + error[-500:])
    return files[0]


# 抖音这类平台没有平台字幕、也不给 yt-dlp 抓（要新鲜 Cookie），
# 播放器里能直接拿到 CDN 直链，这里就用 urllib 直下，绕开 yt-dlp。
DIRECT_MEDIA_RE = re.compile(r"\.(mp4|m4a|mp3|webm|aac|m4s)(\?|$)", re.I)


def download_direct(url, tmp, referer="https://www.douyin.com/"):
    import urllib.request

    out = tmp / "audio.mp4"
    req = urllib.request.Request(url, headers={
        "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                       "(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"),
        "Referer": referer or "https://www.douyin.com/",
        "Accept": "*/*",
    })
    log("[asr] 正在下载直链音频")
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
    for start, text in items:
        t = (text or "").strip()
        if not t or NOISE_RE.match(t):
            continue
        out.append([start, t])
    return out


def merge(items, min_chars=24, max_gap=8.0, max_chars=140):
    out = []
    for start, text in items:
        if out:
            ls, lt = out[-1]
            ended = bool(re.search(r"[。？！?!.；;]$", lt)) and len(lt) >= min_chars
            if (not ended and len(lt) < max_chars and len(lt) < min_chars * 4
                    and start - ls <= max_gap and len(lt) + len(text) <= max_chars):
                out[-1] = [ls, (lt + " " + text).strip()]
                continue
        out.append([start, text])
    return out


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
    """want: auto / cuda / cpu。cuda 失败时（auto）自动退回 CPU。"""
    from faster_whisper import WhisperModel
    want = (want or "auto").lower()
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--model", default="small")
    ap.add_argument("--language", default="")
    ap.add_argument("--ytdlp", default="")
    ap.add_argument("--ytdlp-module", action="store_true", help="用 --ytdlp 指定的 Python 执行 -m yt_dlp")
    ap.add_argument("--cookie", default="")
    ap.add_argument("--media-url", default="", help="播放器抓到的 CDN 直链（优先于 yt-dlp）")
    ap.add_argument("--referer", default="")
    ap.add_argument("--timeout", type=int, default=1800)
    ap.add_argument("--device", default="auto", help="auto / cuda / cpu")
    ap.add_argument("--prompt", default="", help="热词/术语表（initial_prompt，降低专有名词错字）")
    ap.add_argument("--beam", type=int, default=5)
    args = ap.parse_args()

    if args.ytdlp:
        ytdlp = [args.ytdlp, "-m", "yt_dlp"] if args.ytdlp_module else [args.ytdlp]
    else:
        from importlib.util import find_spec
        ytdlp = [sys.executable, "-m", "yt_dlp"] if find_spec("yt_dlp") else ["yt-dlp"]

    setup_cuda_dlls()
    tmp = tempfile.mkdtemp(prefix="vns-asr-")
    try:
        tmp_path = __import__("pathlib").Path(tmp)
        if args.media_url and (DIRECT_MEDIA_RE.search(args.media_url) or "douyinvod" in args.media_url
                               or "bytecdn" in args.media_url):
            try:
                audio = download_direct(args.media_url, tmp_path, args.referer)
            except Exception as exc:
                log(f"[asr] 直链下载失败，回退 yt-dlp：{exc}")
                audio = download_audio(args.url, ytdlp, tmp_path, args.cookie)
        else:
            audio = download_audio(args.url, ytdlp, tmp_path, args.cookie)
        log(f"[asr] 音频就绪 {audio.stat().st_size // 1024} KB")
        if not has_audio_stream(audio):
            raise RuntimeError(
                "下载回来的文件只有画面没有音轨：这条抖音直链是站点的占位视频（如 uuu_265.mp4），"
                "或者直链已过期。请重试（插件会重新解析直链），或先在抖音里播一下这条视频。")
        samples = load_audio(audio)
        log(f"[asr] 采样点 {len(samples)}")

        model, device, compute = load_model(args.model, args.device)
        lang = args.language or None
        prompt = (args.prompt or "").strip() or None
        if prompt:
            log(f"[asr] 使用热词 initial_prompt（{len(prompt)} 字）")

        def collect(use_vad, use_model=None):
            segs, info = (use_model or model).transcribe(
                samples, language=lang, vad_filter=use_vad, beam_size=args.beam,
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
                got.append([round(float(seg.start), 2), text])
                try:
                    lp = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
                    ns = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
                    if lp < -0.85 and ns < 0.45:
                        low += 1
                except Exception:
                    pass
            return got, info, low

        try:
            items, info, low = collect(True)
        except Exception as exc:
            msg = str(exc)
            if device == "cuda" and re.search(r"cublas|cudnn|cannot be loaded|CUDA", msg, re.I):
                from faster_whisper import WhisperModel
                log("[asr] GPU 转录失败，改 CPU 重试：" + msg[:200])
                model = WhisperModel(args.model, device="cpu", compute_type="int8")
                device, compute = "cpu", "int8"
                items, info, low = collect(True)
            else:
                raise
        used_vad = True
        if not items:
            log("[asr] VAD 过滤后没有语音，关掉 VAD 再试一次")
            items, info, low = collect(False)
            used_vad = False
        items = merge(drop_noise(items))
        payload = {
            "segments": items,
            "language": getattr(info, "language", ""),
            "duration": round(float(getattr(info, "duration", 0) or 0), 2),
            "count": len(items),
            "vad": used_vad,
            "device": device,
            "compute": compute,
            "model": args.model,
            "lowconf": low,
            "prompt": bool(prompt),
        }
        print(json.dumps(payload, ensure_ascii=False))
        return 0
    except Exception as exc:
        error = redact_cookie(str(exc), args.cookie)
        print(json.dumps({"error": error}, ensure_ascii=False))
        log(f"[error] {error}")
        return 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
