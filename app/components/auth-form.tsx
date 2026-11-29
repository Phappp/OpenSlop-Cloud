"use client";

import { useState, useTransition } from "react";
import {
	sendMagicLink,
	signInWithGoogle,
	signInWithPassword,
} from "@/lib/auth/session";
import { errorMessage } from "@/lib/errors";
import OnboardingCard from "./onboarding-card";
import EmailSentCard from "./email-sent-card";
import GoogleOAuthButton from "./google-o-auth-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface AuthFormProps {
	heading: string;
	subtitle: string;
	submitLabel: string;
	sentKind?: string;
	shouldCreateUser?: boolean;
	enablePasswordLogin?: boolean;
	otpData?: Record<string, unknown>;
	footer?: React.ReactNode;
	children?: React.ReactNode;
}

function OrDivider() {
	return (
		<div className="flex w-full items-center gap-3">
			<div className="h-px flex-1 bg-border" />
			<span className="text-label text-muted-foreground">OR</span>
			<div className="h-px flex-1 bg-border" />
		</div>
	);
}

export default function AuthForm({
	heading,
	subtitle,
	submitLabel,
	sentKind = "login",
	shouldCreateUser,
	enablePasswordLogin = false,
	otpData,
	footer,
	children,
}: AuthFormProps) {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [passwordMode, setPasswordMode] = useState(enablePasswordLogin);
	const [sent, setSent] = useState(false);
	const [error, setError] = useState("");
	const [sending, startSending] = useTransition();

	const handleMagicLink = (e?: React.FormEvent) => {
		e?.preventDefault();
		setError("");
		startSending(async () => {
			try {
				await sendMagicLink({ email, shouldCreateUser, data: otpData });
				setSent(true);
			} catch (cause) {
				setError(errorMessage(cause));
			}
		});
	};

	const handleGoogle = async () => {
		setError("");
		try {
			await signInWithGoogle();
		} catch (cause) {
			setError(errorMessage(cause));
		}
	};

	const handlePassword = (e?: React.FormEvent) => {
		e?.preventDefault();
		setError("");
		startSending(async () => {
			try {
				await signInWithPassword({ email, password });
				window.location.assign("/");
			} catch (cause) {
				setError(errorMessage(cause));
			}
		});
	};

	if (sent) {
		return (
			<EmailSentCard
				subtitle={`We sent a ${sentKind} link to ${email}`}
				resendLabel={`Send another ${sentKind} link`}
				loading={sending}
				error={error}
				onResend={() => handleMagicLink()}
				onEditEmail={() => setSent(false)}
			/>
		);
	}

	return (
		<OnboardingCard heading={heading} subtitle={subtitle} footer={footer}>
			<form
				onSubmit={passwordMode ? handlePassword : handleMagicLink}
				className="flex w-full flex-col gap-3"
			>
				{children}
				<Input
					type="email"
					name="email"
					autoComplete="email"
					aria-label="Email"
					placeholder="Email"
					value={email}
					onChange={(e) => setEmail(e.target.value)}
					size="cta"
					required
				/>
				{passwordMode && (
					<div className="relative flex w-full items-center">
						<Input
							type={showPassword ? "text" : "password"}
							name="password"
							autoComplete="current-password"
							aria-label="Password"
							placeholder="Password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							size="cta"
							required
							className="pr-20"
						/>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							aria-label={showPassword ? "Hide password" : "Show password"}
							onClick={() => setShowPassword((visible) => !visible)}
							className="absolute right-1"
						>
							{showPassword ? "Hide" : "Show"}
						</Button>
					</div>
				)}
				<Button
					type="submit"
					variant="accent"
					size="cta"
					disabled={sending}
					className="mt-1 w-full"
				>
					{sending
						? passwordMode
							? "Signing in…"
							: "Sending…"
						: passwordMode
							? "Sign in"
							: submitLabel}
				</Button>
			</form>

			{error && (
				<p role="alert" className="text-center text-body text-destructive">
					{error}
				</p>
			)}

			{enablePasswordLogin && (
				<Button
					type="button"
					variant="link"
					size="inline"
					onClick={() => {
						setError("");
						setPasswordMode((mode) => !mode);
					}}
				>
					{passwordMode ? "Use email link instead" : "Use password instead"}
				</Button>
			)}

			<OrDivider />
			<GoogleOAuthButton onClick={handleGoogle} />
		</OnboardingCard>
	);
}
