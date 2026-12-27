#!/usr/bin/env python3
"""Validate a reusable story-production manifest without network or model calls."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


REQUIRED = {
    "scene_id",
    "order",
    "narration",
    "visual",
    "shot_type",
    "visible_subjects",
    "references",
    "environment_anchor",
    "props",
    "action",
    "weather",
    "lighting",
    "continuity",
    "negative",
}
SCENE_CORE_REQUIRED = REQUIRED - {"visual", "shot_type"}
SHOT_TYPES = {
    "establishing",
    "environment",
    "prop_insert",
    "prop_interaction",
    "character_action",
    "two_shot",
    "transition",
    "hand_insert",
    "object_insert",
    "pov",
}
REFERENCE_ROLES = {"character", "environment", "prop", "style", "background"}


def load_manifest(path: Path) -> dict:
    value = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(value, list):
        return {"scenes": value}
    if not isinstance(value, dict) or not isinstance(value.get("scenes"), list):
        raise ValueError("manifest must be an object with a scenes array or a scene array")
    return value


def validate(manifest: dict) -> tuple[list[str], list[str], dict[str, int]]:
    errors: list[str] = []
    warnings: list[str] = []
    counts: dict[str, int] = {}
    scenes = manifest["scenes"]
    if not scenes:
        errors.append("scenes must not be empty")
    if manifest.get("allow_generated_text", False):
        warnings.append("allow_generated_text is true; verify this is intentional")
    generation = manifest.get("generation", {})
    if generation:
        if generation.get("mode") not in {"single", "contact-sheet"}:
            errors.append("generation.mode must be single or contact-sheet")
        if generation.get("mode") == "contact-sheet":
            if generation.get("panels_per_sheet") != 12:
                errors.append("contact-sheet mode requires panels_per_sheet=12")
            if generation.get("sheet_grid") != [3, 4]:
                errors.append("contact-sheet mode requires sheet_grid=[3,4]")
            if generation.get("crop_after_generation") is not True:
                errors.append("contact-sheet mode requires crop_after_generation=true")
    voice_policy = manifest.get("voice_policy")
    if voice_policy:
        if not voice_policy.get("language"):
            errors.append("voice_policy.language must be explicit")
        if not voice_policy.get("voice_id"):
            errors.append("voice_policy.voice_id must be explicit")

    seen: set[str] = set()
    orders: list[int] = []
    for index, scene in enumerate(scenes, start=1):
        prefix = f"scene[{index}]"
        if not isinstance(scene, dict):
            errors.append(f"{prefix} must be an object")
            continue
        has_shots = isinstance(scene.get("shots"), list)
        required = SCENE_CORE_REQUIRED if has_shots else REQUIRED
        missing = required - scene.keys()
        errors.extend(f"{prefix} missing {key}" for key in sorted(missing))
        scene_id = scene.get("scene_id")
        if not isinstance(scene_id, str) or not scene_id:
            errors.append(f"{prefix}.scene_id must be a non-empty string")
        elif scene_id in seen:
            errors.append(f"duplicate scene_id: {scene_id}")
        else:
            seen.add(scene_id)
        order = scene.get("order")
        if not isinstance(order, int):
            errors.append(f"{prefix}.order must be an integer")
        else:
            orders.append(order)
        shot_type = scene.get("shot_type")
        if shot_type not in SHOT_TYPES:
            errors.append(f"{prefix}.shot_type is not supported: {shot_type!r}")
        else:
            counts[shot_type] = counts.get(shot_type, 0) + 1
        subjects = scene.get("visible_subjects")
        if not isinstance(subjects, list):
            errors.append(f"{prefix}.visible_subjects must be an array")
            subjects = []
        references = scene.get("references")
        if not isinstance(references, list):
            errors.append(f"{prefix}.references must be an array")
            references = []
        for ref_index, ref in enumerate(references, start=1):
            if not isinstance(ref, dict) or not ref.get("asset_id"):
                errors.append(f"{prefix}.references[{ref_index}] needs asset_id")
            elif ref.get("role") not in REFERENCE_ROLES:
                errors.append(f"{prefix}.references[{ref_index}] has invalid role")
        props = scene.get("props")
        if not isinstance(props, list):
            errors.append(f"{prefix}.props must be an array")
            props = []
        contact = scene.get("contact", [])
        if not isinstance(contact, list):
            errors.append(f"{prefix}.contact must be an array")
            contact = []
        if shot_type == "two_shot" and len(subjects) < 2:
            errors.append(f"{prefix} two_shot needs at least two visible subjects")
        if shot_type == "prop_interaction" and (not props or not contact):
            errors.append(f"{prefix} prop_interaction needs props and contact")
        if shot_type == "prop_insert" and "protagonist" in subjects and not contact:
            warnings.append(f"{prefix} prop_insert includes protagonist without explicit contact")
        if not scene.get("environment_anchor"):
            errors.append(f"{prefix}.environment_anchor must be explicit")
        if not isinstance(scene.get("continuity"), dict):
            errors.append(f"{prefix}.continuity must be an object")

        if has_shots:
            shots = scene["shots"]
            if not 1 <= len(shots) <= 2:
                errors.append(f"{prefix}.shots must contain one or two shots")
            scene_voice = scene.get("voice", {})
            if scene_voice and not isinstance(scene_voice, dict):
                errors.append(f"{prefix}.voice must be an object")
            if scene_voice and voice_policy and scene_voice.get("voice_id") not in {None, voice_policy.get("voice_id")}:
                errors.append(f"{prefix}.voice_id conflicts with voice_policy.voice_id")
            shot_ids: set[str] = set()
            for shot_index, shot in enumerate(shots, start=1):
                shot_prefix = f"{prefix}.shots[{shot_index}]"
                if not isinstance(shot, dict):
                    errors.append(f"{shot_prefix} must be an object")
                    continue
                shot_required = {"shot_id", "visual", "shot_type", "visible_subjects", "references", "environment_anchor", "props", "action", "contact", "weather", "lighting", "continuity", "negative"}
                errors.extend(f"{shot_prefix} missing {key}" for key in sorted(shot_required - shot.keys()))
                shot_id = shot.get("shot_id")
                if not isinstance(shot_id, str) or not shot_id:
                    errors.append(f"{shot_prefix}.shot_id must be a non-empty string")
                elif shot_id in shot_ids:
                    errors.append(f"duplicate shot_id in {scene.get('scene_id')}: {shot_id}")
                else:
                    shot_ids.add(shot_id)
                shot_type_value = shot.get("shot_type")
                if shot_type_value not in SHOT_TYPES:
                    errors.append(f"{shot_prefix}.shot_type is not supported: {shot_type_value!r}")
                else:
                    counts[shot_type_value] = counts.get(shot_type_value, 0) + 1
                shot_subjects = shot.get("visible_subjects") if isinstance(shot.get("visible_subjects"), list) else []
                shot_props = shot.get("props") if isinstance(shot.get("props"), list) else []
                shot_contact = shot.get("contact") if isinstance(shot.get("contact"), list) else []
                if shot_type_value == "two_shot" and len(shot_subjects) < 2:
                    errors.append(f"{shot_prefix} two_shot needs at least two visible subjects")
                if shot_type_value in {"prop_interaction", "hand_insert"} and (not shot_props or not shot_contact):
                    errors.append(f"{shot_prefix} interaction shot needs props and contact")
                if shot_type_value == "prop_insert" and "protagonist" in shot_subjects and not shot_contact:
                    warnings.append(f"{shot_prefix} prop_insert includes protagonist without explicit contact")
                if not shot.get("environment_anchor"):
                    errors.append(f"{shot_prefix}.environment_anchor must be explicit")
                if not isinstance(shot.get("continuity"), dict):
                    errors.append(f"{shot_prefix}.continuity must be an object")
                crop_mode = shot.get("crop_mode")
                if crop_mode and crop_mode not in {"full_body", "medium", "three_quarter", "close_up", "hand_only", "object_insert", "pov", "environment_only"}:
                    errors.append(f"{shot_prefix}.crop_mode is not supported: {crop_mode!r}")

    if orders and orders != list(range(1, len(scenes) + 1)):
        errors.append("scene order must be contiguous starting at 1")
    return errors, warnings, counts


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    try:
        manifest = load_manifest(args.manifest)
        errors, warnings, counts = validate(manifest)
    except Exception as exc:  # deterministic CLI error, no traceback needed
        print(json.dumps({"status": "FAIL", "errors": [str(exc)], "warnings": []}, ensure_ascii=False))
        return 1
    result = {
        "status": "PASS" if not errors else "FAIL",
        "scene_count": len(manifest.get("scenes", [])),
        "shot_type_counts": counts,
        "errors": errors,
        "warnings": warnings,
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
