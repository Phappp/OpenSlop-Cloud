import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.moss_tts_quality_poc import (
    QUALITY_MAX_NEW_FRAMES,
    classify_generation,
    quality_cases,
    summarize_waveform,
)


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
QUALITY_SCRIPT = REPOSITORY_ROOT / "scripts" / "moss_tts_quality_poc.py"


class MossTtsQualityPocTests(unittest.TestCase):
    def test_quality_entrypoint_matches_ci_invocation_from_repository_root(self):
        environment = os.environ.copy()
        environment["PYTHONDONTWRITEBYTECODE"] = "1"
        completed = subprocess.run(
            [sys.executable, "scripts/moss_tts_quality_poc.py", "--help"],
            cwd=REPOSITORY_ROOT,
            env=environment,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertIn("--work-dir", completed.stdout)

    def test_quality_entrypoint_works_from_a_different_working_directory(self):
        environment = os.environ.copy()
        environment["PYTHONDONTWRITEBYTECODE"] = "1"
        with tempfile.TemporaryDirectory() as temporary_directory:
            completed = subprocess.run(
                [sys.executable, str(QUALITY_SCRIPT), "--help"],
                cwd=temporary_directory,
                env=environment,
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertIn("--artifact-dir", completed.stdout)

    def test_quality_budget_is_longer_than_the_previous_probe(self):
        self.assertGreater(QUALITY_MAX_NEW_FRAMES, 48)

    def test_generation_status_distinguishes_frame_limit_from_eos(self):
        self.assertEqual(
            classify_generation([48], 48),
            {
                "eosDetected": False,
                "generationHitFrameLimit": True,
                "status": "frame_limit",
            },
        )
        self.assertEqual(
            classify_generation([120, 94], 375),
            {
                "eosDetected": True,
                "generationHitFrameLimit": False,
                "status": "eos",
            },
        )

    def test_waveform_metrics_are_deterministic(self):
        self.assertEqual(
            summarize_waveform([0.0, 0.0, 0.25, -1.0, 1.0], threshold=1e-4),
            {
                "sampleCount": 5,
                "silenceRatio": 0.4,
                "clippingRatio": 0.4,
                "peak": 1.0,
                "nonSilent": True,
            },
        )

    def test_quality_matrix_covers_languages_lengths_and_voices(self):
        cases = quality_cases()
        self.assertEqual(
            {case["language"] for case in cases},
            {"Polish", "English", "German", "Swedish", "Danish", "Spanish"},
        )
        self.assertIn("pl-long", {case["id"] for case in cases})
        self.assertTrue({"Ava", "Adam"}.issubset({case["voice"] for case in cases}))
        self.assertTrue({"short", "medium", "long"}.issubset({case["length"] for case in cases}))


if __name__ == "__main__":
    unittest.main()
