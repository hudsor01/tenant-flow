import type { ReactNode } from "react";

interface FormPageProps {
	/** The page's h1: what it creates or edits, in title case ("Add Unit"). */
	title: string;
	description: string;
	children: ReactNode;
}

/**
 * The full-page twin of a create or edit route modal: one column, one h1.
 * The route modal draws the same title and description in its dialog header
 * (`RouteModal`), and the form inside renders no title of its own.
 *
 * QA 2026-11-29 F12/F22/F40/F49: these pages drew h1s at three type sizes
 * (and one h2), in sentence and title case, one with a Back button the
 * others lacked (the header's breadcrumb leads back), in columns from 672px to the
 * full width, some aligned left and some centred; some forms then repeated
 * the heading as a card title.
 */
export function FormPage({ title, description, children }: FormPageProps) {
	return (
		<div className="mx-auto w-full max-w-2xl space-y-6">
			<div>
				<h1 className="typography-h2 tracking-tight">{title}</h1>
				<p className="mb-0 text-muted-foreground">{description}</p>
			</div>
			{children}
		</div>
	);
}
