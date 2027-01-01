# -*- coding: utf-8 -*-
"""whisper.cpp 本地引擎的纯函数工具（零第三方依赖，便于测试）。

用法：
  python whisper_cpp_engine.py --probe --exe <whisper-cli.exe> --model <ggml-xxx.bin>
  python whisper_cpp_engine.py --detect-language --exe <whisper-cli> --wav <16k 单声道 PCM WAV> --model <bin>
  python whisper_cpp_engine.py --transcribe --exe <whisper-cli> --wav <wav> --model <bin> [--language ""] [--threads N]

--transcribe / --detect-language 把结果 JSON 打印到 stdout 最后一行，日志一律写 stderr；
--wav 必须是 whisper.cpp 的 whisper-cli 原生支持的 16 kHz 单声道 16-bit PCM WAV。
"""
import argparse
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile


def log(msg):
    print(msg, file=sys.stderr, flush=True)


MODEL_MIN_BYTES = 1024 * 1024  # 正常 GGML 模型至少几十 MB，挡住空文件或误选的小文本


def inspect_ggml_model(path):
    """校验 GGML 模型文件：存在、是普通文件、大小合理、文件头是 ggml 魔数。返回 (ok, 错误文案)。"""
    p = str(path or "").strip().strip('"')
    if not p:
        return False, "还没有填写 GGML 模型文件路径（例如 ggml-small.bin）"
    if not os.path.exists(p):
        return False, f"GGML 模型文件不存在：{p}"
    if not os.path.isfile(p):
        return False, f"GGML 模型路径不是文件：{p}"
    try:
        size = os.path.getsize(p)
    except OSError as exc:
        return False, f"读不到 GGML 模型文件：{exc}"
    if size < MODEL_MIN_BYTES:
        return False, f"这个文件太小（{size} 字节），不像是 GGML 模型：{p}"
    try:
        with open(p, "rb") as fh:
            head = fh.read(8)
    except OSError as exc:
        return False, f"读不到 GGML 模型文件：{exc}"
    # 官方 ggml-small.bin / ggml-large-v3.bin 的文件头是小端 uint32 魔数 0x67676d6c（磁盘字节 lmgg）。
    # 部分转换工具会写 ASCII "ggml"（或在前面加 "ggml" + 版本号）；两种都接受，避免把正常模型判坏。
    if head[:4] != b"lmgg" and head[:4] != b"ggml":
        return False, f"模型文件头不是 GGML 魔数（0x67676d6c / 0x67676d66），可能已损坏或不是 whisper.cpp 的 GGML 模型：{p}"
    return True, ""


def find_executable(path):
    """用户指定的可执行文件：原样路径存在就用；不存在时再按 PATH 查找。"""
    p = str(path or "").strip().strip('"')
    if not p:
        return ""
    p = os.path.expanduser(p)
    if os.path.isfile(p):
        return p
    return shutil.which(p) or ""


def probe_executable(exe_path):
    """确认程序能跑起来。返回 (ok, info 或错误文案)。"""
    exe = find_executable(exe_path)
    if not exe:
        return False, f"找不到 whisper.cpp 程序：{exe_path or '（未填写）'}"
    if os.path.splitext(exe)[1].lower() in (".py", ".txt", ".md"):
        return False, f"这不是可执行程序：{exe}（请选择 whisper-cli 可执行文件）"
    try:
        proc = subprocess.run([exe, "--help"], capture_output=True, timeout=20)
    except OSError as exc:
        return False, f"无法运行这个程序：{exe}（{exc}）"
    except subprocess.TimeoutExpired:
        return False, f"这个程序对 --help 没有响应：{exe}"
    text = (proc.stdout or b"").decode("utf-8", "replace") + "\n" + (proc.stderr or b"").decode("utf-8", "replace")
    if "--model" in text or "whisper" in text.lower():
        return True, {"path": exe}
    return False, f"这个程序不像是 whisper.cpp 的命令行版（不认识 --model 参数）：{exe}"


def whisper_language_arg(language):
    """whisper.cpp 的语言参数：空字符串 = 自动检测（-l auto）；统一转小写。"""
    lang = str(language or "").strip().lower()
    if lang in ("", "auto", "automatic", "自动检测", "自动"):
        return "auto"
    return lang


def metal_enabled(platform, machine, requested):
    """是否启用 Metal：只有 macOS + Apple Silicon 且用户打开开关时才启用。""" 
    return bool(requested) and platform == "darwin" and machine in ("arm64", "aarch64")


