import assert from "node:assert/strict";
import { test } from "node:test";
import { validateRemotionProbe } from "../arm64-remotion-smoke.mjs";

test("validates the bounded 720p Remotion contract", () => {
	assert.deepEqual(
		validateRemotionProbe({
			streams: [
				{
					codec_type: "video",
					codec_name: "h264",
					width: 1280,
					height: 720,
					avg_frame_rate: "24/1",
				},
			],
			format: { duration: "3.0" },
		}),
		{ width: 1280, height: 720, fps: 24, duration: 3, codec: "h264" },
	);
	assert.throws(
		() =>
			validateRemotionProbe({
				streams: [
					{
						codec_type: "video",
						codec_name: "h264",
						width: 640,
						height: 360,
						avg_frame_rate: "24/1",
					},
				],
				format: { duration: "3.0" },
			}),
		/expected 1280x720/,
	);
});
