import assert from "node:assert/strict";
import { test } from "node:test";
import {
	imageVideoArgs,
	parseFrameRate,
	validateProbe,
	videoArgs,
} from "../arm64-media-smoke.mjs";

test("parses the bounded 24 fps contract", () => {
	assert.equal(parseFrameRate("24/1"), 24);
	assert.equal(parseFrameRate("30000/1001") > 29.9, true);
	assert.equal(parseFrameRate("bad"), null);
});

test("validates H.264/AAC and image-to-video probe metadata", () => {
	const probe = {
		streams: [
			{
				codec_type: "video",
				codec_name: "h264",
				width: 320,
				height: 180,
				r_frame_rate: "24/1",
			},
			{ codec_type: "audio", codec_name: "aac" },
		],
		format: { duration: "1.5" },
	};
	assert.equal(validateProbe(probe, { audio: true }).fps, 24);
	assert.equal(
		validateProbe({
			...probe,
			streams: [probe.streams[0]],
			format: { duration: "1" },
		}).audio,
		false,
	);
	assert.throws(
		() =>
			validateProbe({
				...probe,
				streams: [{ ...probe.streams[0], codec_name: "vp9" }],
				format: { duration: "1" },
			}),
		/H\.264/,
	);
});

test("uses explicit non-shell ffmpeg fixture arguments", () => {
	assert.equal(
		videoArgs({ color: "0x123456", output: "out.mp4" }).includes("libx264"),
		true,
	);
	assert.equal(
		imageVideoArgs({ input: "fixture.png", output: "out.mp4" }).includes(
			"-loop",
		),
		true,
	);
});
