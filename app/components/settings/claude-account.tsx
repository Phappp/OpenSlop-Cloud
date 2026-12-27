"use client";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Tile } from "@/components/ui/tile";
import { ProviderIcon } from "@/app/components/models/provider-icon";
type Status = { connected: boolean; email: string | null; plan: string | null };
export function ClaudeAccount() {
	const [status, setStatus] = useState<Status>();
	const [busy, setBusy] = useState("");
	const [error, setError] = useState("");
	async function refresh(action = "check") {
		if (
			action !== "check" &&
			!window.confirm(
				"This changes the shared Claude Code login on this computer. Continue?",
			)
		)
			return;
		setBusy(action);
		setError("");
		try {
			const response = await fetch(
				"/api/claude-local/account",
				action === "check"
					? { cache: "no-store" }
					: {
							method: "POST",
							headers: { "x-openslop-account": "1" },
							body: action,
						},
			);
			if (!response.ok) throw new Error();
			setStatus(await response.json());
		} catch {
			setStatus(undefined);
			setError(
				"Could not verify Claude Code. Run claude auth login --claudeai in your terminal, then refresh.",
			);
		} finally {
			setBusy("");
		}
	}
	useEffect(() => {
		const timer = window.setTimeout(() => {
			void refresh();
		}, 0);
		return () => window.clearTimeout(timer);
	}, []);
	return (
		<Tile className="gap-2">
			<div className="flex items-center gap-2 text-label font-medium">
				<ProviderIcon provider="claude-local" size={20} />
				Claude Code Local
				<span className="ml-auto text-label-xs">
					{busy
						? "Checking…"
						: status?.connected
							? "Connected"
							: status
								? "Signed out"
								: "Unavailable"}
				</span>
			</div>
			{status?.connected && (
				<p className="break-all text-label">
					{status.email} · {status.plan?.toUpperCase() || "Claude.ai"}
				</p>
			)}
			<p className="text-label-xs text-muted-foreground">
				Shared with Claude Code on this computer. Uses your Claude plan and any
				enabled usage credits. Anthropic API keys are managed separately.
			</p>
			{busy === "login" && (
				<p role="status">
					Complete sign-in in your browser within two minutes.
				</p>
			)}
			{error && (
				<p role="alert" className="text-label text-destructive">
					{error}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				<Button
					size="sm"
					variant="secondary"
					disabled={!!busy}
					onClick={() => refresh("login")}
				>
					{status?.connected ? "Switch account" : "Sign in"}
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={!!busy}
					onClick={() => refresh()}
				>
					Refresh
				</Button>
				{status?.connected && (
					<Button
						size="sm"
						variant="ghost"
						disabled={!!busy}
						onClick={() => refresh("logout")}
					>
						Sign out
					</Button>
				)}
			</div>
		</Tile>
	);
}
