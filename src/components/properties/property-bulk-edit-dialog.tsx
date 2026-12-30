"use client";

import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Field, FieldLabel } from "#components/ui/field";
import { NativeSelect } from "#components/ui/native-select";
import {
	PROPERTY_STATUS_LABELS,
	PROPERTY_TYPE_OPTIONS,
	type PropertyType,
	toPropertyType,
} from "#lib/constants/status-types";
import type { PropertyStatus } from "#types/core";

interface PropertyBulkEditDialogProps {
	open: boolean;
	selectedCount: number;
	bulkEditStatus: PropertyStatus;
	/** Null when the first selected property's type is outside the set. */
	bulkEditType: PropertyType | null;
	applyBulkStatus: boolean;
	applyBulkType: boolean;
	isSaving: boolean;
	onOpenChange: (open: boolean) => void;
	onStatusChange: (status: PropertyStatus) => void;
	onTypeChange: (type: PropertyType) => void;
	onApplyStatusChange: (apply: boolean) => void;
	onApplyTypeChange: (apply: boolean) => void;
	onSubmit: () => void;
}

export function PropertyBulkEditDialog({
	open,
	selectedCount,
	bulkEditStatus,
	bulkEditType,
	applyBulkStatus,
	applyBulkType,
	isSaving,
	onOpenChange,
	onStatusChange,
	onTypeChange,
	onApplyStatusChange,
	onApplyTypeChange,
	onSubmit,
}: PropertyBulkEditDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Bulk edit properties</DialogTitle>
					<DialogDescription className="mb-0">
						Apply changes to {selectedCount}{" "}
						{selectedCount === 1 ? "property" : "properties"}.
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<div className="space-y-4">
						<div className="flex items-start gap-3">
							<Checkbox
								checked={applyBulkStatus}
								onCheckedChange={(checked) =>
									onApplyStatusChange(Boolean(checked))
								}
								aria-label="Apply status"
							/>
							<Field className="flex-1">
								<FieldLabel htmlFor="bulk-status">Status</FieldLabel>
								<NativeSelect
									id="bulk-status"
									disabled={!applyBulkStatus}
									value={bulkEditStatus}
									onChange={(e) =>
										onStatusChange(e.target.value as PropertyStatus)
									}
									wrapperClassName="w-full"
								>
									{/* No "Inactive": it is what a delete sets, and the app
									    has no way to undo it. */}
									{(["active", "sold"] as const).map((value) => (
										<option key={value} value={value}>
											{PROPERTY_STATUS_LABELS[value]}
										</option>
									))}
								</NativeSelect>
							</Field>
						</div>

						<div className="flex items-start gap-3">
							<Checkbox
								checked={applyBulkType}
								onCheckedChange={(checked) =>
									onApplyTypeChange(Boolean(checked))
								}
								aria-label="Apply property type"
							/>
							<Field className="flex-1">
								<FieldLabel htmlFor="bulk-type">Property type</FieldLabel>
								<NativeSelect
									id="bulk-type"
									disabled={!applyBulkType}
									value={bulkEditType ?? ""}
									onChange={(e) => {
										const type = toPropertyType(e.target.value);
										if (type !== null) onTypeChange(type);
									}}
									wrapperClassName="w-full"
								>
									{bulkEditType === null && (
										<option value="" disabled>
											Select a type
										</option>
									)}
									{PROPERTY_TYPE_OPTIONS.map((option) => (
										<option key={option.value} value={option.value}>
											{option.label}
										</option>
									))}
								</NativeSelect>
							</Field>
						</div>
					</div>
				</DialogBody>
				<DialogFooter>
					<Button
						variant="ghost"
						onClick={() => onOpenChange(false)}
						disabled={isSaving}
					>
						Cancel
					</Button>
					<Button
						onClick={onSubmit}
						disabled={
							isSaving ||
							(!applyBulkStatus && !applyBulkType) ||
							(applyBulkType && bulkEditType === null)
						}
					>
						{isSaving ? "Applying..." : `Apply to ${selectedCount}`}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
