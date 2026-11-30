import unittest

from scripts.moss_tts_quality_poc import (
    QUALITY_MAX_NEW_FRAMES,
    classify_generation,
    quality_cases,
    summarize_waveform,
)


class MossTtsQualityPocTests(unittest.TestCase):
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
