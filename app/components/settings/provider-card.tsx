"use client";

import {
	useEffect,
	useRef,
	useState,
	useTransition,
	type ReactNode,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import {
	AlertCircle,
	AlertCircleFilled,
	CheckCircle,
	CreditCard,
	ExternalLink,
	Hourglass,
	Pencil,
	RefreshCw,
	Trash2,
} from "@/components/ui/icon";
import { Spinner } from "@/components/ui/spinner";
import { Tile } from "@/components/ui/tile";
import { ProviderIcon } from "@/app/components/models/provider-icon";
import { useProviderKey } from "@/app/components/models/use-provider-keys";
import {
	MANAGED_PROVIDER,
	PROVIDER_CATALOG,
	type BYOKProvider,
} from "@/lib/connectors/provider-catalog";
import type { KeyStatus } from "@/lib/connectors/provider-key";
import type { Provider } from "@/lib/connectors/types";
import { scrollIntoContainer } from "@/lib/components/scroll-into-container";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toastError } from "@/lib/toast-error";
import { useAccount } from "@/lib/user/use-account";
import { balanceLevel } from "@/lib/user/balance";
import { useBalance } from "@/lib/user/use-balance";
import { UsdAmount } from "../usd-amount";
import { OmniVoiceCloneManager } from "./omnivoice-clone-manager";
import { ProviderKeyForm } from "./provider-key-form";
import type { VastAiConnectionStatus } from "@/lib/vastai/types";
import type { VastAiOperationMode, VastAiRentalMode } from "@/lib/vastai/types";
import {
	DEFAULT_VASTAI_SETTINGS,
	type VastAiSettings,
} from "@/lib/vastai/settings";

const KEY_STATUS = {
	valid: { variant: "default", Icon: CheckCircle, label: "Connected" },
	invalid: { variant: "tertiary", Icon: AlertCircle, label: "Not working" },
	unverified: { variant: "caution", Icon: Hourglass, label: "Unverified" },
} as const;

function KeyStatusBadge({ status }: { status: KeyStatus }) {
	const { variant, Icon, label } = KEY_STATUS[status];
	return (
		<Badge variant={variant}>
			<Icon />
			{label}
		</Badge>
	);
}

const BALANCE_LEVEL = {
	ok: { variant: "muted", Icon: CreditCard, label: "Balance" },
	low: { variant: "indicator", Icon: AlertCircleFilled, label: "Low balance" },
	empty: {
		variant: "indicator",
		Icon: AlertCircleFilled,
		label: "No balance left",
	},
} as const;

function BalanceBadge() {
	const usd = useBalance();
	const { variant, Icon, label } =
		BALANCE_LEVEL[usd === undefined ? "ok" : balanceLevel(usd)];
	return (
		<Badge variant={variant} className="ml-auto">
			<Icon />
			<span className="sr-only">{label}:</span>
			<UsdAmount usd={usd} />
		</Badge>
	);
}

function ProviderHeading({
	provider,
	children,
}: {
	provider: Provider;
	children: ReactNode;
}) {
	return (
		<div className="flex items-center gap-2.5">
			<ProviderIcon provider={provider} size={20} />
			<p className="truncate text-label font-medium text-foreground">
				{PROVIDER_CATALOG[provider].name}
			</p>
			{children}
		</div>
	);
}

export function HostedProviderCard() {
	return (
		<Tile>
			<ProviderHeading provider={MANAGED_PROVIDER}>
				<KeyStatusBadge status="valid" />
				<BalanceBadge />
			</ProviderHeading>
		</Tile>
	);
}

type CodexStatusView = {
	installed: boolean;
	version: string | null;
	authenticated: boolean;
	imageGeneration: boolean;
	error?: string;
};

