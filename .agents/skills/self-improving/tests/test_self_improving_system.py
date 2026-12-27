from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"


class SelfImprovingSystemTests(unittest.TestCase):
    def test_validator_passes_seeded_store(self) -> None:
        result = subprocess.run([sys.executable, str(SCRIPTS / "validate_system.py")], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_lesson_selection_is_relevant(self) -> None:
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / "select_lessons.py"), "--query", "ComfyUI workflow 400", "--json"],
            capture_output=True,
            text=True,
            check=True,
        )
        selected = json.loads(result.stdout)
        self.assertTrue(selected)
        self.assertEqual(selected[0]["id"], "vastai-comfyui-400-preflight")

    def test_start_and_finish_run(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            run_id = "test-run"
            start = subprocess.run(
                [sys.executable, str(SCRIPTS / "start_run.py"), "--task", "test task", "--query", "audio transitions", "--run-id", run_id],
                capture_output=True,
                text=True,
                check=True,
            )
            # start_run writes to the real skill store by design; remove the test artifact after reading it.
            path = Path(start.stdout.strip())
            try:
                self.assertTrue(path.is_file())
                finish = subprocess.run(
                    [sys.executable, str(SCRIPTS / "finish_run.py"), "--run", str(path.relative_to(Path.cwd())), "--status", "completed", "--outcome", "test passed", "--quality", '{"correctness":5}'],
                    capture_output=True,
                    text=True,
                    check=True,
                )
                self.assertIn("test-run.json", finish.stdout)
                self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["status"], "completed")
            finally:
                path.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main()
