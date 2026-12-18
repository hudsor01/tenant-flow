import { Download, LoaderCircle, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { UNAVAILABLE_OUTLINE_BUTTON_CLASSES } from "#components/shared/unavailable-outline-button";
import { Button } from "#components/ui/button";

interface ReportExportButtonProps {
	onExport: () => void;
	/** Why the export is unavailable right now, or null when it can run. */
	unavailableReason: string | null;
	/** The visible text and accessible name; "Export" when omitted. */
	label?: string;
	/** The leading icon, decorative; Download when omitted. */
	icon?: LucideIcon;
	/**
	 * The export is running: the button reads "Exporting..." beside a
	 * spinner and ignores clicks. aria-disabled stays driven by
	 * unavailableReason alone.
	 */
	pending?: boolean;
}

/**
 * The Export control of a report header: the statements' CSV export (cash
 * flow, income statement, balance sheet), which keep the default "Export" and
 * Download icon, and the rent roll's "Export CSV" / "Export PDF" pair, which
 * name their format and pass `pending` while the PDF builds (Phase 66.5
 * UI-12). aria-disabled, not disabled, keeps the tab stop so the reason stays
 * reachable; while it is set the click is ignored and the outline hover
 * cancelled (UNAVAILABLE_OUTLINE_BUTTON_CLASSES).
 */
export function ReportExportButton({
	onExport,
	unavailableReason,
	label = "Export",
	icon: Icon = Download,
	pending = false,
}: ReportExportButtonProps) {
	const reasonId = useId();
	const unavailable = unavailableReason !== null;
	return (
		<>
			<Button
				variant="outline"
				onClick={unavailable || pending ? undefined : onExport}
				aria-disabled={unavailable || undefined}
				aria-describedby={unavailable ? reasonId : undefined}
				className={UNAVAILABLE_OUTLINE_BUTTON_CLASSES}
			>
				{pending ? (
					<>
						<LoaderCircle className="animate-spin" aria-hidden="true" />
						Exporting...
					</>
				) : (
					<>
						<Icon aria-hidden="true" />
						{label}
					</>
				)}
			</Button>
			{unavailable ? (
				<span id={reasonId} className="sr-only">
					{unavailableReason}
				</span>
			) : null}
		</>
	);
}