export function CodexProviderCard() {
	const [status, setStatus] = useState<CodexStatusView | null>(null);
	const [refreshing, startRefreshing] = useTransition();

	const refresh = () =>
		startRefreshing(async () => {
			try {
				const response = await fetch("/api/codex/status", {
					cache: "no-store",
				});
				if (!response.ok) throw new Error("Codex status request failed");
				setStatus((await response.json()) as CodexStatusView);
			} catch (cause) {
				setStatus({
					installed: false,
					version: null,
					authenticated: false,
					imageGeneration: false,
					error: cause instanceof Error ? cause.message : "Status unavailable",
				});
			}
		});

	useEffect(() => {
		refresh();
	}, []);

	const ready =
		status?.installed && status.authenticated && status.imageGeneration;

	return (
		<Tile className="gap-3">
			<ProviderHeading provider="codex">
				<Badge variant={ready ? "success" : "caution"}>
					{ready ? <CheckCircle /> : <AlertCircle />}
					{ready ? "Ready" : "Needs attention"}
				</Badge>
			</ProviderHeading>
			<p className="text-label text-muted-foreground">
				Runs the built-in image_gen tool through your authenticated local Codex
				CLI. No OpenAI API key is stored or required by this provider.
			</p>
			<div className="flex flex-wrap items-center gap-2 text-label-xs text-muted-foreground">
				<span>
					{status?.version
						? `Codex CLI ${status.version}`
						: "Codex CLI not checked"}
				</span>
				{status?.authenticated && <span>· ChatGPT login active</span>}
				{status?.imageGeneration && <span>· image_generation enabled</span>}
			</div>
			{status?.error && (
				<p className="text-label-xs text-destructive">{status.error}</p>
			)}
			<div className="flex flex-wrap items-center gap-2">
				<Button
					size="sm"
					variant="secondary"
					disabled={refreshing}
					onClick={refresh}
				>
					{refreshing ? <Spinner /> : <RefreshCw />}
					{refreshing ? "Checking…" : "Refresh status"}
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={refreshing}
					onClick={refresh}
				>
					Test connection
				</Button>
				{!status?.authenticated && (
					<span className="text-label-xs text-muted-foreground">
						Sign in locally with <code>codex login</code>, then refresh.
					</span>
				)}
			</div>
		</Tile>
	);
}

type EzMakerStatusView = {
	ok: boolean;
	error?: string;
};

export function EzMakerProviderCard() {
	const [status, setStatus] = useState<EzMakerStatusView | null>(null);
	const [refreshing, startRefreshing] = useTransition();

	const refresh = () =>
		startRefreshing(async () => {
			try {
				const response = await fetch("/api/ezmaker/status", {
					cache: "no-store",
				});
				if (!response.ok) throw new Error("EzMaker UI status request failed");
				setStatus((await response.json()) as EzMakerStatusView);
			} catch (cause) {
				setStatus({
					ok: false,
					error: cause instanceof Error ? cause.message : "Status unavailable",
				});
			}
		});

	useEffect(() => {
		refresh();
	}, []);

	return (
		<Tile className="gap-3">
			<ProviderHeading provider="ezmaker-ui">
				<Badge variant={status?.ok ? "success" : "caution"}>
					{status?.ok ? <CheckCircle /> : <AlertCircle />}
					{status?.ok ? "Ready" : "Needs setup"}
				</Badge>
			</ProviderHeading>
			<p className="text-label text-muted-foreground">
				Runs the visible EzMaker Image-to-Image page through browser automation.
				The app does not call EzMaker&apos;s private endpoints.
			</p>
			{status?.error && (
				<p className="text-label-xs text-destructive">{status.error}</p>
			)}
			<div className="flex flex-wrap items-center gap-2">
				<Button
					size="sm"
					variant="secondary"
					disabled={refreshing}
					onClick={refresh}
				>
					{refreshing ? <Spinner /> : <RefreshCw />}
					{refreshing ? "Checking…" : "Refresh status"}
				</Button>
				<Button size="sm" variant="ghost" asChild>
					<a
						href="https://ezmaker.ai/image-to-image/#img-img"
						target="_blank"
						rel="noreferrer"
					>
						<ExternalLink />
						Open EzMaker UI
					</a>
				</Button>
			</div>
		</Tile>
	);
}

