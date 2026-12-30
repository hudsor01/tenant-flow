"use client";

import {
	AlertTriangle,
	ArrowRight,
	CheckCircle2,
	Loader2,
	Mail,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { AuthBrandMark } from "#components/auth/auth-brand-mark";
import { Button } from "#components/ui/button";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";

export function ConfirmEmailImagePanel() {
	return (
		<div className="relative hidden lg:flex lg:w-1/2 min-h-screen bg-background overflow-hidden">
			<div className="absolute inset-0 transform scale-105 transition-transform duration-700">
				<Image
					src="https://images.unsplash.com/photo-1560518883-ce09059eeffa?q=80&w=2073&auto=format&fit=crop"
					alt="Modern apartment building"
					fill
					sizes="100vw"
					className="object-cover transition-all duration-500"
					priority
					placeholder="blur"
					blurDataURL="data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNzAwIiBoZWlnaHQ9IjQ3NSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiB2ZXJzaW9uPSIxLjEiLz4="
				/>
			</div>
			<div className="absolute inset-0 bg-linear-to-br from-black/30 via-black/20 to-black/30" />
			<div className="absolute inset-0 flex-center">
				<div className="relative max-w-lg mx-auto px-8">
					<div className="absolute inset-0 rounded-3xl bg-card/85 backdrop-blur-sm border border-border/20 shadow-2xl" />
					<div className="relative text-center space-y-6 section-spacing-compact px-8 z-20">
						<AuthBrandMark size="panel" />
						<h2 className="text-foreground font-bold text-3xl">
							You&apos;re Almost There!
						</h2>
						<p className="text-muted-foreground text-lg leading-relaxed">
							Just one more step to unlock your dashboard, document vault, and
							lease workflow.
						</p>
						<div className="grid grid-cols-3 gap-6 pt-6">
							{[
								{ value: "Vault", label: ["Document", "Storage"] },
								{ value: "E-Sign", label: ["Built-in", "Signing"] },
								{ value: "Reports", label: ["Tax-ready", "Exports"] },
							].map((stat) => (
								<div key={stat.value} className="text-center">
									<div className="text-foreground font-bold text-2xl mb-1">
										{stat.value}
									</div>
									<div className="text-muted-foreground text-sm leading-tight font-medium">
										{stat.label[0]}
										<br />
										{stat.label[1]}
									</div>
								</div>
							))}
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}

export function ConfirmEmailMobileLogo() {
	return (
		<div className="lg:hidden flex justify-center mb-8">
			<div className="flex items-center space-x-3">
				<AuthBrandMark size="inline" />
				<span className="typography-h3 text-foreground tracking-tight">
					TenantFlow
				</span>
			</div>
		</div>
	);
}

export function ConfirmEmailErrorBanner() {
	return (
		<div className="p-4 rounded-lg border border-destructive/30 bg-destructive/10 flex items-start gap-3">
			<AlertTriangle className="size-5 text-destructive shrink-0 mt-0.5" />
			<div className="text-sm">
				<p className="mb-0 font-medium text-destructive-text">
					Confirmation link expired or invalid
				</p>
				<p className="text-destructive-text mt-1 mb-0">
					The confirmation link you clicked is no longer valid. Please request a
					new one using the button below.
				</p>
			</div>
		</div>
	);
}

export function ConfirmEmailHeader({ sentTo }: { sentTo: string | null }) {
	return (
		<div className="space-y-4">
			<div className="mx-auto flex-center size-20 rounded-full bg-primary/10 border border-primary/20 shadow-lg">
				<Mail className="size-10 text-primary" />
			</div>
			<div className="text-center space-y-2">
				<h1 className="typography-h1 text-foreground tracking-tight">
					Check Your Email
				</h1>
				<p className="text-lg text-muted-foreground leading-relaxed">
					We&apos;ve sent a confirmation link to{" "}
					{sentTo ? (
						<strong className="wrap-anywhere font-medium text-foreground">
							{sentTo}
						</strong>
					) : (
						"your email address"
					)}
				</p>
			</div>
		</div>
	);
}

/** Said in place of "check your email" once the email came back. */
export function ConfirmEmailBounced({
	sentTo,
	onChangeEmail,
}: {
	sentTo: string;
	onChangeEmail: () => void;
}) {
	return (
		<div className="space-y-6">
			<div className="mx-auto flex-center size-20 rounded-full bg-destructive/10 border border-destructive/20">
				<AlertTriangle
					className="size-10 text-destructive"
					aria-hidden="true"
				/>
			</div>
			<div role="alert" className="text-center space-y-2">
				<h1 className="typography-h1 text-foreground tracking-tight">
					That Email Didn&apos;t Arrive
				</h1>
				<p className="mb-0 text-lg text-muted-foreground leading-relaxed">
					Our email to{" "}
					<strong className="wrap-anywhere font-medium text-foreground">
						{sentTo}
					</strong>{" "}
					came back. Check the address for a typo, then sign up again with the
					right one.
				</p>
			</div>
			<Button size="lg" className="w-full" onClick={onChangeEmail}>
				Fix my email
			</Button>
		</div>
	);
}

export function ConfirmEmailInstructions() {
	return (
		<div className="bg-muted/30 border border-border rounded-2xl p-6 space-y-4">
			<h3 className="font-semibold text-foreground text-lg flex items-center gap-2">
				<CheckCircle2 className="size-5 text-primary" />
				What&apos;s next?
			</h3>
			<ol className="flex flex-col gap-4 pl-0 mt-0 mb-0 [&>li]:mb-0">
				{[
					{
						step: 1,
						title: "Check your email inbox",
						desc: "Don't forget to check your spam folder",
					},
					{
						step: 2,
						title: "Click the confirmation link",
						desc: "The link expires in 24 hours",
					},
					{
						step: 3,
						title: "Start managing properties",
						desc: "You'll be redirected to your dashboard",
					},
				].map((item) => (
					<li key={item.step} className="flex items-start gap-3">
						<span className="shrink-0 size-7 bg-primary/20 text-primary-text rounded-full flex-center text-sm font-bold">
							{item.step}
						</span>
						<div className="pt-0.5">
							<p className="mb-0 text-foreground font-medium">{item.title}</p>
							<p className="mb-0 text-muted-foreground">{item.desc}</p>
						</div>
					</li>
				))}
			</ol>
		</div>
	);
}

interface ConfirmEmailActionsProps {
	isResending: boolean;
	isDisabled: boolean;
	buttonText: string;
	onResend: () => void;
	// AUTH-03: fallback manual email entry, rendered when neither a query param
	// nor a signed-in session supplies the address to resend to.
	showEmailInput?: boolean;
	email?: string;
	onEmailChange?: (value: string) => void;
	/** Opens the sign-up form for another address. */
	onChangeEmail: () => void;
}

export function ConfirmEmailActions({
	isResending,
	isDisabled,
	buttonText,
	onResend,
	showEmailInput = false,
	email = "",
	onEmailChange,
	onChangeEmail,
}: ConfirmEmailActionsProps) {
	return (
		<div className="space-y-4">
			<p className="text-muted-foreground text-center">
				Didn&apos;t receive the email?
			</p>
			{showEmailInput && (
				<Field>
					<FieldLabel htmlFor="confirm-email-address">Email address</FieldLabel>
					<Input
						id="confirm-email-address"
						type="email"
						autoComplete="email"
						placeholder="you@example.com"
						value={email}
						onChange={(event) => onEmailChange?.(event.target.value)}
					/>
				</Field>
			)}
			<div className="flex flex-col sm:flex-row gap-3">
				<Button
					size="lg"
					className="flex-1"
					onClick={onResend}
					disabled={isDisabled}
				>
					{isResending ? (
						<>
							<Loader2 className="mr-2 size-4 animate-spin" />
							Sending...
						</>
					) : (
						buttonText
					)}
				</Button>
				<Button variant="outline" size="lg" className="flex-1" asChild>
					<Link href="/login">
						Back to Sign In
						<ArrowRight className="ml-2 size-4" />
					</Link>
				</Button>
			</div>
			<p className="mb-0 text-center text-muted-foreground">
				Wrong address?{" "}
				<Button
					type="button"
					variant="link"
					className="h-auto min-h-11 p-0 text-base text-primary-text underline decoration-current"
					onClick={onChangeEmail}
				>
					Use a different email
				</Button>
			</p>
		</div>
	);
}

export function ConfirmEmailFooter() {
	return (
		<>
			<div className="pt-6 border-t border-border">
				<p className="text-muted-foreground text-center">
					Need help?{" "}
					<Link
						href="mailto:support@tenantflow.app"
						className="text-primary-text hover:underline font-medium"
					>
						Contact Support
					</Link>
				</p>
			</div>
			<div className="flex-center gap-8 text-caption text-muted-foreground pt-4">
				<div className="flex items-center gap-2">
					<CheckCircle2 className="size-4" />
					<span>Encrypted at rest</span>
				</div>
				<div className="flex items-center gap-2">
					<CheckCircle2 className="size-4" />
					<span>Private to your account</span>
				</div>
			</div>
		</>
	);
}
