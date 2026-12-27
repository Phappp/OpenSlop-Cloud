"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import {
	AlertCircle,
	CheckCircle,
	FolderOpen,
	Music,
	RefreshCw,
} from "@/components/ui/icon";
import { Spinner } from "@/components/ui/spinner";
import { Tile } from "@/components/ui/tile";
import type {
	VoiceCloneFileInfo,
	VoiceCloneProfile,
} from "@/lib/cinematic-v2/voice-clone-profile";

type ProfilesResponse = {
	available: boolean;
	root: string | null;
	profiles: VoiceCloneProfile[];
	message?: string;
};

const audioUrl = (profileId: string, kind: "reference" | "preview") =>
	`/api/omnivoice/voice-clones/${encodeURIComponent(profileId)}/audio?kind=${kind}`;

function formatBytes(bytes?: number) {
	if (bytes == null) return "—";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatUpdatedAt(value?: string) {
	if (!value) return "Not available";
	return new Date(value).toLocaleString();
}

function AudioFileRow({
	profileId,
	kind,
	file,
}: {
	profileId: string;
	kind: "reference" | "preview";
	file: VoiceCloneFileInfo;
}) {
	const label = kind === "reference" ? "Source reference" : "Worker preview";
	return (
		<div className="flex flex-col gap-2 rounded-lg border border-border bg-background/40 p-2.5">
			<div className="flex items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-2">
					<Music className="size-3.5 shrink-0 text-muted-foreground" />
					<span className="text-label font-medium text-foreground">
						{label}
					</span>
					<Badge variant={file.available ? "success" : "muted"} size="sm">
						{file.available ? file.name : "Missing"}
					</Badge>
				</div>
				<span className="shrink-0 text-label-xs text-muted-foreground">
					{formatBytes(file.bytes)}
				</span>
			</div>
			{file.available ? (
				<audio
					controls
					preload="metadata"
					className="h-8 w-full"
					src={audioUrl(profileId, kind)}
				/>
			) : (
				<span className="text-label-xs text-muted-foreground">
					This file is not present in the clone profile.
				</span>
			)}
			<span className="text-label-xs text-muted-foreground">
				Updated {formatUpdatedAt(file.updatedAt)}
			</span>
		</div>
	);
}

function CloneProfileCard({ profile }: { profile: VoiceCloneProfile }) {
	const ready = profile.prompt.available;
	return (
		<Tile className="gap-3 bg-secondary/30">
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<div className="flex flex-wrap items-center gap-2">
						<h5 className="text-body font-semibold text-foreground">
							{profile.name}
						</h5>
						<Badge variant="muted" size="sm">
							{profile.language.toUpperCase()}
						</Badge>
						<Badge variant={ready ? "success" : "caution"} size="sm">
							{ready ? <CheckCircle /> : <AlertCircle />}
							{ready ? "Ready" : "Incomplete"}
						</Badge>
					</div>
					<p className="mt-1 break-all text-label-xs text-muted-foreground">
						{profile.folderPath}
					</p>
				</div>
				<CopyButton text={profile.folderPath} label="Copy clone folder path" />
			</div>

			<div className="grid gap-2 md:grid-cols-2">
				<AudioFileRow
					profileId={profile.id}
					kind="reference"
					file={profile.reference}
				/>
				<AudioFileRow
					profileId={profile.id}
					kind="preview"
					file={profile.preview}
				/>
			</div>

			<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label-xs text-muted-foreground">
				<span>
					Prompt: {profile.prompt.available ? profile.prompt.name : "missing"}
				</span>
				{profile.prompt.available && (
					<span>{formatBytes(profile.prompt.bytes)}</span>
				)}
			</div>
		</Tile>
	);
}

export function OmniVoiceCloneManager() {
	const [data, setData] = useState<ProfilesResponse | null>(null);
	const [error, setError] = useState<string>();
	const [loading, setLoading] = useState(true);

	const refresh = useCallback(async () => {
		setLoading(true);
		setError(undefined);
		try {
			const response = await fetch("/api/omnivoice/voice-clones", {
				cache: "no-store",
			});
			const body = (await response.json()) as ProfilesResponse & {
				error?: string;
			};
			if (!response.ok)
				throw new Error(body.error ?? "Could not load voice clones");
			setData(body);
		} catch (cause) {
			setError(
				cause instanceof Error ? cause.message : "Could not load voice clones",
			);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		let active = true;
		queueMicrotask(() => {
			if (active) void refresh();
		});
		return () => {
			active = false;
		};
	}, [refresh]);

	return (
		<section className="flex flex-col gap-3 border-t border-border pt-4">
			<div className="flex items-start justify-between gap-3">
				<div>
					<h4 className="flex items-center gap-2 text-label font-semibold text-muted-foreground">
						<FolderOpen />
						Voice clones
					</h4>
					<p className="mt-1 max-w-2xl text-label-xs text-muted-foreground">
						Inspect local OmniVoice profiles, listen to the source reference and
						the generated worker preview.
					</p>
				</div>
				<Button
					size="sm"
					variant="secondary"
					disabled={loading}
					onClick={() => void refresh()}
				>
					{loading ? <Spinner /> : <RefreshCw />}
					Refresh
				</Button>
			</div>

			{error && <p className="text-label-xs text-destructive">{error}</p>}
			{loading && !data ? (
				<p className="text-label-xs text-muted-foreground">
					Loading clone profiles…
				</p>
			) : data?.available === false ? (
				<p className="rounded-lg border border-dashed border-border p-3 text-label-xs text-muted-foreground">
					{data.message}
				</p>
			) : data?.profiles.length ? (
				<div className="flex flex-col gap-2">
					{data.profiles.map((profile) => (
						<CloneProfileCard key={profile.id} profile={profile} />
					))}
				</div>
			) : (
				<p className="rounded-lg border border-dashed border-border p-3 text-label-xs text-muted-foreground">
					No voice clone profiles found.
					{data?.root ? ` Expected folder: ${data.root}` : ""}
				</p>
			)}
		</section>
	);
}