type OmniVoiceStatusView = {
	enabled: boolean;
	ready: boolean;
	installed: boolean;
	torchInstalled: boolean;
	device: string;
	model: string;
	error?: string;
};

export function OmniVoiceProviderCard() {
	const [status, setStatus] = useState<OmniVoiceStatusView | null>(null);
	const [refreshing, startRefreshing] = useTransition();

	const refresh = () =>
		startRefreshing(async () => {
			try {
				const response = await fetch("/api/omnivoice/status", {
					cache: "no-store",
				});
				if (!response.ok) throw new Error("OmniVoice status request failed");
				setStatus((await response.json()) as OmniVoiceStatusView);
			} catch (cause) {
				setStatus({
					enabled: true,
					ready: false,
					installed: false,
					torchInstalled: false,
					device: "cpu",
					model: "k2-fsa/OmniVoice",
					error: cause instanceof Error ? cause.message : "Status unavailable",
				});
			}
		});

	useEffect(() => {
		refresh();
	}, []);

	return (
		<Tile className="gap-3">
			<ProviderHeading provider="omnivoice">
				<Badge variant={status?.ready ? "success" : "caution"}>
					{status?.ready ? <CheckCircle /> : <AlertCircle />}
					{status?.ready ? "Ready" : "Needs setup"}
				</Badge>
			</ProviderHeading>
			<p className="text-label text-muted-foreground">
				Runs the official OmniVoice PyTorch model locally. The app keeps the
				model and generated audio on this machine.
			</p>
			<div className="flex flex-wrap items-center gap-2 text-label-xs text-muted-foreground">
				<span>
					{status?.device ? `Device: ${status.device}` : "Device not checked"}
				</span>
				{status?.torchInstalled && <span>· PyTorch installed</span>}
				{status?.model && <span>· {status.model}</span>}
			</div>
			{status?.error && (
				<p className="text-label-xs text-destructive">{status.error}</p>
			)}
			<div className="flex flex-wrap items-center gap-2">
				<Button
					size="sm"
					variant="secondary"
					disabled={refreshing}
					onClick={refresh}
				>
					{refreshing ? <Spinner /> : <RefreshCw />}
					{refreshing ? "Checking…" : "Refresh status"}
				</Button>
				{!status?.ready && (
					<span className="text-label-xs text-muted-foreground">
						Run <code>scripts/install-omnivoice.ps1</code>, then set the Python
						path in <code>.env.local</code>.
					</span>
				)}
			</div>
			<OmniVoiceCloneManager />
		</Tile>
	);
}

