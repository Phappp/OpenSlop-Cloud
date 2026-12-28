"""Small stdin/stdout adapter for the official k2-fsa/OmniVoice PyTorch API."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
import wave
from pathlib import Path

MAX_TEXT_BYTES = 128 * 1024
MAX_AUDIO_BYTES = 50 * 1024 * 1024
PITCHES = (None, "low pitch", "moderate pitch", "high pitch")


def fail(message: str) -> None:
    print(json.dumps({"status": "FAIL", "error": message}), flush=True)
    raise SystemExit(1)


def join_ready(chunk, rate, first, last):
    import numpy as np
    voiced = np.flatnonzero(np.abs(chunk) > 0.002)
    if not voiced.size:
        fail("Empty speech segment")
    # Clone prompts sometimes leave an isolated breath before the first word.
    # Only skip a short, quieter burst separated by >= 200 ms of silence.
    gaps = np.flatnonzero(np.diff(voiced) > rate * 0.2)
    if gaps.size:
        stop = gaps[0] + 1
        length = (voiced[stop-1] - voiced[0]) / rate
        if length < 0.35 and voiced[stop] < rate * 0.9:
            limit = 0.5 if length < 0.22 else 0.08
            if np.max(np.abs(chunk[:voiced[stop]])) < np.max(np.abs(chunk)) * limit:
                voiced = voiced[stop:]
    left = max(0, voiced[0] - int(rate * (0.07 if first else 0.025)))
    right = voiced[-1] + int(rate * (0.07 if last else 0.025))
    chunk = chunk[left:right].copy()
    ramp = np.linspace(0, 1, min(len(chunk)//2, rate//200))
    if ramp.size:
        chunk[:ramp.size] *= ramp
        chunk[-ramp.size:] *= ramp[::-1]
    return chunk


def read_request() -> dict:
    line = sys.stdin.readline()
    if not line:
        fail("request stdin was empty")
    try:
        value = json.loads(line)
    except json.JSONDecodeError as exc:
        fail(f"invalid JSON request: {exc}")
    if not isinstance(value, dict):
        fail("request must be a JSON object")
    return value


def string_field(request: dict, name: str, required: bool = True) -> str | None:
    value = request.get(name)
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value.strip():
        fail(f"{name} must be a non-empty string")
    return value


def optional_path_field(request: dict, name: str) -> Path | None:
    value = request.get(name)
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        fail(f"{name} must be a non-empty path")
    candidate = Path(value)
    if not candidate.is_absolute() or not candidate.is_file():
        fail(f"{name} must be an existing absolute file")
    return candidate


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--request-stdin", action="store_true")
    parser.parse_args()
    # Windows pipes otherwise inherit the active code page (often cp1252),
    # which corrupts Vietnamese and other non-ASCII preview text before JSON
    # reaches the OmniVoice model.
    try:
        sys.stdin.reconfigure(encoding="utf-8", errors="strict")
    except (AttributeError, ValueError):
        pass
    request = read_request()

    text = string_field(request, "text")
    model_name = string_field(request, "model")
    device = string_field(request, "device")
    dtype_name = string_field(request, "dtype")
    destination_value = string_field(request, "destination")
    assert text is not None
    assert model_name is not None
    assert device is not None
    assert dtype_name is not None
    assert destination_value is not None
    if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
        fail("text exceeded the size limit")

    destination = Path(destination_value)
    if not destination.is_absolute() or not destination.parent.is_dir():
        fail("destination must be absolute and its parent must exist")
    voice_clone_prompt_path = optional_path_field(request, "voiceClonePromptPath")

    language = request.get("language")
    if voice_clone_prompt_path is None:
        fail("A registered voice clone is required.")
    instruct = request.get("instruct")
    speed = request.get("speed")
    if language is not None and not isinstance(language, str):
        fail("language must be a string")
    if instruct not in PITCHES:
        fail("Unsupported clone pitch")
    segments = request.get("segments", [{"text": text, "instruct": instruct}])
    if not isinstance(segments, list) or not 1 <= len(segments) <= 64:
        fail("Invalid speech segments")
    for part in segments:
        if not isinstance(part, dict) or part.get("instruct") not in PITCHES or not string_field(part, "text"):
            fail("Invalid speech segment")
    if sum(len(s["text"].encode()) for s in segments) > MAX_TEXT_BYTES:
        fail("Speech segments exceeded the size limit")
    if speed is not None and (not isinstance(speed, (float, int)) or speed <= 0):
        fail("speed must be a positive number")

    try:
        num_steps = int(request.get("numSteps", 16))
    except (TypeError, ValueError):
        fail("numSteps must be an integer")
    if not 8 <= num_steps <= 64:
        fail("numSteps must be between 8 and 64")

    started = time.perf_counter()
    try:
        import numpy as np
        import soundfile as sf
        import torch
        from omnivoice import OmniVoice, VoiceClonePrompt

        dtype = getattr(torch, dtype_name, None)
        if dtype is None or not isinstance(dtype, torch.dtype):
            fail(f"unsupported PyTorch dtype: {dtype_name}")
        if device.startswith("cuda") and not torch.cuda.is_available():
            fail(f"CUDA is unavailable for device {device}")

        voice_clone_prompt = (
            VoiceClonePrompt.load(str(voice_clone_prompt_path), map_location="cpu")
            if voice_clone_prompt_path is not None
            else None
        )

        model = OmniVoice.from_pretrained(
            model_name,
            device_map=device,
            dtype=dtype,
        )
        chunks = []
        rate = int(model.sampling_rate)
        for index, part in enumerate(segments):
            audio = model.generate(
                text=part["text"], language=language, instruct=part.get("instruct"),
                speed=speed, voice_clone_prompt=voice_clone_prompt, num_step=num_steps,
            )
            if not audio or not isinstance(audio[0], np.ndarray) or audio[0].size == 0:
                fail("OmniVoice returned no audio")
            chunk = np.asarray(audio[0], dtype=np.float32).reshape(-1)
            if len(segments) > 1:
                chunk = join_ready(chunk, rate, index == 0, index + 1 == len(segments))
            chunks.append(chunk)
        samples = np.concatenate(chunks)
        if not np.isfinite(samples).all():
            fail("OmniVoice returned non-finite samples")
        sf.write(str(destination), samples, int(model.sampling_rate), subtype="PCM_16")
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001 - JSON boundary returns the provider error.
        fail(f"{type(exc).__name__}: {exc}")

    if not destination.is_file():
        fail("OmniVoice did not create the requested WAV")
    data = destination.read_bytes()
    if not data or len(data) > MAX_AUDIO_BYTES:
        fail("OmniVoice output is empty or exceeds the size limit")
    try:
        with wave.open(str(destination), "rb") as wav:
            sample_rate = wav.getframerate()
            channels = wav.getnchannels()
            frame_count = wav.getnframes()
    except wave.Error as exc:
        fail(f"OmniVoice output is not a valid WAV: {exc}")

    print(
        json.dumps(
            {
                "status": "PASS",
                "destination": str(destination),
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "durationSeconds": frame_count / sample_rate,
                "sampleRate": sample_rate,
                "channels": channels,
                "frameCount": frame_count,
                "segmentSeconds": [len(chunk) / rate for chunk in chunks],
                "inferenceSeconds": time.perf_counter() - started,
                "warnings": [],
            }
        ),
        flush=True,
    )


if __name__ == "__main__":
    main()
