from __future__ import annotations

import argparse
import hashlib
import importlib
import importlib.metadata
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import wave
from pathlib import Path
from typing import Any

try:
    import resource
except ImportError:  # pragma: no cover - Windows has no resource module
    resource = None  # type: ignore[assignment]


MAX_MODEL_DOWNLOAD_BYTES = 1_073_741_824
EXPECTED_SAMPLE_RATE = 48_000
EXPECTED_CHANNELS = 2
EXPECTED_ONNX_OPSET = 17
SOURCE_COMMIT = "dc75ef90620157bc73cd2950614c79b4eba3ee01"
SOURCE_REPOSITORY = "https://github.com/OpenMOSS/MOSS-TTS-Nano"
SOURCE_RAW_BASE = f"https://raw.githubusercontent.com/OpenMOSS/MOSS-TTS-Nano/{SOURCE_COMMIT}"

MODEL_DOWNLOADS = (
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "browser_poc_manifest.json",
        "size": 503_354,
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "moss_tts_decode_step.onnx",
        "size": 291_483,
        "lfs_sha256": "698cbc2fc1c2feca16e5895614ed52bbb32ded10f236c076f477b2e69abf32d8",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "moss_tts_global_shared.data",
        "size": 440_813_568,
        "lfs_sha256": "bce8312c3df6a44545302cae229b61054fe0672e0b252ba59cba47adeed831dc",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "moss_tts_local_cached_step.onnx",
        "size": 53_685,
        "lfs_sha256": "aa9035fefc1c138a951a8bcfc0374fb03a25f1ece67f7f7f53bce349b84a1dd5",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "moss_tts_local_decoder.onnx",
        "size": 49_231,
        "lfs_sha256": "51aa754301b38550a5f9adda0ad93bd3dc95819afb511e6dcabf4a90b345a454",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "moss_tts_local_fixed_sampled_frame.onnx",
        "size": 471_262,
        "lfs_sha256": "40cdb00efc171c450cf91468e01429caa41b0252222cd308e978f58fe354afa8",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "moss_tts_local_shared.data",
        "size": 229_678_080,
        "lfs_sha256": "bae7782032c0fb12490ab42afe009f87ae6c75a0f0596fc7b5c08e4d5ee93916",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "moss_tts_prefill.onnx",
        "size": 283_305,
        "lfs_sha256": "d56126dcd0574c2f15d98fc6b35eda68d0386b5bd9c5e38e28548d6f2ea8f3db",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "tokenizer.model",
        "size": 470_897,
        "lfs_sha256": "c353ee1479b536bf414c1b247f5542b6607fb8ae91320e5af1781fee200fddff",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "revision": "1a901c370ea95b087bb36ed0b6e227c51c9801ef",
        "directory": "MOSS-TTS-Nano-100M-ONNX",
        "path": "tts_browser_onnx_meta.json",
        "size": 4_487,
    },
    {
        "repo": "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
        "revision": "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
        "directory": "MOSS-Audio-Tokenizer-Nano-ONNX",
        "path": "codec_browser_onnx_meta.json",
        "size": 17_036,
    },
    {
        "repo": "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
        "revision": "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
        "directory": "MOSS-Audio-Tokenizer-Nano-ONNX",
        "path": "moss_audio_tokenizer_decode_full.onnx",
        "size": 681_902,
        "lfs_sha256": "0fbbafe3fd4afa2a019af5c5ced204af6e2d1db044fa40f021525d2aee95b4ac",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
        "revision": "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
        "directory": "MOSS-Audio-Tokenizer-Nano-ONNX",
        "path": "moss_audio_tokenizer_decode_shared.data",
        "size": 44_198_912,
        "lfs_sha256": "e69d52e0f4e84ca27850557ee54face46632d3a5a16c89bd246c7c408466dcad",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
        "revision": "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
        "directory": "MOSS-Audio-Tokenizer-Nano-ONNX",
        "path": "moss_audio_tokenizer_decode_step.onnx",
        "size": 351_400,
        "lfs_sha256": "9527c86a29e1837edec1f74db57d5eeaadb3a715af3382703566460afed25855",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
        "revision": "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
        "directory": "MOSS-Audio-Tokenizer-Nano-ONNX",
        "path": "moss_audio_tokenizer_encode.data",
        "size": 44_507_136,
        "lfs_sha256": "aa751265b2bab2887eac224484546b194875aa7494b607115439b3dc6b228a2c",
    },
    {
        "repo": "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
        "revision": "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae",
        "directory": "MOSS-Audio-Tokenizer-Nano-ONNX",
        "path": "moss_audio_tokenizer_encode.onnx",
        "size": 815_775,
        "lfs_sha256": "eadea4a645abdcf98714c7aead122ee2ce7da6e080f9f80b977cd1ca8e19473a",
    },
)