export function VastAiProviderCard() {
	const [status, setStatus] = useState<VastAiConnectionStatus | null>(null);
	const [offers, setOffers] = useState<OfferSearchView | null>(null);
	const [vastSettings, setVastSettings] = useState<VastAiSettings>(
		DEFAULT_VASTAI_SETTINGS,
	);
	const [benchmark, setBenchmark] = useState<BenchmarkView | null>(null);
	const [refreshing, startRefreshing] = useTransition();
	const [searchingOffers, startSearchingOffers] = useTransition();
	const [savingMode, startSavingMode] = useTransition();

	const refresh = () =>
		startRefreshing(async () => {
			try {
				const response = await fetch("/api/vastai/status", {
					cache: "no-store",
				});
				if (!response.ok) throw new Error("Vast.ai status request failed");
				setStatus((await response.json()) as VastAiConnectionStatus);
			} catch (cause) {
				setStatus({
					connected: false,
					user: null,
					instances: [],
					error: cause instanceof Error ? cause.message : "Status unavailable",
					checkedAt: new Date().toISOString(),
				});
			}
		});

	useEffect(() => {
		refresh();
		void Promise.all([
			fetch("/api/vastai/settings", { cache: "no-store" }).then((response) =>
				response.ok ? response.json() : null,
			),
			fetch("/api/vastai/benchmark", { cache: "no-store" }).then((response) =>
				response.ok ? response.json() : null,
			),
		]).then(([settings, report]) => {
			if (settings?.settings)
				setVastSettings(settings.settings as VastAiSettings);
			if (report) setBenchmark(report as BenchmarkView);
		});
	}, []);

	const running =
		status?.instances.filter((instance) => instance.actual_status === "running")
			.length ?? 0;
	const availableFunds = status?.user
		? Math.max(status.user.balance ?? 0, status.user.credit ?? 0)
		: undefined;
	const searchOffers = () =>
		startSearchingOffers(async () => {
			try {
				const response = await fetch("/api/vastai/offers?images=40", {
					cache: "no-store",
				});
				if (!response.ok) throw new Error("Vast.ai offer search failed");
				setOffers((await response.json()) as OfferSearchView);
			} catch (cause) {
				setOffers({
					searches: [],
					error: cause instanceof Error ? cause.message : "Offers unavailable",
				});
			}
		});
	const saveMode = (mode: VastAiOperationMode) => {
		const next = { ...vastSettings, operationMode: mode };
		setVastSettings(next);
		startSavingMode(async () => {
			try {
				const response = await fetch("/api/vastai/settings", {
					method: "PUT",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(next),
				});
				if (!response.ok) throw new Error("Không thể lưu chế độ GPU");
			} catch (cause) {
				setVastSettings(vastSettings);
				toastError(cause);
			}
		});
	};

	return (
		<Tile className="gap-3">
			<div className="flex items-center gap-2.5">
				<p className="truncate text-label font-medium text-foreground">
					Vast.ai Cloud
				</p>
				<Badge variant={status?.connected ? "success" : "caution"}>
					{status?.connected ? <CheckCircle /> : <AlertCircle />}
					{status?.connected ? "Connected" : "Needs setup"}
				</Badge>
			</div>
			<p className="text-label text-muted-foreground">
				Provider ảnh: ComfyUI + FLUX.2 Klein 4B Distilled FP8 trên RTX 3060
				12GB. Phiên nghiệm thu 40 ảnh đang chờ xác nhận chi phí trước khi thuê.
			</p>
			<p className="text-label-xs text-muted-foreground">
				Policy: RTX 3060 ≤ $0.09/h · RTX 3090 fallback ≤ $0.20/h · RAM ≥ 32 GB ·
				disk ≥ 45 GB Ephemeral · verified · reliability ≥ 99% · on-demand · one
				GPU.
			</p>
			<div className="flex flex-wrap gap-2 text-label-xs text-muted-foreground">
				<span>
					{availableFunds === undefined
						? "Funds not checked"
						: `Available funds: $${availableFunds.toFixed(2)}`}
				</span>
				<span>· {running} running GPU</span>
				<span>· {status?.instances.length ?? 0} total instances</span>
			</div>
			{status?.deployment && !status.deployment.ready && (
				<p className="text-label-xs text-caution-foreground">
					Deployment chưa đủ điều kiện thuê:{" "}
					{status.deployment.missing.join(", ")}
				</p>
			)}
			<div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3 text-label-xs">
				<label
					htmlFor="vastai-operation-mode"
					className="font-medium text-foreground"
				>
					Chế độ GPU
				</label>
				<select
					id="vastai-operation-mode"
					className="rounded-md border border-border bg-background px-2 py-1"
					value={vastSettings.operationMode}
					disabled={savingMode}
					onChange={(event) =>
						saveMode(event.target.value as VastAiOperationMode)
					}
				>
					<option value="ephemeral">
						Ephemeral — tạo, chạy, tải về, destroy
					</option>
					<option value="stop">Stop — dừng GPU, giữ dữ liệu</option>
					<option value="persistent">Persistent — giữ instance chạy</option>
					<option value="smart-auto">
						Smart Auto — tự chọn Stop/Destroy theo chi phí
					</option>
				</select>
				<label
					htmlFor="vastai-rental-mode"
					className="font-medium text-foreground"
				>
					Cho phép thuê
				</label>
				<select
					id="vastai-rental-mode"
					className="rounded-md border border-border bg-background px-2 py-1"
					value={vastSettings.rentalMode}
					disabled={savingMode}
					onChange={(event) => {
						const next = {
							...vastSettings,
							rentalMode: event.target.value as VastAiRentalMode,
						};
						setVastSettings(next);
						startSavingMode(async () => {
							try {
								const response = await fetch("/api/vastai/settings", {
									method: "PUT",
									headers: { "content-type": "application/json" },
									body: JSON.stringify(next),
								});
								if (!response.ok)
									throw new Error("Không thể lưu quyền thuê GPU");
							} catch (cause) {
								setVastSettings(vastSettings);
								toastError(cause);
							}
						});
					}}
				>
					<option value="manual">Manual Confirmation — không tự thuê</option>
					<option value="auto-approved">
						Auto Rental Within Approved Budget
					</option>
				</select>
				<span className="text-muted-foreground">
					{savingMode
						? "Đang lưu…"
						: "Ephemeral được ưu tiên cho batch sản xuất."}
				</span>
			</div>
			{benchmark?.status === "completed" && benchmark.batch100 && (
				<div className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 text-label-xs md:grid-cols-4">
					<span>
						<strong>{benchmark.batch100?.count ?? 0}/100</strong> ảnh thành công
					</span>
					<span>
						<strong>{benchmark.batch100?.throughput ?? "—"}</strong> ảnh/giờ
					</span>
					<span>
						<strong>{benchmark.batch100?.peakGpuMiB ?? "—"}</strong> MiB VRAM
						peak
					</span>
					<span>
						<strong>Distilled FP8</strong> · 4 steps
					</span>
				</div>
			)}
			{benchmark?.status !== "completed" && (
				<p className="rounded-lg border border-border p-3 text-label-xs text-caution-foreground">
					Distilled FP8 acceptance chưa chạy: cần xác nhận chi phí rồi mới thuê
					RTX 3060.
				</p>
			)}
			{benchmark?.bandwidthAudit && (
				<div className="rounded-lg border border-border p-3 text-label-xs text-muted-foreground">
					Bandwidth benchmark:{" "}
					<strong>
						{benchmark.bandwidthAudit.invoiceDownloadGb.toFixed(1)} GB download
						/ ${benchmark.bandwidthAudit.invoiceDownloadUsd.toFixed(3)}
					</strong>{" "}
					· {benchmark.bandwidthAudit.invoiceUploadGb.toFixed(1)} GB upload / $
					{benchmark.bandwidthAudit.invoiceUploadUsd.toFixed(3)} · local
					artifacts {benchmark.bandwidthAudit.localArtifactMiB.toFixed(2)} MiB.
					Download bandwidth is the dominant measured billing component.
				</div>
			)}
			{status?.error && (
				<p className="text-label-xs text-destructive">{status.error}</p>
			)}
			<div className="flex flex-wrap items-center gap-2">
				<Button
					size="sm"
					variant="secondary"
					disabled={refreshing}
					onClick={refresh}
				>
					{refreshing ? <Spinner /> : <RefreshCw />}
					{refreshing ? "Checking…" : "Refresh GPU status"}
				</Button>
				<Button size="sm" variant="ghost" asChild>
					<a
						href="https://console.vast.ai/instances/"
						target="_blank"
						rel="noreferrer"
					>
						<ExternalLink />
						Open Vast.ai console
					</a>
				</Button>
				<Button
					size="sm"
					variant="secondary"
					disabled={searchingOffers}
					onClick={searchOffers}
				>
					{searchingOffers ? <Spinner /> : <RefreshCw />}
					{searchingOffers ? "Đang tìm offer…" : "Kiểm tra offer phù hợp"}
				</Button>
			</div>
			{offers?.error && (
				<p className="text-label-xs text-destructive">{offers.error}</p>
			)}
			{offers && !offers.error && (
				<div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-label-xs">
					<p className="font-medium text-foreground">
						Dynamic offer estimates (read-only)
					</p>
					{offers.searches.map((search) => (
						<p
							key={`${search.profileId}-benchmark`}
							className="text-muted-foreground"
						>
							{search.profileId} · {search.imageCount ?? 40} ảnh · Distilled FP8
							runtime benchmark:{" "}
							{search.benchmark?.available
								? "verified"
								: (search.benchmark?.reason ?? "unavailable")}
						</p>
					))}
					{offers.searches.length === 0 ? (
						<p className="text-muted-foreground">
							No eligible offer found under the current caps.
						</p>
					) : (
						offers.searches.map((search) => (
							<div
								key={search.profileId}
								className="flex flex-wrap items-center gap-2"
							>
								<span className="font-medium text-foreground">
									{search.profileId}
								</span>
								{search.bestOffer ? (
									<span className="text-muted-foreground">
										Offer #{search.bestOffer.id} · GPU $
										{search.estimate?.gpuHourlyUsd?.toFixed(3) ?? "?"}/h +
										storage $
										{search.estimate?.storageHourlyUsd?.toFixed(3) ?? "?"}/h ·
										download $
										{search.estimate?.bandwidthDownloadCostPerGbUsd?.toFixed(
											4,
										) ?? "?"}
										/GB · cold download{" "}
										{search.estimate?.bandwidthDownloadGb?.toFixed(2) ?? "?"} GB
										· max 2h $
										{search.estimate?.maxTotalUsd?.toFixed(2) ??
											"pricing incomplete"}
									</span>
								) : search.assessments?.length ? (
									<div className="flex w-full flex-col gap-1 text-muted-foreground">
										{search.assessments.map((assessment) => (
											<div
												key={assessment.id}
												className="rounded-md border border-border px-2 py-1"
											>
												<span className="font-medium text-foreground">
													Offer #{assessment.id} ·{" "}
													{assessment.eligible ? "eligible" : "blocked"}
												</span>{" "}
												{assessment.cost ? (
													<span>
														GPU $
														{assessment.cost.gpuPricePerHourUsd?.toFixed(3) ??
															"?"}
														/h · storage $
														{assessment.cost.storagePricePerHourUsd?.toFixed(
															3,
														) ?? "?"}
														/h · ↓ $
														{assessment.cost.downloadPricePerGbUsd?.toFixed(
															4,
														) ?? "?"}
														/GB · ↑ $
														{assessment.cost.uploadPricePerGbUsd?.toFixed(4) ??
															"?"}
														/GB · cold $
														{assessment.cost.coldStartDownloadCostUsd?.toFixed(
															3,
														) ?? "?"}{" "}
														· reference $
														{assessment.cost.estimatedReferenceTransferCostUsd?.toFixed(
															3,
														) ?? "?"}{" "}
														· output $
														{assessment.cost.estimatedOutputTransferCostUsd?.toFixed(
															3,
														) ?? "?"}{" "}
														· safety $
														{assessment.cost.safetyReserveUsd?.toFixed(3) ??
															"?"}{" "}
														· runtime{" "}
														{assessment.cost.estimatedGpuRuntimeMinutes?.toFixed(
															1,
														) ?? "unknown"}{" "}
														min · total $
														{assessment.cost.estimatedTotalCostUsd?.toFixed(
															3,
														) ?? "unknown"}
													</span>
												) : null}
												{assessment.reasons.length > 0 && (
													<span className="text-destructive">
														{" "}
														— {assessment.reasons.join("; ")}
													</span>
												)}
											</div>
										))}
									</div>
								) : (
									<span className="text-muted-foreground">
										No eligible match
										{search.rejected[0]
											? ` — ${search.rejected[0].reasons.join("; ")}`
											: ""}
									</span>
								)}
							</div>
						))
					)}
					<p className="text-muted-foreground">
						No GPU was rented. The FLUX.2 Klein quantization/offload variants
						remain unverified until a confirmed instance benchmark.
					</p>
				</div>
			)}
		</Tile>
	);
}

