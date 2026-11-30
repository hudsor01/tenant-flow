"use client";

import { ClipboardCheck, Download, FileText, Table } from "lucide-react";
import { type SubmitEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "#components/ui/button";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { createClient } from "#lib/supabase/client";

type ResourceType = "checklist" | "guide" | "spreadsheet";

interface LeadMagnetCtaProps {
	title: string;
	description: string;
	resourceType: ResourceType;
	downloadUrl: string;
}

const resourceIcons: Record<ResourceType, typeof Download> = {
	checklist: ClipboardCheck,
	guide: FileText,
	spreadsheet: Table,
};

export function LeadMagnetCta({
	title,
	description,
	resourceType,
	downloadUrl,
}: LeadMagnetCtaProps) {
	const inputRef = useRef<HTMLInputElement>(null);
	const emailId = useId();
	const [unlocked, setUnlocked] = useState(false);
	const Icon = resourceIcons[resourceType];

	function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
		e.preventDefault();
		const email = inputRef.current?.value?.trim();
		if (!email) return;

		// Fire-and-forget: subscribe to newsletter but don't block download
		const supabase = createClient();
		supabase.functions
			.invoke("newsletter-subscribe", { body: { email } })
			.catch(() => {
				// Non-fatal — download still unlocked
			});

		setUnlocked(true);
		toast.success("Your download is ready below.");
	}

	return (
		<div className="not-prose my-12 rounded-2xl border border-primary/20 bg-linear-to-br from-primary/5 via-primary/2 to-transparent p-8">
			<div className="flex flex-col gap-4">
				<div className="flex items-center gap-2">
					<Icon className="size-5 text-primary" />
					<p className="mb-0 text-sm font-semibold uppercase tracking-wider text-primary-text">
						Free {resourceType}
					</p>
				</div>
				{/* Styled as a heading but rendered as <p>: this lead-magnet CTA is
				    injected into post bodies, so an <h3> here pollutes each post's
				    heading outline with non-content marketing copy. */}
				<p className="mb-0 text-2xl font-bold text-foreground">{title}</p>
				<p className="mb-0 text-muted-foreground leading-relaxed">
					{description}
				</p>

				{unlocked ? (
					<div className="mt-2">
						<Button asChild>
							<a href={downloadUrl} target="_blank" rel="noopener noreferrer">
								<Download className="size-4 mr-2" />
								Get Free Resource
							</a>
						</Button>
					</div>
				) : (
					<form
						onSubmit={handleSubmit}
						className="mt-2"
						aria-label="Download resource"
					>
						<Field orientation="horizontal" className="gap-2">
							<FieldLabel htmlFor={emailId} className="sr-only">
								Email address
							</FieldLabel>
							<Input
								id={emailId}
								ref={inputRef}
								type="email"
								placeholder="your@email.com"
								required
								className="flex-1"
							/>
							<Button type="submit">Get Free Download</Button>
						</Field>
					</form>
				)}
			</div>
		</div>
	);
}
