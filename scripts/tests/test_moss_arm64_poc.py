import re
import unittest

from scripts.moss_arm64_poc import (
    MAX_MODEL_DOWNLOAD_BYTES,
    MODEL_DOWNLOADS,
    SOURCE_COMMIT,
    patch_upstream_runtime,
    required_download_bytes,
    validate_download_plan,
)


class MossArm64PocTests(unittest.TestCase):
    def test_download_plan_is_pinned_and_within_one_gibibyte(self):
        validate_download_plan()
        self.assertEqual(required_download_bytes(), 763_191_513)
        self.assertLessEqual(required_download_bytes(), MAX_MODEL_DOWNLOAD_BYTES)
        self.assertRegex(SOURCE_COMMIT, r"^[0-9a-f]{40}$")
        for item in MODEL_DOWNLOADS:
            self.assertRegex(item["revision"], r"^[0-9a-f]{40}$")
            self.assertGreater(item["size"], 0)

    def test_upstream_patch_removes_only_torch_audio_preprocessing_dependency(self):
        source = """\
import numpy as np
import torch
import torchaudio

class OnnxTtsRuntime:
    def _load_reference_audio(self, reference_audio_path):
        waveform, sample_rate = torchaudio.load(str(reference_audio_path))
        waveform = waveform.to(torch.float32)
        target_sample_rate = int(self.codec_meta[\"codec_config\"][\"sample_rate\"])
        target_channels = int(self.codec_meta[\"codec_config\"][\"channels\"])
        if sample_rate != target_sample_rate:
            waveform = torchaudio.functional.resample(waveform, sample_rate, target_sample_rate)
        return waveform.unsqueeze(0).detach().cpu().numpy().astype(np.float32, copy=False)

    def encode_reference_audio(self, reference_audio_path):
        return []
"""
        patched = patch_upstream_runtime(source)
        self.assertNotIn("import torch", patched)
        self.assertNotIn("import torchaudio", patched)
        self.assertIn("from moss_arm64_audio import load_reference_audio", patched)
        self.assertIn("return load_reference_audio(", patched)
        self.assertEqual(len(re.findall(r"def _load_reference_audio", patched)), 1)

    def test_patch_rejects_unrecognized_upstream_source(self):
        with self.assertRaisesRegex(RuntimeError, "patch marker"):
            patch_upstream_runtime("import torch\nimport torchaudio\n")


if __name__ == "__main__":
    unittest.main()