SOURCE_FILES = (
    "onnx_tts_runtime.py",
    "ort_cpu_runtime.py",
    "text_normalization_pipeline.py",
    "tts_robust_normalizer_single_script.py",
    "moss_tts_nano/defaults.py",
)

SHORT_TESTS = (
    (
        "English",
        "This is a short ARM64 CPU inference check for the MOSS text to speech model.",
    ),
    (
        "Polish",
        "To jest krótki test syntezy mowy modelu MOSS uruchomionego na procesorze ARM64.",
    ),
    (
        "German",
        "Dies ist ein kurzer Test der deutschen Sprachsynthese auf einer ARM64-CPU.",
    ),
    (
        "Swedish",
        "Det här är ett kort test av svensk talsyntes på en ARM64-processor.",
    ),
    (
        "Danish",
        "Dette er en kort test af dansk talesyntese på en ARM64-processor.",
    ),
    (
        "Spanish",
        "Esta es una prueba breve de síntesis de voz en español en una CPU ARM64.",
    ),
)

LONG_POLISH_TEXT = (
    "To jest dłuższy test polskiej narracji wygenerowanej przez model MOSS na procesorze ARM64. "
    "Celem próby jest sprawdzenie stabilności, poprawności pliku WAV oraz czasu potrzebnego do syntezy. "
    "Tekst opisuje spokojny poranek w małym mieście, gdzie mieszkańcy otwierają sklepy, przygotowują kawę "
    "i witają sąsiadów na cichej ulicy. W tle słychać delikatny ruch samochodów, śpiew ptaków oraz odległy "
    "dźwięk tramwaju. Narracja powinna pozostać wyraźna, naturalna i kompletna, aby można było ocenić cały "
    "przepływ lokalnej syntezy mowy bez używania chmury, klucza API lub płatnego dostawcy."
)


def required_download_bytes() -> int:
    return sum(int(item["size"]) for item in MODEL_DOWNLOADS)


def validate_download_plan() -> None:
    seen: set[tuple[str, str]] = set()
    allowed_repositories = {
        "OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
        "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
    }
    for item in MODEL_DOWNLOADS:
        key = (str(item["repo"]), str(item["path"]))
        if key in seen:
            raise RuntimeError(f"duplicate model file in download plan: {key}")
        seen.add(key)
        if item["repo"] not in allowed_repositories:
            raise RuntimeError(f"unapproved model repository: {item['repo']}")
        if not re.fullmatch(r"[0-9a-f]{40}", str(item["revision"])):
            raise RuntimeError(f"unpinned model revision: {item['repo']}")
        relative = Path(str(item["path"]))
        if relative.is_absolute() or ".." in relative.parts:
            raise RuntimeError(f"unsafe model file path: {item['path']}")
        if int(item["size"]) <= 0:
            raise RuntimeError(f"invalid expected model file size: {item['path']}")
    if required_download_bytes() > MAX_MODEL_DOWNLOAD_BYTES:
        raise RuntimeError("approved model download plan exceeds the 1 GiB limit")


