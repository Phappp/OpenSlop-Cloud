import { statSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

export const VoiceCloneProfileIdSchema = z
	.string()
	.regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/, "Invalid voice clone profile id");

export type VoiceCloneProfileId = z.infer<typeof VoiceCloneProfileIdSchema>;

export const VoiceCloneAudioKindSchema = z.enum(["reference", "preview"]);
export type VoiceCloneAudioKind = z.infer<typeof VoiceCloneAudioKindSchema>;

export type VoiceCloneFileInfo = {
	name: string;
	available: boolean;
	bytes?: number;
	updatedAt?: string;
};

export type VoiceCloneProfile = {
	id: VoiceCloneProfileId;
	name: string;
	language: "vi" | "en" | "unknown";
	folderPath: string;
	reference: VoiceCloneFileInfo;
	preview: VoiceCloneFileInfo;
	prompt: VoiceCloneFileInfo;
};

export function voiceCloneRoot(): string {
	return (
		process.env.OPENSLOP_OMNIVOICE_VOICE_CLONE_DIR?.trim() ||
		path.join(
			process.env.LOCALAPPDATA ?? os.homedir(),
			"OpenSlop",
			"voice-clones",
		)
	);
}

export function resolveVoiceClonePromptPath(profileId: string): string {
	const id = VoiceCloneProfileIdSchema.parse(profileId);
	return path.join(voiceCloneRoot(), id, "voice_clone_prompt.pt");
}

export function resolveVoiceCloneDirectory(profileId: string): string {
	const id = VoiceCloneProfileIdSchema.parse(profileId);
	return path.join(voiceCloneRoot(), id);
}

export function voiceCloneAudioCandidates(
	profileId: string,
	kind: VoiceCloneAudioKind,
): string[] {
	const directory = resolveVoiceCloneDirectory(profileId);
	return kind === "reference"
		? [path.join(directory, "reference.wav")]
		: [
				path.join(directory, "worker-preview.wav"),
				path.join(directory, "preview.wav"),
			];
}

export function voiceCloneProfileAvailable(profileId: string): boolean {
	try {
		const file = statSync(resolveVoiceClonePromptPath(profileId));
		return file.isFile() && file.size > 0;
	} catch {
		return false;
	}
}

const displayName = (profileId: string) =>
	profileId
		.split("-")
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(" ");

const languageFor = (profileId: string): VoiceCloneProfile["language"] => {
	if (profileId.startsWith("vietnamese-")) return "vi";
	if (profileId.startsWith("foreign-")) return "en";
	return "unknown";
};

async function fileInfo(
	name: string,
	filePath: string,
): Promise<VoiceCloneFileInfo> {
	try {
		const details = await stat(filePath);
		return {
			name,
			available: details.isFile(),
			bytes: details.isFile() ? details.size : undefined,
			updatedAt: details.isFile() ? details.mtime.toISOString() : undefined,
		};
	} catch {
		return { name, available: false };
	}
}

async function firstExistingFile(
	profileId: string,
	fileNames: readonly string[],
): Promise<VoiceCloneFileInfo> {
	for (const name of fileNames) {
		const info = await fileInfo(
			name,
			path.join(resolveVoiceCloneDirectory(profileId), name),
		);
		if (info.available) return info;
	}
	return { name: fileNames[0], available: false };
}

export async function listVoiceCloneProfiles(): Promise<{
	root: string;
	profiles: VoiceCloneProfile[];
}> {
	const root = voiceCloneRoot();
	let entries;
	try {
		entries = await readdir(root, { withFileTypes: true });
	} catch {
		return { root, profiles: [] };
	}

	const profiles = (
		await Promise.all(
			entries
				.filter((entry) => entry.isDirectory())
				.map(async (entry) => {
					const parsed = VoiceCloneProfileIdSchema.safeParse(entry.name);
					if (!parsed.success) return null;
					const id = parsed.data;
					const directory = resolveVoiceCloneDirectory(id);
					return {
						id,
						name: displayName(id),
						language: languageFor(id),
						folderPath: directory,
						reference: await fileInfo(
							"reference.wav",
							path.join(directory, "reference.wav"),
						),
						preview: await firstExistingFile(id, [
							"worker-preview.wav",
							"preview.wav",
						]),
						prompt: await fileInfo(
							"voice_clone_prompt.pt",
							path.join(directory, "voice_clone_prompt.pt"),
						),
					} satisfies VoiceCloneProfile;
				}),
		)
	).filter((profile): profile is VoiceCloneProfile => profile !== null);

	return {
		root,
		profiles,
	};
}
