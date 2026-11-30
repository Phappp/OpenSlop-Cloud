from __future__ import annotations

import argparse
import json
import os
import shutil
import tempfile
from pathlib import Path

from scripts import moss_arm64_poc as poc


LICENSE = "Apache-2.0"


def _absolute(value: str, label: str) -> Path:
    path = Path(value).expanduser()
    if not path.is_absolute():
        raise SystemExit(f"{label} must be an absolute private directory")
    return path.resolve()


def _atomic_json(path: Path, payload: dict[str, object]) -> None:
    temporary = path.with_name(f".{path.name}.partial")
    temporary.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def install(model_dir: Path, source_dir: Path, accepted_license: str) -> dict[str, object]:
    if accepted_license != LICENSE:
        raise SystemExit(f"This installer requires --accept-license {LICENSE}")
    if model_dir.exists() or source_dir.exists():
        raise SystemExit("refusing to overwrite an existing MOSS install directory")
    model_dir.parent.mkdir(parents=True, exist_ok=True)
    source_dir.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix="openslop-moss-install-", dir=str(model_dir.parent)))
    try:
        poc.validate_download_plan()
        inventory = poc.verify_remote_inventory()
        poc.download_models(staging, inventory)
        source = poc.prepare_patched_source(staging)
        staged_models = staging / "models"
        staged_source = staging / "source"
        os.replace(staged_models, model_dir)
        os.replace(staged_source, source_dir)
        manifest = {
            "status": "complete",
            "license": LICENSE,
            "sourceRepository": poc.SOURCE_REPOSITORY,
            "sourceCommit": poc.SOURCE_COMMIT,
            "ttsRevision": poc.MODEL_DOWNLOADS[0]["revision"],
            "codecRevision": poc.MODEL_DOWNLOADS[10]["revision"],
            "files": len(poc.MODEL_DOWNLOADS),
            "source": source,
        }
        _atomic_json(model_dir / ".openslop-moss-complete.json", manifest)
        _atomic_json(
            source_dir / ".openslop-moss-source-complete.json",
            {
                "status": "complete",
                "license": LICENSE,
                "sourceRepository": poc.SOURCE_REPOSITORY,
                "sourceCommit": poc.SOURCE_COMMIT,
                "patch": "reference-audio loader only",
            },
        )
        return manifest
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Explicit, pinned MOSS runtime installer")
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--source-dir", required=True)
    parser.add_argument("--accept-license", required=True)
    args = parser.parse_args()
    result = install(
        _absolute(args.model_dir, "--model-dir"),
        _absolute(args.source_dir, "--source-dir"),
        args.accept_license,
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