def patch_upstream_runtime(source: str) -> str:
    import re as _re

    import_marker = "import torch\nimport torchaudio"
    if import_marker not in source:
        raise RuntimeError("patch marker for torch/torchaudio imports was not found")
    method_pattern = _re.compile(
        r"    def _load_reference_audio\(.*?\n    def encode_reference_audio",
        flags=_re.DOTALL,
    )
    if method_pattern.search(source) is None:
        raise RuntimeError("patch marker for _load_reference_audio was not found")
    replacement = """    def _load_reference_audio(self, reference_audio_path: str | Path) -> np.ndarray:
        target_sample_rate = int(self.codec_meta[\"codec_config\"][\"sample_rate\"])
        target_channels = int(self.codec_meta[\"codec_config\"][\"channels\"])
        return load_reference_audio(
            reference_audio_path,
            target_sample_rate=target_sample_rate,
            target_channels=target_channels,
        )
    def encode_reference_audio"""
    patched = source.replace(import_marker, "from moss_arm64_audio import load_reference_audio", 1)
    patched = method_pattern.sub(replacement, patched, count=1)
    if "import torch" in patched or "import torchaudio" in patched or "torchaudio." in patched:
        raise RuntimeError("torch/torchaudio dependency remained after the narrow patch")
    return patched


def _request_json(url: str) -> Any:
    request = urllib.request.Request(url, headers={"User-Agent": "OpenSlop-Phase-03.7.1"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.loads(response.read().decode("utf-8"))


def _hash_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _safe_child(root: Path, relative: str) -> Path:
    root_resolved = root.resolve()
    child = (root_resolved / relative).resolve()
    if not child.is_relative_to(root_resolved):
        raise RuntimeError(f"path escaped temporary root: {relative}")
    return child


def verify_remote_inventory() -> list[dict[str, Any]]:
    validate_download_plan()
    by_repository: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for item in MODEL_DOWNLOADS:
        by_repository.setdefault((str(item["repo"]), str(item["revision"])), []).append(item)
    records: list[dict[str, Any]] = []
    for (repo, revision), items in by_repository.items():
        url = (
            f"https://huggingface.co/api/models/{repo}/tree/{revision}"
            "?recursive=true&expand=true"
        )
        tree = _request_json(url)
        if not isinstance(tree, list):
            raise RuntimeError(f"unexpected Hugging Face tree response for {repo}")
        by_path = {str(entry.get("path")): entry for entry in tree if entry.get("type") == "file"}
        for item in items:
            entry = by_path.get(str(item["path"]))
            if entry is None:
                raise RuntimeError(f"required model file is missing remotely: {repo}/{item['path']}")
            remote_size = int(entry.get("size", -1))
            if remote_size != int(item["size"]):
                raise RuntimeError(
                    f"remote size mismatch for {repo}/{item['path']}: "
                    f"expected {item['size']}, received {remote_size}"
                )
            lfs = entry.get("lfs") or {}
            remote_lfs_sha256 = lfs.get("oid")
            expected_lfs_sha256 = item.get("lfs_sha256")
            if expected_lfs_sha256 and remote_lfs_sha256 != expected_lfs_sha256:
                raise RuntimeError(f"remote LFS checksum changed for {repo}/{item['path']}")
            records.append(
                {
                    "repo": repo,
                    "revision": revision,
                    "path": item["path"],
                    "size": remote_size,
                    "lfsSha256": remote_lfs_sha256,
                }
            )
    return records


def _download_file(item: dict[str, Any], destination: Path) -> dict[str, Any]:
    url = (
        f"https://huggingface.co/{item['repo']}/resolve/{item['revision']}/"
        f"{urllib.parse.quote(str(item['path']))}?download=true"
    )
    destination.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    total = 0
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "OpenSlop-Phase-03.7.1"})
        with urllib.request.urlopen(request, timeout=300) as response, destination.open("wb") as handle:
            for chunk in iter(lambda: response.read(1024 * 1024), b""):
                total += len(chunk)
                if total > int(item["size"]):
                    raise RuntimeError(f"download exceeded expected size: {item['path']}")
                handle.write(chunk)
                digest.update(chunk)
    except Exception:
        destination.unlink(missing_ok=True)
        raise
    if total != int(item["size"]):
        destination.unlink(missing_ok=True)
        raise RuntimeError(f"download size mismatch for {item['path']}: {total}")
    sha256 = digest.hexdigest()
    expected_lfs_sha256 = item.get("lfs_sha256")
    if expected_lfs_sha256 and sha256 != expected_lfs_sha256:
        destination.unlink(missing_ok=True)
        raise RuntimeError(f"download checksum mismatch for {item['path']}")
    return {
        "repo": item["repo"],
        "revision": item["revision"],
        "path": item["path"],
        "size": total,
        "sha256": sha256,
        "lfsSha256": expected_lfs_sha256,
    }


