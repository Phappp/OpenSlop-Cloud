import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.security_scan import ScannerError, scan_files, scan_repository


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
SCANNER_SCRIPT = REPOSITORY_ROOT / "scripts" / "security_scan.py"


class SecurityScannerTests(unittest.TestCase):
    def test_clean_tracked_source_passes(self):
        findings = scan_repository(REPOSITORY_ROOT)
        self.assertEqual(findings, [])

    def test_synthetic_credentials_are_detected_without_exposing_values(self):
        key_assignment = "OPENAI_API_KEY" + "="
        service_assignment = "SUPABASE_SERVICE_ROLE_KEY" + "="
        blob_assignment = "BLOB_READ_WRITE_TOKEN" + "="
        private_key_header = "-----BEGIN " + "RSA PRIVATE KEY-----"
        plain_private_key_marker = "BEGIN " + "EC PRIVATE KEY"
        synthetic_values = {
            "openai": "synthetic-openai-value",
            "service": "synthetic-service-value",
            "blob": "synthetic-blob-value",
        }
        content = "\n".join(
            [
                key_assignment + synthetic_values["openai"],
                service_assignment + synthetic_values["service"],
                blob_assignment + synthetic_values["blob"],
                private_key_header,
                plain_private_key_marker,
            ]
        )
        with tempfile.TemporaryDirectory() as temporary_directory:
            path = Path(temporary_directory) / "synthetic-secret.txt"
            path.write_text(content, encoding="utf-8")
            findings = scan_files([path])
        labels = {finding["pattern"] for finding in findings}
        self.assertEqual(
            labels,
            {
                "OPENAI_API_KEY assignment",
                "SUPABASE_SERVICE_ROLE_KEY assignment",
                "BLOB_READ_WRITE_TOKEN assignment",
                "PEM private-key header",
            },
        )
        rendered = repr(findings)
        for value in synthetic_values.values():
            self.assertNotIn(value, rendered)

    def test_missing_file_is_a_scanner_error(self):
        with self.assertRaises(ScannerError):
            scan_files([REPOSITORY_ROOT / "scripts" / "does-not-exist.txt"])

    def test_cli_returns_findings_without_printing_secret_values(self):
        key_assignment = "OPENAI_API_KEY" + "="
        synthetic_value = "synthetic-cli-value"
        with tempfile.TemporaryDirectory() as temporary_directory:
            path = Path(temporary_directory) / "synthetic-secret.txt"
            path.write_text(key_assignment + synthetic_value, encoding="utf-8")
            completed = subprocess.run(
                [sys.executable, str(SCANNER_SCRIPT), "--paths", str(path)],
                cwd=REPOSITORY_ROOT,
                env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(completed.returncode, 1)
        self.assertNotIn(synthetic_value, completed.stdout + completed.stderr)
        self.assertIn("OPENAI_API_KEY assignment", completed.stdout)

    def test_cli_distinguishes_scanner_errors_from_clean_results(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            missing_path = Path(temporary_directory) / "missing-source.txt"
            completed = subprocess.run(
                [sys.executable, str(SCANNER_SCRIPT), "--paths", str(missing_path)],
                cwd=REPOSITORY_ROOT,
                env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(completed.returncode, 2)
        self.assertIn("SECURITY_SCAN_ERROR", completed.stderr)


if __name__ == "__main__":
    unittest.main()