def cli_args(exe, wav_path, model_path, language="", threads=0):
    """组装 whisper-cli 参数。Apple Silicon 官方构建默认启用 Metal；不传 --no-gpu 即为开启。"""
    cmd = [exe, "-f", wav_path, "-m", model_path, "-l", whisper_language_arg(language)]
    if threads and int(threads) > 0:
        cmd += ["-t", str(int(threads))]
    return cmd


_TS_RE = re.compile(r"(\d{2}):(\d{2}):(\d{2})[.,](\d{3})")


def _ts_to_seconds(ts):
    h, m, s, ms = [int(x) for x in ts]
    return h * 3600 + m * 60 + s + ms / 1000.0


def parse_whisper_json(text):
    """解析 whisper-cli -oj 输出。返回 {"segments":[[start,text,low]], "language":str, "duration":秒}。

    兼容两种格式：
      新版：{"result":{"language":"zh","transcription":[{"timestamps":{"from":"00:00:00,000","to":...},"text":..,"p":..}]}}
      旧版：{"transcription":[{"offsets":{"from":"00:00:00,000"},"text":..}]}
    """
    data = json.loads(text)
    if isinstance(data, list):
        data = data[0] if data else {}
    if not isinstance(data, dict):
        return {"segments": [], "language": "", "duration": 0.0}
    # whisper-cli b5907 的 -oj JSON：顶层 transcription 是段落数组，顶层 result 只有 {"language": "en"}；
    # 旧版/部分 fork 把 transcription 放在 result 里或把 transcription 放在顶层且 result 带语言，下面三种都兼容。
    top = data.get("transcription") if isinstance(data.get("transcription"), list) else None
    result = data.get("result") if isinstance(data.get("result"), dict) else data
    nested = result.get("transcription") if isinstance(result.get("transcription"), list) else None
    language = str(result.get("language") or data.get("language") or "")
    rows = top if top is not None else (nested if nested is not None else range(0))
    segs = []
    duration = 0.0
    for seg in rows:
        if not isinstance(seg, dict):
            continue
        t = seg.get("timestamps") if isinstance(seg.get("timestamps"), dict) else {}
        start_raw = t.get("from", (seg.get("offsets") or {}).get("from", ""))
        end_raw = t.get("to", (seg.get("offsets") or {}).get("to", ""))
        ms = _TS_RE.search(str(start_raw))
        me = _TS_RE.search(str(end_raw))
        start = _ts_to_seconds(ms.groups()) if ms else 0.0
        end = _ts_to_seconds(me.groups()) if me else start
        duration = max(duration, end)
        text = str(seg.get("text") or "").strip()
        if not text:
            continue
        try:
            p = float(seg.get("p", 1.0))
        except (TypeError, ValueError):
            p = 1.0
        segs.append([round(start, 2), text, 1 if p < 0.5 else 0])
    return {"segments": segs, "language": language, "duration": round(duration, 2)}


def friendly_cli_error(text, rc):
    t = str(text or "")
    if re.search(r"failed to open|failed to load model|could not open|no such file", t, re.I):
        return "whisper.cpp 无法加载模型或文件：请检查 GGML 模型路径是否正确、文件是否完整"
    if re.search(r"16-bit|only 16|invalid wav|WAV", t, re.I):
        return "whisper.cpp 只支持 16-bit PCM WAV：请先把音频转成 16 kHz 单声道 WAV"
    if re.search(r"out of memory|bad_alloc|unable to allocate|ggml_init", t, re.I):
        return "内存不足：whisper.cpp 无法装载这个模型，请换更小的 GGML 模型或关闭其他占用内存的程序"
    last = t.strip().splitlines()[-1][:240] if t.strip() else ""
    return f"whisper.cpp 运行失败（退出码 {rc}）" + (f"：{last}" if last else "")


def run_cli(exe, args, timeout, cwd=None):
    """执行 whisper-cli；返回 (ok, stdout, stderr, 退出码或错误文案)。"""
    log("$ " + " ".join(str(a) for a in args))
    try:
        proc = subprocess.run([exe] + list(args)[1:], capture_output=True, timeout=timeout, cwd=cwd)
    except OSError as exc:
        return False, "", "", f"无法启动 {exe}：{exc}"
    except subprocess.TimeoutExpired:
        return False, "", "", f"whisper.cpp 超时（{timeout} 秒）"
    out = (proc.stdout or b"").decode("utf-8", "replace")
    err = (proc.stderr or b"").decode("utf-8", "replace")
    return proc.returncode == 0, out, err, proc.returncode