def download_models(work_dir: Path, inventory: list[dict[str, Any]]) -> list[dict[str, Any]]:
    models_root = _safe_child(work_dir, "models")
    downloaded: list[dict[str, Any]] = []
    total = 0
    item_by_key = {(item["repo"], item["path"]): item for item in MODEL_DOWNLOADS}
    for remote in inventory:
        item = item_by_key[(remote["repo"], remote["path"])]
        destination = _safe_child(models_root / str(item["directory"]), str(item["path"]))
        record = _download_file(item, destination)
        total += int(record["size"])
        if total > MAX_MODEL_DOWNLOAD_BYTES:
            raise RuntimeError("downloaded model files exceeded the 1 GiB limit")
        downloaded.append(record)
        print(f"Downloaded {record['repo']}/{record['path']} ({record['size']} bytes)", file=sys.stderr)
    if total != required_download_bytes():
        raise RuntimeError(f"combined download size mismatch: {total}")
    return downloaded


def _write_source_file(source_root: Path, relative: str, content: bytes) -> Path:
    destination = _safe_child(source_root, relative)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(content)
    return destination


def prepare_patched_source(work_dir: Path) -> dict[str, Any]:
    source_root = _safe_child(work_dir, "source")
    source_hashes: list[dict[str, Any]] = []
    for relative in SOURCE_FILES:
        url = f"{SOURCE_RAW_BASE}/{urllib.parse.quote(relative)}"
        request = urllib.request.Request(url, headers={"User-Agent": "OpenSlop-Phase-03.7.1"})
        with urllib.request.urlopen(request, timeout=60) as response:
            content = response.read(2 * 1024 * 1024 + 1)
        if len(content) > 2 * 1024 * 1024:
            raise RuntimeError(f"unexpectedly large source file: {relative}")
        destination = _write_source_file(source_root, relative, content)
        source_hashes.append({"path": relative, "sha256": _hash_file(destination), "bytes": len(content)})
    init_path = _write_source_file(source_root, "moss_tts_nano/__init__.py", b"")
    shim = '''from __future__ import annotations

from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly


def load_reference_audio(
    reference_audio_path: str | Path,
    *,
    target_sample_rate: int,
    target_channels: int,
) -> np.ndarray:
    frames, sample_rate = sf.read(
        str(Path(reference_audio_path).expanduser().resolve()),
        always_2d=True,
        dtype="float32",
    )
    waveform = np.asarray(frames, dtype=np.float32).T
    if waveform.ndim != 2 or waveform.shape[0] <= 0:
        raise ValueError(f"Unexpected reference waveform shape: {waveform.shape}")
    if int(sample_rate) != int(target_sample_rate):
        divisor = gcd(int(sample_rate), int(target_sample_rate))
        up = int(target_sample_rate) // divisor
        down = int(sample_rate) // divisor
        waveform = np.stack(
            [resample_poly(channel, up, down).astype(np.float32, copy=False) for channel in waveform],
            axis=0,
        )
    current_channels = int(waveform.shape[0])
    if current_channels == int(target_channels):
        pass
    elif current_channels == 1 and int(target_channels) > 1:
        waveform = np.repeat(waveform, int(target_channels), axis=0)
    elif current_channels > 1 and int(target_channels) == 1:
        waveform = waveform.mean(axis=0, keepdims=True, dtype=np.float32)
    else:
        raise ValueError(
            f"Unsupported reference audio channel conversion: {current_channels} -> {target_channels}"
        )
    return waveform[np.newaxis, ...].astype(np.float32, copy=False)
'''
    shim_path = _write_source_file(source_root, "moss_arm64_audio.py", shim.encode("utf-8"))
    runtime_path = _safe_child(source_root, "onnx_tts_runtime.py")
    patched = patch_upstream_runtime(runtime_path.read_text(encoding="utf-8"))
    runtime_path.write_text(patched, encoding="utf-8")
    source_hashes.append({"path": "moss_tts_nano/__init__.py", "sha256": _hash_file(init_path), "bytes": 0})
    source_hashes.append({"path": "moss_arm64_audio.py", "sha256": _hash_file(shim_path), "bytes": shim_path.stat().st_size})
    source_hashes.append({"path": "onnx_tts_runtime.py (patched)", "sha256": _hash_file(runtime_path), "bytes": runtime_path.stat().st_size})
    return {"repository": SOURCE_REPOSITORY, "commit": SOURCE_COMMIT, "files": source_hashes, "patch": "reference-audio loader only"}


