"use client";

import { useForm } from "@tanstack/react-form";
import { addDays } from "date-fns";
import { useState } from "react";
import { z } from "zod";
import { Badge } from "#components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import { formatLocalYmd } from "#lib/formatters/date";
import { formatTypedAmount } from "#lib/utils/currency";
import { BrandingEditor } from "./branding-editor";
import { ClausesEditor } from "./clauses-editor";
import { CustomFieldsEditor } from "./custom-fields-editor";
import { type DynamicField, DynamicForm } from "./dynamic-form";
import { FormBuilderPanel } from "./form-builder-panel";
import { useTemplateDefinition } from "./template-definition";
import { TemplatePreviewPanel } from "./template-preview-panel";
import { tenantNoticeSchema } from "./template-schemas";
import type { BrandingInfo, ClauseItem, CustomField } from "./template-types";
import { useTemplatePdf } from "./use-template-pdf";

const defaultBranding: BrandingInfo = {
	companyName: "TenantFlow Properties",
	logoUrl: null,
	primaryColor: "oklch(0.35 0.08 250)",
};

const noticeTypes = [
	{ value: "late-rent", label: "Late rent notice" },
	{ value: "lease-violation", label: "Lease violation notice" },
	{ value: "move-out", label: "Move-out notice" },
];

export function TenantNoticeTemplate() {
	const [branding, setBranding] = useState(defaultBranding);
	// Sample dates from today, never a fixed past year (QA 2026-11-28 L-24,
	// decision D16): issued today, due four days later.
	const [sampleDates] = useState(() => {
		const today = new Date();
		return {
			issueDate: formatLocalYmd(today),
			dueDate: formatLocalYmd(addDays(today, 4)),
		};
	});
	const form = useForm({
		defaultValues: {
			noticeType: "late-rent",
			tenantName: "Jordan Lee",
			propertyAddress: "123 Main St, Unit 4, Anytown, TX 75001",
			issueDate: sampleDates.issueDate,
			dueDate: sampleDates.dueDate,
			amountDue: "1850",
			details:
				"Payment has not been received. Please remit immediately to avoid further action.",
		},
		validators: {
			// `onChange`, not `onBlur` (D4): a form-level onBlur schema only
			// re-evaluates on blur, so a value set programmatically never refreshes
			// `canSubmit`, and FormApi.handleSubmit early-returns on that stale flag
			// before it revalidates - the submit click then silently does nothing.
			onChange: ({ value }) => {
				const result = tenantNoticeSchema.safeParse(value);
				if (!result.success) {
					return z.treeifyError(result.error);
				}
				return undefined;
			},
			onSubmitAsync: ({ value }) => {
				const result = tenantNoticeSchema.safeParse(value);
				if (!result.success) {
					return z.treeifyError(result.error);
				}
				return undefined;
			},
		},
	});
	const [customFields, setCustomFields] = useState<CustomField[]>([]);
	const [clauses, setClauses] = useState<ClauseItem[]>([
		{
			id: "notice-1",
			text: "Tenant must cure the issue described above by the cure date shown.",
		},
	]);

	const baseFields: DynamicField[] = [
		{
			name: "noticeType",
			label: "Notice type",
			type: "select",
			section: "Notice details",
			options: noticeTypes,
		},
		{
			name: "issueDate",
			label: "Issue date",
			type: "date",
			section: "Notice details",
		},
		{
			name: "dueDate",
			label: "Cure by",
			type: "date",
			section: "Notice details",
		},
		{
			name: "amountDue",
			label: "Amount due",
			type: "number",
			section: "Notice details",
			placeholder: "$",
		},
		{
			name: "tenantName",
			label: "Tenant name",
			type: "text",
			section: "Notice details",
			fullWidth: true,
		},
		{
			name: "propertyAddress",
			label: "Property address",
			type: "text",
			section: "Notice details",
			fullWidth: true,
		},
		{
			name: "details",
			label: "Notice details",
			type: "textarea",
			section: "Notice details",
			fullWidth: true,
		},
	];

	const {
		fields,
		customFields: builderFields,
		setCustomFields: setBuilderFields,
		isSaving: isSavingFields,
		save: saveFields,
	} = useTemplateDefinition("tenant-notice", baseFields, form as never);

	const getPayload = () => {
		const values = form.state.values as Record<string, unknown>;
		const dynamicFields = builderFields.map((field) => ({
			label: field.label,
			value:
				field.type === "checkbox"
					? values[field.name]
						? "Yes"
						: "No"
					: String(values[field.name] ?? ""),
		}));
		return {
			templateTitle: "Tenant Notice",
			branding,
			customFields,
			clauses,
			data: {
				notice: {
					type: noticeTypes.find((type) => type.value === values.noticeType)
						?.label,
					issueDate: values.issueDate,
					cureDate: values.dueDate,
					amountDue: formatTypedAmount(String(values.amountDue ?? "")),
					details: values.details,
				},
				tenant: {
					name: values.tenantName,
				},
				property: {
					address: values.propertyAddress,
				},
				dynamicFields,
			},
		};
	};

	const {
		previewUrl,
		isGeneratingPreview,
		isExporting,
		handlePreview,
		handleExport,
	} = useTemplatePdf("tenant-notice", getPayload, async () => {
		// FORM-05: run the wired validators (maps zod tree errors onto fields)
		// and gate export on the resulting validity.
		await form.handleSubmit();
		return form.state.isValid;
	});

	return (
		<div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
			<div className="space-y-6">
				<BrandingEditor branding={branding} onChange={setBranding} />

				<Card>
					<CardHeader>
						<CardTitle>Notice details</CardTitle>
					</CardHeader>
					<CardContent>
						<DynamicForm form={form} fields={fields} />
					</CardContent>
				</Card>

				<CustomFieldsEditor fields={customFields} onChange={setCustomFields} />
				<ClausesEditor clauses={clauses} onChange={setClauses} />
				<FormBuilderPanel
					fields={builderFields}
					onChange={setBuilderFields}
					onSave={saveFields}
					isSaving={isSavingFields}
				/>
			</div>

			<TemplatePreviewPanel
				title="Tenant Notice"
				previewUrl={previewUrl}
				isGenerating={isGeneratingPreview}
				isExporting={isExporting}
				onPreview={handlePreview}
				onExport={handleExport}
			>
				<div className="space-y-3">
					<div className="flex items-center gap-2">
						<Badge variant="outline">
							{
								noticeTypes.find(
									(type) => type.value === form.state.values.noticeType,
								)?.label
							}
						</Badge>
						<span className="text-sm text-muted-foreground">
							Issued {form.state.values.issueDate}
						</span>
					</div>
					<p className="text-sm text-muted-foreground">
						{form.state.values.tenantName} • {form.state.values.propertyAddress}
					</p>
					<p className="text-sm">
						Amount due: {formatTypedAmount(form.state.values.amountDue)}
					</p>
					<p className="text-sm">Cure by: {form.state.values.dueDate}</p>
				</div>
			</TemplatePreviewPanel>
		</div>
	);
}
