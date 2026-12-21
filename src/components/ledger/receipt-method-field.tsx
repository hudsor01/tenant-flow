"use client";

/**
 * How a payment was received, shared by the record receipt dialog and the
 * rent roll's bulk Mark paid. Free text with suggested labels: these are words
 * an owner writes on a paper ledger, not payment rails, so picking one fills
 * the input and nothing else. Mounts inside `form.AppField`, as
 * `LedgerDateField` does.
 */

import { Tag } from "lucide-react";
import { Button } from "#components/ui/button";
import { IconInputField } from "#lib/forms/fields/icon-input-field";
import { useFieldContext } from "#lib/forms/form-contexts";

const METHOD_SUGGESTIONS = [
	"Cash",
	"Check",
	"Zelle",
	"Venmo",
	"ACH (manual)",
	"Money order",
	"Other",
] as const;

export function ReceiptMethodField() {
	const field = useFieldContext<string>();
	return (
		<div className="space-y-2">
			<IconInputField
				label="Method"
				icon={Tag}
				placeholder="Cash, check, Zelle"
				maxLength={40}
				description="A label only: cash, check, Zelle. TenantFlow does not move money."
			/>
			<div className="flex flex-wrap gap-2">
				{METHOD_SUGGESTIONS.map((suggestion) => (
					<Button
						key={suggestion}
						type="button"
						variant="outline"
						size="sm"
						onClick={() => field.handleChange(suggestion)}
					>
						{suggestion}
					</Button>
				))}
			</div>
		</div>
	);
}