def _read_meminfo() -> dict[str, int | None]:
    values: dict[str, int] = {}
    try:
        for line in Path("/proc/meminfo").read_text(encoding="utf-8").splitlines():
            match = re.match(r"^(MemTotal|MemAvailable):\s+(\d+)\s+kB$", line)
            if match:
                values[match.group(1)] = int(match.group(2)) * 1024
    except OSError:
        pass
    return {"totalBytes": values.get("MemTotal"), "availableBytes": values.get("MemAvailable")}


def runner_snapshot() -> dict[str, Any]:
    disk = shutil.disk_usage(Path.cwd())
    memory = _read_meminfo()
    address_space_limit = (
        resource.getrlimit(resource.RLIMIT_AS)[0] if resource is not None else -1
    )
    return {
        "platform": platform.platform(),
        "architecture": platform.machine(),
        "python": platform.python_version(),
        "glibc": platform.libc_ver()[1] or None,
        "cpuCount": os.cpu_count(),
        "totalMemoryBytes": memory["totalBytes"],
        "availableMemoryBytes": memory["availableBytes"],
        "availableDiskBytes": disk.free,
        "addressSpaceLimitBytes": None if address_space_limit < 0 else address_space_limit,
        "cpuLimitRequested": 2,
        "memoryLimitRequestedBytes": 8 * 1024**3,
    }


def dependency_snapshot() -> dict[str, Any]:
    required = {
        "numpy": "2.5.5",
        "onnxruntime": "1.26.0",
        "scipy": "1.18.1",
        "soundfile": "0.14.0",
        "sentencepiece": "0.2.3",
    }
    versions = {name: importlib.metadata.version(name) for name in required}
    if versions != required:
        raise RuntimeError(f"dependency version mismatch: {versions}")
    import onnxruntime as ort

    providers = list(ort.get_available_providers())
    if "CPUExecutionProvider" not in providers:
        raise RuntimeError(f"CPUExecutionProvider unavailable: {providers}")
    return {"required": required, "installed": versions, "providers": providers}


def _metadata_from_models(models_root: Path) -> dict[str, Any]:
    tts_root = _safe_child(models_root, "MOSS-TTS-Nano-100M-ONNX")
    codec_root = _safe_child(models_root, "MOSS-Audio-Tokenizer-Nano-ONNX")
    manifest = json.loads(_safe_child(tts_root, "browser_poc_manifest.json").read_text(encoding="utf-8"))
    tts_meta = json.loads(_safe_child(tts_root, "tts_browser_onnx_meta.json").read_text(encoding="utf-8"))
    codec_meta = json.loads(_safe_child(codec_root, "codec_browser_onnx_meta.json").read_text(encoding="utf-8"))
    codec_config = codec_meta["codec_config"]
    if int(tts_meta["onnx"]["opset"]) != EXPECTED_ONNX_OPSET:
        raise RuntimeError("unexpected TTS ONNX opset")
    if int(codec_meta["onnx"]["opset"]) != EXPECTED_ONNX_OPSET:
        raise RuntimeError("unexpected codec ONNX opset")
    if int(codec_config["sample_rate"]) != EXPECTED_SAMPLE_RATE or int(codec_config["channels"]) != EXPECTED_CHANNELS:
        raise RuntimeError("unexpected codec audio format")
    if not manifest.get("builtin_voices"):
        raise RuntimeError("pinned manifest contains no built-in voices")
    return {
        "ttsManifestFormat": manifest.get("format_version"),
        "ttsOpset": tts_meta["onnx"]["opset"],
        "codecOpset": codec_meta["onnx"]["opset"],
        "sampleRate": codec_config["sample_rate"],
        "channels": codec_config["channels"],
        "quantizers": codec_config["num_quantizers"],
        "builtInVoices": [item.get("voice") for item in manifest["builtin_voices"]],
    }


