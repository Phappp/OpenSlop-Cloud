from __future__ import annotations

import argparse
import importlib
import json
import re
import shutil
import sys
import time
from pathlib import Path
from typing import Any, Iterable


REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
if str(REPOSITORY_ROOT) not in sys.path:
    sys.path.insert(0, str(REPOSITORY_ROOT))

from scripts import moss_arm64_poc as base


QUALITY_MAX_NEW_FRAMES = 375
QUALITY_MAX_TEXT_TOKENS = 75
QUALITY_VOICES = {"Ava", "Adam"}


def classify_generation(frame_counts: Iterable[int], max_new_frames: int) -> dict[str, Any]:
    counts = [int(count) for count in frame_counts]
    hit_limit = any(count >= max_new_frames for count in counts)
    return {
        "eosDetected": not hit_limit,
        "generationHitFrameLimit": hit_limit,
        "status": "frame_limit" if hit_limit else "eos",
    }


def summarize_waveform(samples: Iterable[float], threshold: float = 1e-4) -> dict[str, Any]:
    values = [float(sample) for sample in samples]
    if not values:
        return {
            "sampleCount": 0,
            "silenceRatio": 1.0,
            "clippingRatio": 0.0,
            "peak": 0.0,
            "nonSilent": False,
        }
    absolute = [abs(value) for value in values]
    return {
        "sampleCount": len(values),
        "silenceRatio": sum(value <= threshold for value in absolute) / len(values),
        "clippingRatio": sum(value >= 0.999 for value in absolute) / len(values),
        "peak": max(absolute),
        "nonSilent": any(value > threshold for value in absolute),
    }


LONG_POLISH_TEXT = base.LONG_POLISH_TEXT


def quality_cases() -> list[dict[str, Any]]:
    return [
        {
            "id": "pl-short",
            "language": "Polish",
            "voice": "Ava",
            "length": "short",
            "text": "Cześć! To krótka próba polskiej narracji — dzień dobry, 2026 roku.",
        },
        {
            "id": "en-short",
            "language": "English",
            "voice": "Ava",
            "length": "short",
            "text": "Hello! This is a short English line — version 2.0, ready?",
        },
        {
            "id": "de-medium",
            "language": "German",
            "voice": "Ava",
            "length": "medium",
            "text": "Guten Abend. Diese mittlere Probe enthält Zahlen, 42, Pausen ... und eine Frage?",
        },
        {
            "id": "sv-medium",
            "language": "Swedish",
            "voice": "Ava",
            "length": "medium",
            "text": "God kväll! Det här är en svensk provtext med en paus ... och siffran 7.",
        },
        {
            "id": "da-medium",
            "language": "Danish",
            "voice": "Ava",
            "length": "medium",
            "text": "God aften. Dette er en dansk prøvetekst — med tallet 12 og en kort pause ...",
        },
        {
            "id": "es-medium",
            "language": "Spanish",
            "voice": "Ava",
            "length": "medium",
            "text": "Buenas noches. Esta prueba en español incluye 3 números, una pausa ... ¿de acuerdo?",
        },
        {
            "id": "pl-long",
            "language": "Polish",
            "voice": "Ava",
            "length": "long",
            "text": LONG_POLISH_TEXT,
        },
        {
            "id": "en-long-male",
            "language": "English",
            "voice": "Adam",
            "length": "long",
            "text": (
                "This longer English narration checks sentence-aware segmentation, consistent voice, "
                "numbers such as 2026 and 3.14, dialogue, pauses ... and a complete ending. "
                'The narrator says, "We should continue," then pauses before explaining how a quiet '
                "European town wakes up, opens its shops, welcomes its neighbors, and carries on with "
                "ordinary work. The entire passage must remain audible, ordered, and free of duplicated "
                "or omitted sentences while the local CPU worker remains bounded."
            ),
        },
    ]


def _frame_count(chunk: Any) -> int:
    if isinstance(chunk, dict):
        for key in ("frame_count", "frameCount", "num_frames", "frames"):
            value = chunk.get(key)
            if isinstance(value, (int, float)):
                return int(value)
        for key in ("audio_token_ids", "audioTokenIds", "token_ids"):
            value = chunk.get(key)
            if isinstance(value, (list, tuple)):
                return len(value)
    return 0