type OfferSearchView = {
	searches: Array<{
		profileId: string;
		imageCount?: number;
		benchmark?: { available: boolean; reason?: string };
		bestOffer: { id: number; dph_total?: number } | null;
		estimate: {
			maxTotalUsd: number | null;
			gpuHourlyUsd?: number;
			storageHourlyUsd?: number;
			bandwidthDownloadGb?: number;
			bandwidthDownloadCostPerGbUsd?: number | null;
		} | null;
		assessments?: Array<{
			id: number;
			eligible: boolean;
			reasons: string[];
			cost?: {
				gpuPricePerHourUsd: number | null;
				storagePricePerHourUsd: number | null;
				downloadPricePerGbUsd: number | null;
				uploadPricePerGbUsd: number | null;
				coldStartDownloadCostUsd: number | null;
				estimatedGpuRuntimeMinutes: number | null;
				estimatedReferenceTransferCostUsd: number | null;
				estimatedOutputTransferCostUsd: number | null;
				safetyReserveUsd: number | null;
				estimatedTotalCostUsd: number | null;
			};
		}>;
		rejected: Array<{ id: number; reasons: string[] }>;
	}>;
	error?: string;
};

type BenchmarkView = {
	status?: "not-run" | "completed";
	batch100?: { count?: number; throughput?: string; peakGpuMiB?: number };
	bandwidthAudit?: {
		invoiceDownloadGb: number;
		invoiceDownloadUsd: number;
		invoiceUploadGb: number;
		invoiceUploadUsd: number;
		localArtifactMiB: number;
	};
};