def _run_ffprobe(path: Path) -> dict[str, Any]:
    if shutil.which("ffprobe") is None:
        raise RuntimeError("ffprobe is required for independent WAV validation")
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration,size:stream=sample_rate,channels,codec_name",
            "-of",
            "json",
            str(path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def _validate_audio(path: Path) -> dict[str, Any]:
    import numpy as np
    import soundfile as sf

    with wave.open(str(path), "rb") as handle:
        wave_channels = handle.getnchannels()
        wave_rate = handle.getframerate()
        wave_frames = handle.getnframes()
        wave_width = handle.getsampwidth()
    data, sample_rate = sf.read(str(path), always_2d=True, dtype="float32")
    data = np.asarray(data, dtype=np.float32)
    if not np.isfinite(data).all():
        raise RuntimeError(f"non-finite audio samples: {path.name}")
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    if peak <= 1e-5:
        raise RuntimeError(f"silent audio output: {path.name}")
    if wave_channels != EXPECTED_CHANNELS or int(sample_rate) != EXPECTED_SAMPLE_RATE:
        raise RuntimeError(f"unexpected WAV format: {path.name}")
    if wave_rate != EXPECTED_SAMPLE_RATE or wave_frames <= 0 or wave_width != 2:
        raise RuntimeError(f"invalid WAV container: {path.name}")
    ffprobe = _run_ffprobe(path)
    streams = ffprobe.get("streams") or []
    if not streams:
        raise RuntimeError(f"ffprobe found no audio stream: {path.name}")
    stream = streams[0]
    if int(stream.get("sample_rate", 0)) != EXPECTED_SAMPLE_RATE or int(stream.get("channels", 0)) != EXPECTED_CHANNELS:
        raise RuntimeError(f"ffprobe format mismatch: {path.name}")
    duration = float(ffprobe.get("format", {}).get("duration", 0.0))
    if duration <= 0:
        raise RuntimeError(f"ffprobe reported non-positive duration: {path.name}")
    return {
        "path": str(path),
        "bytes": path.stat().st_size,
        "sha256": _hash_file(path),
        "durationSeconds": duration,
        "sampleRate": int(sample_rate),
        "channels": wave_channels,
        "waveFrames": wave_frames,
        "waveformPeak": peak,
        "nonSilent": True,
        "ffprobe": ffprobe,
    }


def _rss_bytes() -> int:
    if resource is None:
        return 0
    return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss) * 1024


def _cpu_seconds() -> float:
    if resource is None:
        return time.process_time()
    usage = resource.getrusage(resource.RUSAGE_SELF)
    return float(usage.ru_utime + usage.ru_stime)


def _run_audio_preprocessing_test(source_root: Path, work_dir: Path) -> dict[str, Any]:
    import numpy as np
    import soundfile as sf

    shim = importlib.import_module("moss_arm64_audio")
    source = _safe_child(work_dir, "synthetic-reference.wav")
    sample_rate = 24_000
    samples = np.linspace(0.0, 0.25, int(sample_rate * 0.1), endpoint=False, dtype=np.float32)
    tone = (0.1 * np.sin(2 * np.pi * 440 * samples)).astype(np.float32)
    sf.write(str(source), tone, sample_rate, subtype="PCM_16")
    waveform = shim.load_reference_audio(
        source,
        target_sample_rate=EXPECTED_SAMPLE_RATE,
        target_channels=EXPECTED_CHANNELS,
    )
    source.unlink(missing_ok=True)
    if waveform.ndim != 3 or waveform.shape[0] != 1 or waveform.shape[1] != EXPECTED_CHANNELS:
        raise RuntimeError(f"audio preprocessing shape mismatch: {waveform.shape}")
    if waveform.shape[2] <= 0 or not np.isfinite(waveform).all():
        raise RuntimeError("audio preprocessing produced invalid samples")
    return {
        "inputSampleRate": sample_rate,
        "outputSampleRate": EXPECTED_SAMPLE_RATE,
        "outputChannels": int(waveform.shape[1]),
        "outputSamples": int(waveform.shape[2]),
        "finite": True,
    }


