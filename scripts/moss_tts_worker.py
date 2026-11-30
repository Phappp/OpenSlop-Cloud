from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import wave
from pathlib import Path
from typing import Any

try:
    import resource
except ImportError:  # pragma: no cover - Windows has no resource module
    resource = None  # type: ignore[assignment]


MAX_TEXT_BYTES = 128 * 1024
MAX_AUDIO_BYTES = 50 * 1024 * 1024
MAX_NEW_FRAMES = 375
EXPECTED_SAMPLE_RATE = 48_000
EXPECTED_CHANNELS = 2
BUILT_IN_VOICES = {
    "Junhao", "Zhiming", "Weiguo", "Xiaoyu", "Yuewen", "Lingyu",
    "Trump", "Ava", "Bella", "Adam", "Nathan", "Soyo", "Saki",
    "Mortis", "Umiri", "Mei", "Anon", "Arisa",
}


def _hash_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _frame_count(chunk: Any) -> int:
    if not isinstance(chunk, dict):
        return 0
    for key in ("frame_count", "frameCount", "num_frames", "frames"):
        value = chunk.get(key)
        if isinstance(value, (int, float)):
            return int(value)
    for key in ("audio_token_ids", "audioTokenIds", "token_ids"):
        value = chunk.get(key)
        if isinstance(value, (list, tuple)):
            return len(value)
    return 0


def _rss_bytes() -> int:
    if resource is None:
        return 0
    return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss) * 1024


def _validate_install(model_dir: Path, source_dir: Path) -> None:
    if not model_dir.is_absolute() or not source_dir.is_absolute():
        raise ValueError("MOSS model and source directories must be absolute")
    model_marker = model_dir / ".openslop-moss-complete.json"
    source_marker = source_dir / ".openslop-moss-source-complete.json"
    for marker in (model_marker, source_marker):
        if not marker.is_file():
            raise ValueError(f"missing MOSS install marker: {marker}")
        payload = json.loads(marker.read_text(encoding="utf-8"))
        if payload.get("status") != "complete":
            raise ValueError(f"MOSS install marker is not complete: {marker}")
    required = (
        model_dir / "MOSS-TTS-Nano-100M-ONNX" / "moss_tts_prefill.onnx",
        model_dir / "MOSS-TTS-Nano-100M-ONNX" / "moss_tts_decode_step.onnx",
        model_dir / "MOSS-Audio-Tokenizer-Nano-ONNX" / "codec_browser_onnx_meta.json",
        source_dir / "onnx_tts_runtime.py",
        source_dir / "moss_arm64_audio.py",
    )
    missing = [str(path) for path in required if not path.is_file()]
    if missing:
        raise ValueError(f"MOSS install is incomplete: {', '.join(missing)}")


def _waveform_metrics(path: Path) -> dict[str, Any]:
    import numpy as np
    import soundfile as sf

    data, sample_rate = sf.read(str(path), always_2d=True, dtype="float32")
    values = np.asarray(data, dtype=np.float32)
    if not np.isfinite(values).all():
        raise ValueError("MOSS output contains non-finite samples")
    flat = values.reshape(-1)
    peak = float(np.max(np.abs(flat))) if flat.size else 0.0
    if peak <= 1e-5:
        raise ValueError("MOSS output is silent")
    silence = float(np.mean(np.abs(flat) <= 1e-4)) if flat.size else 1.0
    clipping = float(np.mean(np.abs(flat) >= 0.999)) if flat.size else 0.0
    return {
        "sampleRate": int(sample_rate),
        "channels": int(values.shape[1]) if values.ndim == 2 else 1,
        "sampleCount": int(flat.size),
        "peak": peak,
        "silenceRatio": silence,
        "clippingRatio": clipping,
        "nonSilent": True,
    }