export function ProviderCard({
	provider,
	selected = false,
	onDismissed,
}: {
	provider: BYOKProvider;
	selected?: boolean;
	/** The link that opened this row is spent: saved, cancelled, or key removed. */
	onDismissed: () => void;
}) {
	const meta = PROVIDER_CATALOG[provider];
	const key = useProviderKey(provider);
	const testKey = useAccount((state) => state.testKey);
	const removeKey = useAccount((state) => state.removeKey);

	const [editing, setEditing] = useState(selected || !key);
	const [removing, setRemoving] = useState<BYOKProvider>();
	const [testing, startTesting] = useTransition();
	const card = useRef<HTMLDivElement>(null);

	const done = () => {
		setEditing(false);
		onDismissed();
	};

	const test = () =>
		startTesting(async () => {
			try {
				await testKey(provider);
			} catch (cause) {
				toastError(cause);
			}
		});

	// A link that names a provider has to land on it, not at the top of a list
	// it happens to be in.
	useEffect(() => {
		if (selected && card.current) scrollIntoContainer(card.current, "center");
	}, [selected]);

	if (!key && !editing) return null;

	return (
		<Tile ref={card} className={cn("gap-2", selected && "ring-1 ring-accent")}>
			<ProviderHeading provider={provider}>
				{key && (
					<>
						<KeyStatusBadge status={key.status} />
						<p className="ml-auto text-label-xs text-muted-foreground">
							{`••••${key.last4} · added ${formatDate(key.createdAt)}`}
						</p>
					</>
				)}
			</ProviderHeading>

			{editing ? (
				<ProviderKeyForm provider={provider} onSaved={done} onCancel={done} />
			) : (
				key && (
					<div className="flex flex-wrap items-center gap-2">
						<Button
							size="sm"
							variant="generate"
							disabled={testing}
							onClick={test}
						>
							{testing ? <Spinner /> : <RefreshCw />}
							{testing ? "Testing…" : "Test"}
						</Button>
						<Button
							size="sm"
							variant="generate"
							onClick={() => setEditing(true)}
						>
							<Pencil />
							Replace key
						</Button>
						<Button
							size="sm"
							variant="destructive"
							className="ml-auto"
							onClick={() => setRemoving(provider)}
						>
							<Trash2 />
							Delete key
						</Button>
					</div>
				)
			)}

			<ConfirmDeleteDialog
				target={removing}
				onClose={() => setRemoving(undefined)}
				title={() => `Delete your ${meta.name} key?`}
				description={`Models served by ${meta.name} stop being available until you add a new key.`}
				actionLabel="Delete key"
				onConfirm={(target) =>
					void removeKey(target).then(onDismissed).catch(toastError)
				}
			/>
		</Tile>
	);
}