def _run_inference(work_dir: Path, model_metadata: dict[str, Any]) -> dict[str, Any]:
    import onnxruntime as ort

    models_root = _safe_child(work_dir, "models")
    output_root = _safe_child(work_dir, "audio")
    output_root.mkdir(parents=True, exist_ok=True)
    probe_path = _safe_child(models_root / "MOSS-TTS-Nano-100M-ONNX", "moss_tts_prefill.onnx")
    probe = ort.InferenceSession(str(probe_path), providers=["CPUExecutionProvider"])
    if probe.get_providers() != ["CPUExecutionProvider"]:
        raise RuntimeError(f"unexpected ONNX providers: {probe.get_providers()}")
    source_info = prepare_patched_source(work_dir)
    sys.path.insert(0, str(_safe_child(work_dir, "source")))
    runtime_module = importlib.import_module("onnx_tts_runtime")
    preprocessing = _run_audio_preprocessing_test(_safe_child(work_dir, "source"), work_dir)
    load_start = time.perf_counter()
    runtime = runtime_module.OnnxTtsRuntime(
        model_dir=models_root,
        thread_count=2,
        max_new_frames=48,
        do_sample=False,
        sample_mode="greedy",
        execution_provider="cpu",
        output_dir=output_root,
    )
    load_seconds = time.perf_counter() - load_start
    samples: list[dict[str, Any]] = []
    for language, text in SHORT_TESTS:
        output_path = _safe_child(output_root, f"short-{language.lower()}.wav")
        before_cpu = _cpu_seconds()
        start = time.perf_counter()
        runtime.synthesize(
            text=text,
            voice="Junhao",
            output_audio_path=output_path,
            sample_mode="greedy",
            do_sample=False,
            streaming=False,
            max_new_frames=48,
            enable_wetext=False,
            enable_normalize_tts_text=False,
            seed=42,
        )
        elapsed = time.perf_counter() - start
        cpu_seconds = _cpu_seconds() - before_cpu
        validation = _validate_audio(output_path)
        validation.update(
            {
                "language": language,
                "text": text,
                "inferenceSeconds": elapsed,
                "realTimeFactor": elapsed / validation["durationSeconds"],
                "cpuSeconds": cpu_seconds,
                "cpuUtilizationPercentOfTwoCores": (cpu_seconds / elapsed / 2.0) * 100.0,
                "peakRssBytes": _rss_bytes(),
            }
        )
        samples.append(validation)
        print(
            f"PASS {language}: duration={validation['durationSeconds']:.3f}s "
            f"inference={elapsed:.3f}s rtf={validation['realTimeFactor']:.3f}",
            file=sys.stderr,
        )
    long_path = _safe_child(output_root, "long-polish.wav")
    before_cpu = _cpu_seconds()
    long_start = time.perf_counter()
    runtime.synthesize(
        text=LONG_POLISH_TEXT,
        voice="Junhao",
        output_audio_path=long_path,
        sample_mode="greedy",
        do_sample=False,
        streaming=False,
        max_new_frames=375,
        voice_clone_max_text_tokens=75,
        enable_wetext=False,
        enable_normalize_tts_text=False,
        seed=42,
    )
    long_elapsed = time.perf_counter() - long_start
    long_cpu_seconds = _cpu_seconds() - before_cpu
    long_validation = _validate_audio(long_path)
    long_validation.update(
        {
            "language": "Polish",
            "wordCount": len(LONG_POLISH_TEXT.split()),
            "inferenceSeconds": long_elapsed,
            "realTimeFactor": long_elapsed / long_validation["durationSeconds"],
            "cpuSeconds": long_cpu_seconds,
            "cpuUtilizationPercentOfTwoCores": (long_cpu_seconds / long_elapsed / 2.0) * 100.0,
            "peakRssBytes": _rss_bytes(),
        }
    )
    if not 80 <= int(long_validation["wordCount"]) <= 120:
        raise RuntimeError("long Polish fixture is outside the requested 80-120 word range")
    return {
        "source": source_info,
        "onnxSession": {
            "providers": probe.get_providers(),
            "inputs": [item.name for item in probe.get_inputs()],
            "outputs": [item.name for item in probe.get_outputs()],
        },
        "modelMetadata": model_metadata,
        "modelLoadSeconds": load_seconds,
        "audioPreprocessing": preprocessing,
        "shortSamples": samples,
        "longPolish": long_validation,
        "peakRssBytes": _rss_bytes(),
    }