def _chunk_strings(result: dict[str, Any], key: str) -> list[str]:
    value = result.get(key, [])
    return [str(item) for item in value] if isinstance(value, list) else []


def _normalized_words(text: str) -> list[str]:
    return re.findall(r"[\w]+", text.casefold(), flags=re.UNICODE)


def _validate_quality_audio(path: Path) -> dict[str, Any]:
    import numpy as np
    import soundfile as sf

    validation = base._validate_audio(path)
    data, _ = sf.read(str(path), always_2d=False, dtype="float32")
    values = np.asarray(data, dtype=np.float32).reshape(-1)
    validation["waveform"] = summarize_waveform(values.tolist())
    validation["silenceRatio"] = validation["waveform"]["silenceRatio"]
    validation["clippingRatio"] = validation["waveform"]["clippingRatio"]
    validation["nonSilent"] = validation["waveform"]["nonSilent"]
    return validation


def _run_case(runtime: Any, case: dict[str, Any], audio_root: Path, artifact_root: Path) -> dict[str, Any]:
    output_path = base._safe_child(audio_root, f"{case['id']}.wav")
    transcript_path = base._safe_child(artifact_root, f"{case['id']}.txt")
    transcript_path.write_text(case["text"], encoding="utf-8")
    start = time.perf_counter()
    result = runtime.synthesize(
        text=case["text"],
        voice=case["voice"],
        output_audio_path=output_path,
        sample_mode="fixed",
        do_sample=True,
        streaming=False,
        max_new_frames=QUALITY_MAX_NEW_FRAMES,
        voice_clone_max_text_tokens=QUALITY_MAX_TEXT_TOKENS,
        enable_wetext=False,
        enable_normalize_tts_text=False,
        seed=42,
    )
    inference_seconds = time.perf_counter() - start
    validation = _validate_quality_audio(output_path)
    chunks = result.get("chunk_results", []) if isinstance(result, dict) else []
    if not isinstance(chunks, list):
        chunks = []
    frame_counts = [_frame_count(chunk) for chunk in chunks]
    frame_counts = [count for count in frame_counts if count > 0]
    generation = classify_generation(frame_counts, QUALITY_MAX_NEW_FRAMES)
    text_chunks = _chunk_strings(result, "text_chunks") if isinstance(result, dict) else []
    prepared = _chunk_strings(result, "prepared_texts") if isinstance(result, dict) else []
    prepared_text = " ".join(prepared or text_chunks)
    validation.update(
        {
            "id": case["id"],
            "language": case["language"],
            "voice": case["voice"],
            "length": case["length"],
            "text": case["text"],
            "textBytes": len(case["text"].encode("utf-8")),
            "wordCount": len(case["text"].split()),
            "inferenceSeconds": inference_seconds,
            "realTimeFactor": inference_seconds / validation["durationSeconds"],
            "maxNewFrames": QUALITY_MAX_NEW_FRAMES,
            "voiceCloneMaxTextTokens": QUALITY_MAX_TEXT_TOKENS,
            "doSample": True,
            "sampleMode": "fixed",
            "seed": 42,
            "frameCounts": frame_counts,
            "chunkCount": len(chunks),
            "textChunks": text_chunks,
            "preparedTexts": prepared,
            "generation": generation,
            "textCoverage": {
                "sourceWords": len(_normalized_words(case["text"])),
                "preparedWords": len(_normalized_words(prepared_text)),
                "normalizedMatch": _normalized_words(case["text"])
                == _normalized_words(prepared_text),
            },
            "referenceAudio": "NOT_USED",
            "peakRssBytes": base._rss_bytes(),
        }
    )
    shutil.copy2(output_path, base._safe_child(artifact_root, f"{case['id']}.wav"))
    return validation


