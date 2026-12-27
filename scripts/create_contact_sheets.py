#!/usr/bin/env python3
"""Assemble existing local stills into 3x4 sheets and deterministic crops.

This is intentionally a compositor, not an image generator. It never calls a
model or a network service. Every output panel keeps the SHA-256 of its source
and the exact crop rectangle used to create it.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageOps


PANEL_W = 384
PANEL_H = 216
GUTTER = 8
COLS = 4
ROWS = 3
PANELS_PER_SHEET = COLS * ROWS


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def panel_box(index: int) -> tuple[int, int, int, int]:
    row, col = divmod(index, COLS)
    left = GUTTER + col * (PANEL_W + GUTTER)
    top = GUTTER + row * (PANEL_H + GUTTER)
    return left, top, left + PANEL_W, top + PANEL_H


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-dir", type=Path, required=True)
    parser.add_argument("--pattern", default="*.png")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--project-id", required=True)
    parser.add_argument("--scene-start", type=int, default=1)
    parser.add_argument("--max-sources", type=int, default=12)
    parser.add_argument("--label", default="local-contact-sheet")
    args = parser.parse_args()

    sources = sorted(args.input_dir.glob(args.pattern))[: args.max_sources]
    if not sources:
        raise SystemExit("No source images matched")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    crops_dir = args.output_dir / "crops"
    crops_dir.mkdir(parents=True, exist_ok=True)
    sheet_width = GUTTER + COLS * (PANEL_W + GUTTER)
    sheet_height = GUTTER + ROWS * (PANEL_H + GUTTER)
    manifest: dict = {
        "version": 1,
        "project_id": args.project_id,
        "generator": "local-compositor",
        "model_calls": 0,
        "grid": [ROWS, COLS],
        "panels_per_sheet": PANELS_PER_SHEET,
        "source_count": len(sources),
        "sheets": [],
        "panels": [],
    }

    for sheet_number in range((len(sources) + PANELS_PER_SHEET - 1) // PANELS_PER_SHEET):
        batch = sources[sheet_number * PANELS_PER_SHEET : (sheet_number + 1) * PANELS_PER_SHEET]
        sheet_id = f"{args.label}-{sheet_number + 1:03d}"
        sheet = Image.new("RGB", (sheet_width, sheet_height), (244, 242, 237))
        sheet_path = args.output_dir / f"{sheet_id}.png"
        sheet_panels = []
        for local_index, source in enumerate(batch):
            panel_index = sheet_number * PANELS_PER_SHEET + local_index
            rendered = ImageOps.fit(
                Image.open(source).convert("RGB"),
                (PANEL_W, PANEL_H),
                method=Image.Resampling.LANCZOS,
                centering=(0.5, 0.5),
            )
            box = panel_box(local_index)
            sheet.paste(rendered, box[:2])
            crop_path = crops_dir / f"panel-{panel_index + 1:03d}.png"
            rendered.save(crop_path, format="PNG", optimize=True)
            scene_order = args.scene_start + panel_index
            panel = {
                "panel_id": f"panel-{panel_index + 1:03d}",
                "sheet_id": sheet_id,
                "panel_index": panel_index + 1,
                "scene_order": scene_order,
                "shot_id": f"scene-{scene_order:03d}-A",
                "source_path": str(source.resolve()),
                "source_sha256": sha256(source),
                "crop_path": str(crop_path.resolve()),
                "crop": {"left": 0, "top": 0, "width": PANEL_W, "height": PANEL_H},
                "sheet_box": {"left": box[0], "top": box[1], "width": PANEL_W, "height": PANEL_H},
                "output_sha256": sha256(crop_path),
            }
            manifest["panels"].append(panel)
            sheet_panels.append(panel["panel_id"])
        sheet.save(sheet_path, format="PNG", optimize=True)
        manifest["sheets"].append({
            "sheet_id": sheet_id,
            "path": str(sheet_path.resolve()),
            "width": sheet_width,
            "height": sheet_height,
            "panel_ids": sheet_panels,
            "sha256": sha256(sheet_path),
        })

    manifest_path = args.output_dir / "crop-manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "status": "PASS",
        "model_calls": 0,
        "sources": len(sources),
        "sheets": len(manifest["sheets"]),
        "panels": len(manifest["panels"]),
        "manifest": str(manifest_path.resolve()),
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
