import { useGenerationQueue } from "@/lib/generation/generation-queue-provider";
import { useElementGeneration } from "../element-generation-context";
import type { ReactNode } from "react";
import type { ResultKind, VisualKind } from "@/lib/canvas/types";
import { getPrimaryUrl } from "@/lib/connectors/asset-url";
import { AudioResultPreview } from "./audio-result-preview";
import { MediaResult } from "./results";
import type { ElementPreviewProps } from "./status";

type ElementPreview = (props: ElementPreviewProps) => ReactNode;

function renderMedia(
	{ result, ...state }: ElementPreviewProps,
	outputKind: VisualKind,
) {
	return (
		<MediaResult
			{...state}
			url={getPrimaryUrl(result, outputKind)}
			outputKind={outputKind}
		/>
	);
}

function SceneReview({ props }: { props: ElementPreviewProps }) {
	const { element } = useElementGeneration();
	const queue = useGenerationQueue();
	const decide = (visualReview: "approved" | "rejected") =>
		queue.reviseResult(element, (current) =>
			current.imageUrl === props.result?.imageUrl
				? { ...current, visualReview }
				: current,
		);
	const state = props.result?.visualReview;
	return (
		<div className="flex flex-col gap-1" contentEditable={false}>
			{renderMedia(props, "image")}
			<div className="flex items-center gap-2 text-xs">
				<span className="flex-1">
					{state === "approved"
						? "Đã duyệt"
						: state === "rejected"
							? "QC lỗi · cần tạo lại"
							: "Kiểm tra nhân vật, tỷ lệ, phối cảnh và bối cảnh"}
				</span>
				{state !== "approved" && (
					<button
						type="button"
						disabled={props.status !== "idle"}
						className="rounded border px-2 py-1"
						onClick={() => decide("approved")}
					>
						Duyệt
					</button>
				)}
				{state !== "rejected" && (
					<button
						type="button"
						disabled={props.status !== "idle"}
						className="rounded border px-2 py-1"
						onClick={() => decide("rejected")}
					>
						Loại
					</button>
				)}
			</div>
		</div>
	);
}
function ImageResultPreview(props: ElementPreviewProps) {
	return props.result?.visualReview ? (
		<SceneReview props={props} />
	) : (
		renderMedia(props, "image")
	);
}

function VideoResultPreview(props: ElementPreviewProps) {
	return renderMedia(props, "video");
}

/** How generated output of each kind renders. */
export const PREVIEWS_BY_KIND: Record<ResultKind, ElementPreview> = {
	audio: AudioResultPreview,
	image: ImageResultPreview,
	video: VideoResultPreview,
};
