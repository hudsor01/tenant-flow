"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { track } from "#lib/analytics/track";
import { faqAnchor } from "#lib/seo/faq-anchor";
import { cn } from "#lib/utils";

interface FaqItem {
	question: string;
	answer: string;
}

interface FaqsAccordionProps {
	title?: string;
	description?: string;
	category?: string;
	faqs: FaqItem[];
	defaultOpenIndex?: number | null;
	/** Where the list sits, for the funnel's `faq_open` event (SEO audit P14). */
	trackLocation: string;
}

export function FaqsAccordion({
	title,
	description,
	category,
	faqs,
	defaultOpenIndex = null,
	trackLocation,
}: FaqsAccordionProps) {
	const [openIndex, setOpenIndex] = useState<number | null>(defaultOpenIndex);

	// A link to one question (/faq#its-anchor) opens it.
	useEffect(() => {
		const index = faqs.findIndex(
			(faq) => `#${faqAnchor(faq.question)}` === window.location.hash,
		);
		if (index >= 0) setOpenIndex(index);
	}, [faqs]);

	const toggleAccordion = (index: number) => {
		const opening = openIndex !== index;
		setOpenIndex(opening ? index : null);
		const question = faqs[index]?.question;
		if (opening && question) {
			// The server keeps prop values to 120 characters.
			track({
				name: "faq_open",
				props: { question: question.slice(0, 120), location: trackLocation },
			});
		}
	};

	return (
		<section className="mb-16 last:mb-0">
			{/* Category Header - Only show if title/description/category provided */}
			{(title || description || category) && (
				<div className="text-center mb-12">
					{category && (
						<h2
							id={faqAnchor(category)}
							className="scroll-mt-24 typography-h2 mb-8 text-foreground"
						>
							{category}
						</h2>
					)}
					{title && !category && (
						<h2 className="text-foreground mb-4 typography-h2 lg:text-4xl">
							{title}
						</h2>
					)}
					{description && (
						<p className="text-muted-foreground text-lg max-w-2xl mx-auto">
							{description}
						</p>
					)}
				</div>
			)}

			{/* FAQ Items */}
			<div className="space-y-4">
				{faqs.map((faq, index) => {
					const isOpen = openIndex === index;

					return (
						<FaqItem
							key={faq.question}
							faq={faq}
							isOpen={isOpen}
							onToggle={() => toggleAccordion(index)}
						/>
					);
				})}
			</div>
		</section>
	);
}

interface FaqItemProps {
	faq: FaqItem;
	isOpen: boolean;
	onToggle: () => void;
}

function FaqItem({ faq, isOpen, onToggle }: FaqItemProps) {
	const contentRef = useRef<HTMLDivElement>(null);
	const panelId = useId();

	return (
		<div
			id={faqAnchor(faq.question)}
			className="scroll-mt-24 overflow-hidden rounded-lg border border-border bg-card"
		>
			<button
				onClick={onToggle}
				aria-expanded={isOpen}
				aria-controls={panelId}
				className="flex w-full items-center justify-between p-6 text-left transition-colors hover:bg-muted/50 focus:outline-none focus:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
			>
				<h3 className="text-foreground typography-large pr-4">
					{faq.question}
				</h3>
				<ChevronDown
					className={cn(
						"size-5 text-muted-foreground shrink-0 transition-transform duration-fast",
						isOpen && "rotate-180",
					)}
				/>
			</button>

			<div
				ref={contentRef}
				id={panelId}
				role="region"
				className={cn(
					"grid transition-all duration-normal ease-in-out",
					isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
				)}
			>
				<div className="overflow-hidden">
					<div className="px-6 pb-6">
						<div className="border-t border-border pt-4">
							<p className="mb-0 text-muted-foreground leading-relaxed">
								{faq.answer}
							</p>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}