def transcribe_with_cli(exe, wav, model, language="", threads=0, timeout=1800):
    """跑一次 whisper-cli 转录并返回 (ok, payload/error)。"""
    if not os.path.isfile(wav):
        return False, {"error": f"音频文件不存在：{wav}"}
    tmpdir = tempfile.mkdtemp(prefix="vns-wcpp-")
    try:
        outbase = os.path.join(tmpdir, "out")
        args = cli_args(exe, wav, model, language, threads) + ["--output-json", "--output-file", outbase]
        ok, out, err, rc = run_cli(exe, args, timeout, cwd=tmpdir)
        if not ok:
            return False, {"error": friendly_cli_error(err or out, rc)}
        jp = outbase + ".json"
        if not os.path.isfile(jp):
            return False, {"error": "whisper.cpp 没有生成 JSON 结果（当前版本可能不支持 --output-json）"}
        try:
            with open(jp, "r", encoding="utf-8") as fh:
                parsed = parse_whisper_json(fh.read())
        except Exception as exc:
            return False, {"error": f"解析 whisper.cpp 结果失败：{exc}"}
        return True, parsed
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def detect_language(exe, wav, model, timeout=600):
    """语言检测：优先用官方 --detect-language；不支持的旧构建回退为 30 秒 auto 短转录。"""
    if not os.path.isfile(wav):
        return {"error": f"音频文件不存在：{wav}"}
    # whisper-cli 的 --detect-language 需要指定语言模型；没有 -l 时新版默认 auto 并开始完整转录，检测输出也可能被截断。
    ok, out, err, rc = run_cli(exe, ["-f", wav, "-m", model, "-l", "auto", "--detect-language"], max(30, min(timeout, 300)))
    text = (out or "") + "\n" + (err or "")
    m = re.search(r"auto-detected language:\s*([a-zA-Z]{2,3})", text, re.I)
    if ok and m:
        return {"ok": True, "language": m.group(1).lower(), "method": "detect"}
    ok2, parsed = transcribe_with_cli(exe, wav, model, "auto", 0, min(timeout, 600))
    if ok2 and parsed.get("language"):
        return {"ok": True, "language": str(parsed["language"]).lower(), "method": "auto"}
    return {"ok": False, "error": friendly_cli_error(text, rc)}


def main():
    ap = argparse.ArgumentParser(description="whisper.cpp engine helper for Video Note Studio")
    ap.add_argument("--probe", action="store_true")
    ap.add_argument("--detect-language", action="store_true")
    ap.add_argument("--transcribe", action="store_true")
    ap.add_argument("--exe", default="")
    ap.add_argument("--model", default="")
    ap.add_argument("--wav", default="")
    ap.add_argument("--language", default="")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--timeout", type=int, default=1800)
    args = ap.parse_args()

    if args.probe:
        ok_exe, info_exe = probe_executable(args.exe)
        ok_model, why_model = inspect_ggml_model(args.model)
        out = {"ok": ok_exe and ok_model, "exe": info_exe, "model": {"ok": ok_model, "error": why_model}}
        print(json.dumps(out, ensure_ascii=False))
        return 0 if out["ok"] else 1

    if args.transcribe or args.detect_language:
        ok_exe, info_exe = probe_executable(args.exe)
        if not ok_exe:
            print(json.dumps({"error": info_exe}, ensure_ascii=False))
            return 1
        exe = info_exe["path"]
        ok_model, why_model = inspect_ggml_model(args.model)
        if not ok_model:
            print(json.dumps({"error": why_model}, ensure_ascii=False))
            return 1
        if args.detect_language:
            out = detect_language(exe, args.wav, args.model, args.timeout)
            print(json.dumps(out, ensure_ascii=False))
            return 0 if out.get("ok") else 1
        ok, payload = transcribe_with_cli(exe, args.wav, args.model, args.language, args.threads, args.timeout)
        if ok:
            payload["ok"] = True
            payload["count"] = len(payload.get("segments") or [])
        print(json.dumps(payload, ensure_ascii=False))
        return 0 if ok else 1

    ap.print_help()
    return 2


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    sys.exit(main())
