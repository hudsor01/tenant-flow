"use client";

/**
 * Imports what the ads cost from Meta Ads Manager's CSV export (phase 66.8,
 * CAMP-03). The ad account also holds another business's ads, so each
 * campaign can be left out before anything is saved.
 */

import { Upload } from "lucide-react";
import { useId, useState } from "react";
import { getFileValidationError } from "#components/bulk-import/parse-csv-with-schema";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { useImportAdSpendMutation } from "#hooks/api/use-admin-campaigns";
import { parseLocalYmd } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import { DAY } from "./format-when";
import { parseAdSpend } from "./parse-ad-spend";

type Spend = Extract<ReturnType<typeof parseAdSpend>, { ok: true }>["spend"];

export const formatDay = (ymd: string) =>
	parseLocalYmd(ymd)?.toLocaleDateString(undefined, DAY) ?? ymd;

function ImportForm({ onDone }: { onDone: () => void }) {
	const id = useId();
	const [spend, setSpend] = useState<Spend | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
	const importSpend = useImportAdSpendMutation();

	const read = async (file: File | undefined) => {
		setSpend(null);
		setLeftOut(new Set());
		setRefusal(null);
		if (!file) return;
		const invalid = getFileValidationError(file);
		if (invalid) {
			setRefusal(invalid);
			return;
		}
		const result = parseAdSpend(await file.text());
		if (result.ok) setSpend(result.spend);
		else setRefusal(result.message);
	};

	const kept = spend?.rows.filter((row) => !leftOut.has(row.campaign)) ?? [];
	const total = kept.reduce((sum, row) => sum + row.amount, 0);

	return (
		<>
			<Field>
				<FieldLabel htmlFor={`${id}-file`}>Meta Ads Manager export</FieldLabel>
				<Input
					id={`${id}-file`}
					type="file"
					accept=".csv,text/csv"
					aria-invalid={refusal !== null}
					aria-describedby={refusal ? `${id}-refusal` : undefined}
					onChange={(event) => {
						void read(event.target.files?.[0]);
					}}
				/>
				{refusal ? (
					<p
						id={`${id}-refusal`}
						role="alert"
						className="mb-0 text-sm text-destructive-text"
					>
						{refusal}
					</p>
				) : null}
			</Field>
			{spend ? (
				<fieldset className="space-y-3">
					<legend className="text-sm font-medium text-foreground">
						Campaigns to count
					</legend>
					{spend.campaigns.map((campaign, index) => (
						<div key={campaign.name} className="flex items-start gap-2 text-sm">
							<Checkbox
								id={`${id}-campaign-${index}`}
								className="mt-0.5"
								checked={!leftOut.has(campaign.name)}
								onCheckedChange={(checked) => {
									const next = new Set(leftOut);
									if (checked === true) next.delete(campaign.name);
									else next.add(campaign.name);
									setLeftOut(next);
								}}
							/>
							<FieldLabel
								htmlFor={`${id}-campaign-${index}`}
								className="flex-1 justify-between gap-4 font-normal"
							>
								<span className="wrap-anywhere">{campaign.name}</span>
								<span className="tabular-nums">
									{formatCurrency(campaign.amount)}
								</span>
							</FieldLabel>
						</div>
					))}
					<p className="mb-0 text-sm text-muted-foreground">
						{`This replaces all spend saved for ${formatDay(spend.from)} to ${formatDay(spend.to)}.`}
					</p>
				</fieldset>
			) : null}
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onDone}>
					Cancel
				</Button>
				<Button
					type="button"
					disabled={!spend || kept.length === 0 || importSpend.isPending}
					onClick={() => {
						if (!spend) return;
						importSpend.mutate(
							{ from: spend.from, to: spend.to, rows: kept },
							{ onSuccess: onDone },
						);
					}}
				>
					{importSpend.isPending
						? "Importing..."
						: spend
							? `Import ${formatCurrency(total)}`
							: "Import"}
				</Button>
			</DialogFooter>
		</>
	);
}

export function AdSpendImport() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button type="button" variant="outline" onClick={() => setOpen(true)}>
				<Upload aria-hidden="true" className="size-4" />
				Import ad spend
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Import ad spend</DialogTitle>
						<DialogDescription className="mb-0">
							In Ads Manager, open the Ads tab, add the Campaign name and Ad set
							name columns, set Breakdown to Day, and export as CSV.
						</DialogDescription>
					</DialogHeader>
					<ImportForm onDone={() => setOpen(false)} />
				</DialogContent>
			</Dialog>
		</>
	);
}