def run(work_dir: Path, artifact_dir: Path) -> dict[str, Any]:
    work_dir = work_dir.resolve()
    artifact_dir = artifact_dir.resolve()
    if work_dir.exists() or artifact_dir.exists():
        raise RuntimeError("quality work and artifact directories must not already exist")
    work_dir.mkdir(parents=True)
    artifact_dir.mkdir(parents=True)
    summary: dict[str, Any] = {
        "event": "moss_tts_quality_validation",
        "status": "RUNNING",
        "runner": base.runner_snapshot(),
        "modelLicense": "Apache-2.0 model card; built-in voice redistribution requires owner review",
        "pinnedRevisions": {
            "source": base.SOURCE_COMMIT,
            "tts": base.MODEL_DOWNLOADS[0]["revision"],
            "codec": base.MODEL_DOWNLOADS[10]["revision"],
        },
        "maxNewFrames": QUALITY_MAX_NEW_FRAMES,
        "voiceCloneMaxTextTokens": QUALITY_MAX_TEXT_TOKENS,
        "referenceAudio": "NOT_USED",
        "previousPolishBaseline": {
            "wordCount": 81,
            "durationSeconds": 131.36,
            "inferenceSeconds": 194.94,
            "maxNewFrames": 375,
        },
    }
    try:
        base.validate_download_plan()
        summary["dependencies"] = base.dependency_snapshot()
        inventory = base.verify_remote_inventory()
        summary["remoteInventory"] = inventory
        summary["downloads"] = base.download_models(work_dir, inventory)
        models_root = base._safe_child(work_dir, "models")
        summary["modelMetadata"] = base._metadata_from_models(models_root)
        source_info = base.prepare_patched_source(work_dir)
        summary["source"] = source_info
        sys.path.insert(0, str(base._safe_child(work_dir, "source")))
        runtime_module = importlib.import_module("onnx_tts_runtime")
        audio_root = base._safe_child(work_dir, "audio")
        audio_root.mkdir()
        runtime = runtime_module.OnnxTtsRuntime(
            model_dir=models_root,
            thread_count=2,
            max_new_frames=QUALITY_MAX_NEW_FRAMES,
            do_sample=True,
            sample_mode="fixed",
            execution_provider="cpu",
            output_dir=audio_root,
        )
        cases = quality_cases()
        results = [_run_case(runtime, case, audio_root, artifact_dir) for case in cases]
        summary["cases"] = results
        short_and_medium = [item for item in results if item["length"] != "long"]
        long_cases = [item for item in results if item["length"] == "long"]
        all_valid = all(item["nonSilent"] for item in results)
        no_limit = all(not item["generation"]["generationHitFrameLimit"] for item in results)
        summary["classifications"] = {
            "SHORT_AUDIO_TRUNCATION_CHECK": "PASS"
            if all(item["nonSilent"] and not item["generation"]["generationHitFrameLimit"] for item in short_and_medium)
            else "BLOCKED",
            "LONG_TEXT_QUALITY_CHECK": "PASS"
            if all(item["nonSilent"] and not item["generation"]["generationHitFrameLimit"] for item in long_cases)
            else "PARTIAL",
            "MOSS_MULTILINGUAL_GENERATION": "PASS"
            if all_valid and no_limit
            else "PARTIAL",
            "MOSS_VOICE_SELECTION": "PASS"
            if QUALITY_VOICES.issubset({item["voice"] for item in results})
            else "BLOCKED",
            "MOSS_VOICE_CLONING": "NOT_TESTED",
            "MOSS_RESOURCE_FEASIBILITY": "PASS"
            if max(int(item["peakRssBytes"]) for item in results)
            <= 8 * 1024**3
            else "BLOCKED",
            "MOSS_PROVIDER_IMPLEMENTED": "PARTIAL",
            "PROJECT_AUDIO_INTEGRATION": "NOT_TESTED",
            "PROJECT_VIDEO_WITH_TTS": "NOT_TESTED",
            "HUMAN_LISTENING_APPROVAL_PENDING": "PENDING",
        }
        summary["artifact"] = {
            "directory": str(artifact_dir),
            "files": sorted(item.name for item in artifact_dir.iterdir()),
            "includesWeights": any(item.suffix in {".onnx", ".data", ".model"} for item in artifact_dir.iterdir()),
            "rightsReview": "PENDING_OWNER_LISTENING_AND_VOICE_REDIStribution_REVIEW",
        }
        summary["status"] = "PASS"
        return summary
    except Exception as exc:
        summary.update(
            {
                "status": "BLOCKED",
                "error": {"type": type(exc).__name__, "message": str(exc)},
            }
        )
        raise


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--work-dir", required=True)
    parser.add_argument("--artifact-dir", required=True)
    args = parser.parse_args()
    try:
        summary = run(Path(args.work_dir), Path(args.artifact_dir))
    except Exception as exc:
        summary = {
            "event": "moss_tts_quality_validation",
            "status": "BLOCKED",
            "error": {"type": type(exc).__name__, "message": str(exc)},
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 1
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
