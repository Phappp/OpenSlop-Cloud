#!/usr/bin/env python3
"""Crop a generated 3x4 atlas into independently usable 16:9 reference images."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--project-id", required=True)
    parser.add_argument("--label", default="imagegen-atlas")
    parser.add_argument("--rows", type=int, default=4)
    parser.add_argument("--cols", type=int, default=3)
    parser.add_argument("--gutter", type=int, default=6)
    args = parser.parse_args()

    source = args.input.resolve()
    image = Image.open(source).convert("RGB")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    crops_dir = args.output_dir / "crops"
    crops_dir.mkdir(parents=True, exist_ok=True)

    cell_w = image.width / args.cols
    cell_h = image.height / args.rows
    manifest = {
        "version": 1,
        "project_id": args.project_id,
        "generator": "imagegen-atlas-cropper",
        "model_calls": 1,
        "model": "Codex ImageGen",
        "grid": [args.rows, args.cols],
        "panels_per_sheet": args.rows * args.cols,
        "source_count": args.rows * args.cols,
        "source_atlas": {"path": str(source), "sha256": sha256(source), "width": image.width, "height": image.height},
        "sheets": [{"sheet_id": args.label, "path": str(source), "width": image.width, "height": image.height}],
        "panels": [],
    }
    for index in range(args.rows * args.cols):
        row, col = divmod(index, args.cols)
        left = round(col * cell_w) + args.gutter
        top = round(row * cell_h) + args.gutter
        right = round((col + 1) * cell_w) - args.gutter
        bottom = round((row + 1) * cell_h) - args.gutter
        crop = image.crop((left, top, right, bottom))
        crop_path = crops_dir / f"panel-{index + 1:03d}.png"
        crop.save(crop_path, format="PNG", optimize=True)
        manifest["panels"].append({
            "panel_id": f"panel-{index + 1:03d}",
            "sheet_id": args.label,
            "panel_index": index + 1,
            "crop_path": str(crop_path.resolve()),
            "crop": {"left": left, "top": top, "width": right - left, "height": bottom - top},
            "output_sha256": sha256(crop_path),
        })

    manifest_path = args.output_dir / "crop-manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"status": "PASS", "manifest": str(manifest_path), "panels": len(manifest["panels"])}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
