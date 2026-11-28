"use client";

import { useForm } from "@tanstack/react-form";
import { addDays } from "date-fns";
import { useState } from "react";
import { z } from "zod";
import { Badge } from "#components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import { formatLocalYmd } from "#lib/formatters/date";
import { BrandingEditor } from "./branding-editor";
import { CustomFieldsEditor } from "./custom-fields-editor";
import { type DynamicField, DynamicForm } from "./dynamic-form";
import { FormBuilderPanel } from "./form-builder-panel";
import { useTemplateDefinition } from "./template-definition";
import { TemplatePreviewPanel } from "./template-preview-panel";
import { maintenanceRequestSchema } from "./template-schemas";
import type { BrandingInfo, CustomField } from "./template-types";
import { useTemplatePdf } from "./use-template-pdf";

const defaultBranding: BrandingInfo = {
	companyName: "TenantFlow Properties",
	logoUrl: null,
	primaryColor: "oklch(0.35 0.08 250)",
};

const priorities = [
	{ value: "low", label: "Low" },
	{ value: "medium", label: "Medium" },
	{ value: "high", label: "High" },
	{ value: "urgent", label: "Urgent" },
];

/**
 * A priority as the request reads it, on the preview and in the generated PDF
 * alike: its label ("Medium"), never the stored value ("medium").
 */
function priorityLabel(value: unknown): string {
	return (
		priorities.find((priority) => priority.value === value)?.label ??
		String(value ?? "")
	);
}

export function MaintenanceRequestTemplate() {
	const [branding, setBranding] = useState(defaultBranding);
	// Two days from today, never a fixed past year (QA 2026-11-28 L-24,
	// decision D16).
	const [preferredDate] = useState(() =>
		formatLocalYmd(addDays(new Date(), 2)),
	);
	const form = useForm({
		defaultValues: {
			propertyName: "Bayview Residences",
			unit: "Unit 3A",
			requesterName: "Sam Rivera",
			requesterPhone: "(510) 555-2200",
			requesterEmail: "sam@email.com",
			priority: "medium",
			preferredDate,
			accessNotes: "Lockbox code 1200, pets in unit.",
			description:
				"Kitchen faucet leaking. Tenant notes water pooling under the sink.",
		},
		validators: {
			// `onChange`, not `onBlur` (D4): a form-level onBlur schema only
			// re-evaluates on blur, so a value set programmatically never refreshes
			// `canSubmit`, and FormApi.handleSubmit early-returns on that stale flag
			// before it revalidates - the submit click then silently does nothing.
			onChange: ({ value }) => {
				const result = maintenanceRequestSchema.safeParse(value);
				if (!result.success) {
					return z.treeifyError(result.error);
				}
				return undefined;
			},
			onSubmitAsync: ({ value }) => {
				const result = maintenanceRequestSchema.safeParse(value);
				if (!result.success) {
					return z.treeifyError(result.error);
				}
				return undefined;
			},
		},
	});
	const [customFields, setCustomFields] = useState<CustomField[]>([]);

	const baseFields: DynamicField[] = [
		{
			name: "propertyName",
			label: "Property name",
			type: "text",
			section: "Request details",
		},
		{
			name: "unit",
			label: "Unit",
			type: "text",
			section: "Request details",
		},
		{
			name: "requesterName",
			label: "Requester name",
			type: "text",
			section: "Request details",
		},
		{
			name: "requesterPhone",
			label: "Requester phone",
			type: "tel",
			section: "Request details",
		},
		{
			name: "requesterEmail",
			label: "Requester email",
			type: "email",
			section: "Request details",
		},
		{
			name: "priority",
			label: "Priority",
			type: "select",
			section: "Request details",
			options: priorities,
		},
		{
			name: "preferredDate",
			label: "Preferred service date",
			type: "date",
			section: "Request details",
			fullWidth: true,
		},
		{
			name: "description",
			label: "Issue description",
			type: "textarea",
			section: "Request details",
			fullWidth: true,
		},
		{
			name: "accessNotes",
			label: "Access instructions",
			type: "textarea",
			section: "Request details",
			fullWidth: true,
		},
	];

	const {
		fields,
		customFields: builderFields,
		setCustomFields: setBuilderFields,
		isSaving: isSavingFields,
		save: saveFields,
	} = useTemplateDefinition("maintenance-request", baseFields, form as never);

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
			templateTitle: "Maintenance Request Form",
			branding,
			customFields,
			clauses: [],
			data: {
				property: {
					name: values.propertyName,
					unit: values.unit,
				},
				requester: {
					name: values.requesterName,
					phone: values.requesterPhone,
					email: values.requesterEmail,
				},
				request: {
					priority: priorityLabel(values.priority),
					preferredDate: values.preferredDate,
					accessNotes: values.accessNotes,
					description: values.description,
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
	} = useTemplatePdf("maintenance-request", getPayload, async () => {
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
						<CardTitle>Request details</CardTitle>
					</CardHeader>
					<CardContent>
						<DynamicForm form={form} fields={fields} />
					</CardContent>
				</Card>

				<CustomFieldsEditor fields={customFields} onChange={setCustomFields} />
				<FormBuilderPanel
					fields={builderFields}
					onChange={setBuilderFields}
					onSave={saveFields}
					isSaving={isSavingFields}
				/>
			</div>

			<TemplatePreviewPanel
				title="Maintenance Request"
				previewUrl={previewUrl}
				isGenerating={isGeneratingPreview}
				isExporting={isExporting}
				onPreview={handlePreview}
				onExport={handleExport}
			>
				<div className="space-y-3">
					<div className="flex items-center gap-2">
						<Badge variant="outline">{form.state.values.propertyName}</Badge>
						<span className="text-sm text-muted-foreground">
							{form.state.values.unit}
						</span>
					</div>
					<p className="text-sm">
						Requester: {form.state.values.requesterName}
					</p>
					<p className="text-sm">
						Priority: {priorityLabel(form.state.values.priority)}
					</p>
					<p className="text-sm">
						Preferred date: {form.state.values.preferredDate}
					</p>
				</div>
			</TemplatePreviewPanel>
		</div>
	);
}
