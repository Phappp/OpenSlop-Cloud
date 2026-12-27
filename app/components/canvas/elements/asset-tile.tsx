"use client";

import { useState } from "react";
import type { IconComponent } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Thumbnail,
	ThumbnailCaption,
	ThumbnailFace,
} from "@/components/ui/thumbnail";
import {
	isGenerationActive,
	type GenerationStatus,
} from "@/lib/generation/snapshots";
import type { VisualKind } from "@/lib/canvas/types";
import { MediaWithSkeleton } from "@/lib/components/media-with-skeleton";
import { GenerationIndicator } from "./generation-indicator";
import {
	DeleteItem,
	RemoveItem,
	TileMenu,
	TilePrimaryAction,
	useViewLarger,
	type TilePrimary,
} from "./tile-actions";

/** A picture or initial over its name: choosing the face does `primary`; the ⋮ holds the rest. */
export function AssetTile({
	name,
	previewUrl,
	previewKind = "image",
	context,
	createdAt,
	costUsd,
	Icon,
	status = "idle",
	startedAt = null,
	primary,
	menu,
	onRemove,
	onDelete,
	children,
	fallback = "initial",
}: {
	name: string;
	previewUrl?: string;
	previewKind?: VisualKind;
	/** What the picture is, as its larger view says. */
	context?: string;
	createdAt?: string;
	costUsd?: number;
	Icon: IconComponent;
	status?: GenerationStatus;
	startedAt?: number | null;
	primary?: TilePrimary;
	onRemove?: () => void;
	onDelete?: () => void;
	/** Menu items between View larger and Remove or Delete. */
	menu?: React.ReactNode;
	/** Over the face, under its actions. */
	children?: React.ReactNode;
	fallback?: "initial" | "icon";
}) {
	const [isHovered, setIsHovered] = useState(false);
	const viewer = useViewLarger(
		previewUrl
			? {
					src: previewUrl,
					kind: previewKind,
					name,
					context,
					createdAt,
					costUsd,
				}
			: undefined,
	);
	const fallbackContent =
		fallback === "icon" ? (
			<Icon className="h-5 w-5" />
		) : (
			name.trim().charAt(0).toUpperCase()
		);
	return (
		<Thumbnail
			className="group/tile relative"
			onMouseEnter={() => setIsHovered(true)}
			onMouseLeave={() => setIsHovered(false)}
		>
			<ThumbnailFace className="@container/tile">
				{previewUrl ? (
					<MediaWithSkeleton
						key={previewUrl}
						outputKind={previewKind}
						src={previewUrl}
						objectFit={"contain"}
						alt=""
					/>
				) : (
					<span className="flex items-center justify-center text-body-lg">
						{fallbackContent}
					</span>
				)}
				{status === "generating" && (
					<Skeleton className="absolute inset-0" aria-hidden />
				)}
				{children}
				{primary && <TilePrimaryAction {...primary} visible={isHovered} />}
				{isGenerationActive(status) ? (
					<GenerationIndicator
						status={status}
						startedAt={startedAt}
						size="sm"
						className="absolute top-1 right-1"
					/>
				) : (
					<TileMenu label={name} visible={isHovered}>
						{viewer.item}
						{menu}
						{onRemove && <RemoveItem onSelect={onRemove} />}
						{onDelete && <DeleteItem onSelect={onDelete} />}
					</TileMenu>
				)}
			</ThumbnailFace>
			{viewer.dialog}
			<ThumbnailCaption title={name} icon={<Icon size={10} />}>
				{name}
			</ThumbnailCaption>
		</Thumbnail>
	);
}
