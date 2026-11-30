from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path
from typing import Iterable


class ScannerError(RuntimeError):
    """Raised when the source scanner cannot establish a trustworthy result."""


_ASSIGNMENT_MARKERS = (
    ("OPENAI_API_KEY assignment", ("OPENAI_API_KEY", "=")),
    ("SUPABASE_SERVICE_ROLE_KEY assignment", ("SUPABASE_SERVICE_ROLE_KEY", "=")),
    ("BLOB_READ_WRITE_TOKEN assignment", ("BLOB_READ_WRITE_TOKEN", "=")),
)
_PEM_KEY_TYPES = ("RSA", "OPENSSH", "EC")
_WORKFLOW_PATH = ".github/workflows/openslop-cloud-phase-03-7-tts.yml"


def _is_relevant_source(relative_path: str) -> bool:
    normalized = relative_path.replace("\\", "/")
    if normalized.endswith(".lock"):
        return False
    return normalized.startswith("lib/") or normalized.startswith("scripts/") or normalized == _WORKFLOW_PATH


def tracked_source_files(root: Path) -> list[Path]:
    root = root.resolve()
    try:
        completed = subprocess.run(
            ["git", "-C", str(root), "ls-files", "-z"],
            capture_output=True,
            check=False,
        )
    except OSError as exc:
        raise ScannerError("unable to execute git ls-files") from exc
    if completed.returncode != 0:
        detail = completed.stderr.decode("utf-8", errors="replace").strip()
        raise ScannerError(f"git ls-files failed with exit code {completed.returncode}: {detail}")
    try:
        tracked_paths = completed.stdout.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ScannerError("git ls-files returned a non-UTF-8 path") from exc

    files: list[Path] = []
    for relative in tracked_paths.split("\0"):
        if not relative or not _is_relevant_source(relative):
            continue
        candidate = (root / relative).resolve()
        if not candidate.is_relative_to(root):
            raise ScannerError(f"tracked source path escapes repository root: {relative}")
        if not candidate.is_file():
            raise ScannerError(f"tracked source file is missing: {relative}")
        files.append(candidate)
    return files


def _read_text(path: Path) -> str:
    try:
        content = path.read_bytes()
    except OSError as exc:
        raise ScannerError(f"cannot read source file: {path}") from exc
    try:
        return content.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ScannerError(f"source file is not valid UTF-8: {path}") from exc


def _line_matches(line: str) -> list[str]:
    matches = [
        label
        for label, (prefix, suffix) in _ASSIGNMENT_MARKERS
        if prefix + suffix in line
    ]
    if any(("BEGIN " + key_type + " PRIVATE KEY") in line for key_type in _PEM_KEY_TYPES):
        matches.append("PEM private-key header")
    return matches


def scan_files(paths: Iterable[Path]) -> list[dict[str, int | str]]:
    findings: list[dict[str, int | str]] = []
    for raw_path in paths:
        path = Path(raw_path)
        if not path.is_file():
            raise ScannerError(f"scan target is not a regular file: {path}")
        for line_number, line in enumerate(_read_text(path).splitlines(), start=1):
            for pattern in _line_matches(line):
                findings.append(
                    {
                        "path": str(path),
                        "line": line_number,
                        "pattern": pattern,
                    }
                )
    return findings


def scan_repository(root: Path) -> list[dict[str, int | str]]:
    return scan_files(tracked_source_files(root))


def main() -> int:
    parser = argparse.ArgumentParser(description="Fail-closed tracked-source secret-pattern scanner")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--paths", nargs="+", type=Path)
    args = parser.parse_args()
    try:
        files = [Path(path) for path in args.paths] if args.paths else tracked_source_files(args.root)
        findings = scan_files(files)
    except ScannerError as exc:
        print(f"SECURITY_SCAN_ERROR: {exc}", file=sys.stderr)
        return 2

    if findings:
        for finding in findings:
            print(
                f"SECRET_MATCH {finding['path']}:{finding['line']} pattern={finding['pattern']}"
            )
        return 1
    print(f"SECURITY_SCAN_PASS files={len(files)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