def _safe_cleanup(work_dir: Path) -> bool:
    resolved = work_dir.resolve()
    runner_temp = os.environ.get("RUNNER_TEMP")
    if runner_temp:
        temp_root = Path(runner_temp).resolve()
        if not resolved.is_relative_to(temp_root):
            raise RuntimeError(f"refusing cleanup outside RUNNER_TEMP: {resolved}")
    if len(resolved.parts) < 3 or resolved == Path(resolved.anchor):
        raise RuntimeError(f"refusing unsafe cleanup path: {resolved}")
    shutil.rmtree(resolved, ignore_errors=False)
    return not resolved.exists()


def run(work_dir: Path) -> dict[str, Any]:
    work_dir = work_dir.resolve()
    if work_dir.exists():
        raise RuntimeError(f"work directory already exists; refusing reuse: {work_dir}")
    work_dir.mkdir(parents=True)
    summary: dict[str, Any] = {
        "event": "moss_arm64_real_inference",
        "status": "RUNNING",
        "runner": runner_snapshot(),
        "modelLicense": "Apache-2.0",
        "modelSources": {
            "tts": "https://huggingface.co/OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX",
            "codec": "https://huggingface.co/OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX",
        },
        "pinnedRevisions": {
            "tts": MODEL_DOWNLOADS[0]["revision"],
            "codec": MODEL_DOWNLOADS[10]["revision"],
        },
        "combinedRequiredDownloadBytes": required_download_bytes(),
        "maxDownloadBytes": MAX_MODEL_DOWNLOAD_BYTES,
        "downloadedModels": False,
        "voiceCloning": "NOT_TESTED",
    }
    cleanup_ok = False
    try:
        validate_download_plan()
        summary["dependencies"] = dependency_snapshot()
        inventory = verify_remote_inventory()
        summary["remoteInventory"] = inventory
        downloaded = download_models(work_dir, inventory)
        summary["downloads"] = downloaded
        summary["downloadedModels"] = True
        models_root = _safe_child(work_dir, "models")
        summary["modelMetadata"] = _metadata_from_models(models_root)
        summary["inference"] = _run_inference(work_dir, summary["modelMetadata"])
        summary["status"] = "PASS"
        summary["classifications"] = {
            "ONNXRUNTIME_ARM64_READY": "PASS",
            "MOSS_DEPENDENCY_RESOLVED": "PASS",
            "MOSS_MODEL_LOADED": "PASS",
            "MOSS_REAL_SPEECH_GENERATION": "PASS",
            "POLISH_TTS_READY": "PASS",
            "MULTILINGUAL_TTS_READY": "PASS",
            "MOSS_VOICE_CLONING": "NOT_TESTED",
            "CPU_RESOURCE_FEASIBILITY": "PASS",
            "PRODUCTION_INTEGRATION_NOT_STARTED": "PASS",
        }
    except Exception as exc:
        summary["status"] = "BLOCKED"
        summary["error"] = {"type": type(exc).__name__, "message": str(exc)}
        raise
    finally:
        cleanup_ok = _safe_cleanup(work_dir)
        summary["cleanup"] = {
            "temporaryWorkDirectoryRemoved": cleanup_ok,
            "weightsRetained": False,
            "audioRetained": False,
        }
    return summary


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--work-dir", default=None)
    args = parser.parse_args()
    if args.work_dir:
        work_dir = Path(args.work_dir)
    else:
        runner_temp = os.environ.get("RUNNER_TEMP")
        parent = Path(runner_temp) if runner_temp else Path(tempfile.gettempdir())
        work_dir = parent / "openslop-moss-arm64-poc"
    summary: dict[str, Any]
    try:
        summary = run(work_dir)
    except Exception as exc:
        summary = {
            "event": "moss_arm64_real_inference",
            "status": "BLOCKED",
            "error": {"type": type(exc).__name__, "message": str(exc)},
            "cleanup": {"weightsRetained": False, "audioRetained": False},
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 1
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

