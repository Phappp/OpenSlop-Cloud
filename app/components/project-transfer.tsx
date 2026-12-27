"use client";

import { useRef, type ChangeEvent } from "react";
import { toast } from "sonner";
import { Download, Upload } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { useSlateStatic } from "slate-react";
import { useProject } from "@/lib/project/use-project";
import { useGenerationQueue } from "@/lib/generation/generation-queue-provider";
import { applyScriptToEditor } from "@/lib/project/apply-script";
import {
	createPortableProject,
	parsePortableProject,
	storyScript,
} from "@/lib/project/portable";
import { toastError } from "@/lib/toast-error";

function downloadJson(filename: string, value: unknown): void {
	const blob = new Blob([JSON.stringify(value, null, 2)], {
		type: "application/json",
	});
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	URL.revokeObjectURL(url);
}

export function ProjectTransfer() {
	const inputRef = useRef<HTMLInputElement>(null);
	const editor = useSlateStatic();
	const projectName = useProject((state) => state.title.trim() || "Untitled");
	const queue = useGenerationQueue();

	function exportProject() {
		try {
			const portable = createPortableProject(editor.children);
			downloadJson(
				`${projectName.replace(/[^\p{L}\p{N}]+/gu, "-") || "openslop-story"}.openslop.json`,
				portable,
			);
			toast.success("Story exported");
		} catch (error) {
			toastError(error, "Export failed");
		}
	}

	async function importProject(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		try {
			if (queue.isBusy())
				throw new Error("Stop active generation before importing a story");
			const payload = parsePortableProject(JSON.parse(await file.text()));
			const script = storyScript(payload, editor.children);
			if (queue.isBusy()) throw new Error("Generation is active");
			if (
				!window.confirm(
					"Replace scenes with " +
						payload.length +
						" imported scenes? Other scene content will be removed. Project assets are kept.",
				)
			)
				return;
			applyScriptToEditor(editor, script);
			toast.success("Imported " + payload.length + " scenes");
		} catch (error) {
			toastError(error, "Import failed");
		}
	}

	return (
		<>
			<input
				ref={inputRef}
				type="file"
				accept="application/json,.openslop.json"
				className="hidden"
				onChange={importProject}
			/>
			<Button
				type="button"
				variant="panel"
				size="sm"
				tooltip="Import image prompts and voice lines"
				onClick={() => inputRef.current?.click()}
			>
				<Upload />
				<span className="hidden lg:inline">Import</span>
			</Button>
			<Button
				type="button"
				variant="panel"
				size="sm"
				tooltip="Export image prompts and voice lines"
				onClick={exportProject}
			>
				<Download />
				<span className="hidden lg:inline">Export story</span>
			</Button>
		</>
	);
}
