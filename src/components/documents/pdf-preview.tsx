"use client";

import { useEffect, useState } from "react";
import { DiagnosticError } from "#lib/diagnostic-error";
import { createLogger } from "#lib/frontend-logger";

const logger = createLogger({ component: "PdfPreview" });

const PDF_MIME = "application/pdf";
/** How every PDF file starts. */
const PDF_SIGNATURE = "%PDF-";

type PreviewState =
	| { status: "loading" }
	| { status: "ready"; objectUrl: string }
	| { status: "failed" };

/**
 * A stored PDF, shown in Chrome's PDF viewer. The file is fetched and framed
 * as a `blob:` copy, as the template previews are: framed straight from the
 * storage origin, Chrome showed its blocked-page icon (2026-12-20).
 *
 * A blob URL shares the app's origin, so only a file that starts as a PDF is
 * framed, and always typed as one: nothing stored can run as a page here.
 *
 * Mount with `key={src}`: a new URL starts from the loading state.
 */
export function PdfPreview({ src, title }: { src: string; title: string }) {
	const [state, setState] = useState<PreviewState>({ status: "loading" });

	useEffect(() => {
		const controller = new AbortController();
		let objectUrl: string | null = null;

		async function load() {
			try {
				const response = await fetch(src, { signal: controller.signal });
				if (!response.ok) throw new DiagnosticError(`HTTP ${response.status}`);
				const bytes = await response.arrayBuffer();
				if (controller.signal.aborted) return;
				const start = new TextDecoder().decode(
					bytes.slice(0, PDF_SIGNATURE.length),
				);
				if (start !== PDF_SIGNATURE)
					throw new DiagnosticError("not a PDF file");
				objectUrl = URL.createObjectURL(new Blob([bytes], { type: PDF_MIME }));
				setState({ status: "ready", objectUrl });
			} catch (error) {
				if (controller.signal.aborted) return;
				logger.error("PDF preview failed to load", {
					error: error instanceof Error ? error.message : String(error),
				});
				setState({ status: "failed" });
			}
		}
		void load();

		return () => {
			controller.abort();
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [src]);

	if (state.status === "ready") {
		return (
			// No `sandbox`: Chrome refuses to start its PDF viewer in a sandboxed
			// frame (QA 2026-12-13).
			<iframe
				src={state.objectUrl}
				title={title}
				className="w-full h-[70vh] rounded-md max-md:h-[65vh]"
			/>
		);
	}
	return (
		<p role="status" className="mb-0 p-4 text-sm text-muted-foreground">
			{state.status === "loading"
				? "Loading preview..."
				: "Preview unavailable. Download the file to open it."}
		</p>
	);
}