def run(request: dict[str, Any]) -> dict[str, Any]:
    text = request.get("text")
    voice = request.get("voice")
    model_dir = Path(str(request.get("modelDir", ""))).expanduser().resolve()
    source_dir = Path(str(request.get("sourceDir", ""))).expanduser().resolve()
    destination = Path(str(request.get("destination", ""))).expanduser().resolve()
    if not isinstance(text, str) or not text.strip():
        raise ValueError("MOSS text is required")
    if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
        raise ValueError("MOSS text exceeded the size limit")
    if voice not in BUILT_IN_VOICES:
        raise ValueError(f"unknown MOSS built-in voice: {voice}")
    if request.get("referenceAudio"):
        raise ValueError("MOSS reference-audio voice cloning is not enabled")
    max_new_frames = int(request.get("maxNewFrames", MAX_NEW_FRAMES))
    if not 1 <= max_new_frames <= MAX_NEW_FRAMES:
        raise ValueError("MOSS maxNewFrames is outside the bounded worker limit")
    _validate_install(model_dir, source_dir)
    if not destination.is_absolute() or not destination.parent.is_dir():
        raise ValueError("MOSS destination parent must already exist")

    sys.path.insert(0, str(source_dir))
    runtime_module = __import__("onnx_tts_runtime")
    start = time.perf_counter()
    runtime = runtime_module.OnnxTtsRuntime(
        model_dir=model_dir,
        thread_count=min(2, max(1, int(request.get("threadCount", 2)))),
        max_new_frames=max_new_frames,
        do_sample=bool(request.get("doSample", True)),
        sample_mode=str(request.get("sampleMode", "fixed")),
        execution_provider="cpu",
        output_dir=destination.parent,
    )
    result = runtime.synthesize(
        text=text,
        voice=voice,
        output_audio_path=destination,
        sample_mode="fixed",
        do_sample=True,
        streaming=False,
        max_new_frames=max_new_frames,
        voice_clone_max_text_tokens=min(75, int(request.get("voiceCloneMaxTextTokens", 75))),
        enable_wetext=False,
        enable_normalize_tts_text=False,
        seed=42,
    )
    inference_seconds = time.perf_counter() - start
    if not destination.is_file():
        raise ValueError("MOSS runtime did not create the requested WAV")
    size = destination.stat().st_size
    if size <= 0 or size > MAX_AUDIO_BYTES:
        raise ValueError("MOSS output exceeded the size limit")
    with wave.open(str(destination), "rb") as handle:
        sample_rate = handle.getframerate()
        channels = handle.getnchannels()
        frame_count_audio = handle.getnframes()
    if sample_rate != EXPECTED_SAMPLE_RATE or channels != EXPECTED_CHANNELS or frame_count_audio <= 0:
        raise ValueError("MOSS output has an unexpected WAV format")
    waveform = _waveform_metrics(destination)
    chunks = result.get("chunk_results", []) if isinstance(result, dict) else []
    chunks = chunks if isinstance(chunks, list) else []
    frame_counts = [_frame_count(chunk) for chunk in chunks]
    frame_counts = [count for count in frame_counts if count > 0]
    hit_limit = any(count >= max_new_frames for count in frame_counts)
    duration_seconds = frame_count_audio / sample_rate
    return {
        "status": "PASS",
        "destination": str(destination),
        "bytes": size,
        "sha256": _hash_file(destination),
        "durationSeconds": duration_seconds,
        "sampleRate": sample_rate,
        "channels": channels,
        "frameCount": frame_count_audio,
        "generationFrameCounts": frame_counts,
        "generationHitFrameLimit": hit_limit,
        "eosDetected": not hit_limit,
        "textChunks": [str(item) for item in result.get("text_chunks", [])] if isinstance(result, dict) else [],
        "preparedTexts": [str(item) for item in result.get("prepared_texts", [])] if isinstance(result, dict) else [],
        "inferenceSeconds": inference_seconds,
        "realTimeFactor": inference_seconds / duration_seconds,
        "peakRssBytes": _rss_bytes(),
        "waveform": waveform,
        "warnings": [],
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--request-stdin", action="store_true")
    args = parser.parse_args()
    if not args.request_stdin:
        raise SystemExit("--request-stdin is required")
    try:
        request = json.loads(sys.stdin.readline())
        result = run(request)
    except Exception as exc:
        print(json.dumps({"status": "BLOCKED", "error": f"{type(exc).__name__}: {exc}"}), flush=True)
        return 1
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
