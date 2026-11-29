/**
 * Maintenance Request Validation Schemas
 *
 * Schema Pattern (Zod 4 Best Practices):
 * - InputSchema: User-provided fields only (no id, created_at, updated_at)
 * - Schema: Full schema = InputSchema.extend({ id, created_at, updated_at })
 * - CreateSchema: InputSchema.omit({ fields_with_server_defaults })
 * - UpdateSchema: InputSchema.partial()
 *
 * IMPORTANT: .omit() only accepts keys that exist in the source schema.
 * Zod 4 throws "Unrecognized key" errors for non-existent keys.
 */

import { z } from "zod";
import { VALIDATION_LIMITS } from "#lib/constants/billing";
import { formatLocalYmd } from "#lib/formatters/date";
import {
	nonEmptyStringSchema,
	nonNegativeNumberSchema,
	positiveNumberSchema,
	requiredCentsAmountStringSchema,
	requiredString,
	uuidSchema,
} from "./common";

// Maintenance priority enum validation
// DB enum values: 'low' | 'normal' | 'medium' | 'high' | 'urgent'
export const maintenancePrioritySchema = z.enum([
	"low",
	"normal",
	"medium",
	"high",
	"urgent",
]);

// Maintenance status enum validation — mirrors the DB
// maintenance_requests_status_check CHECK constraint and the MaintenanceStatus
// union in #types/core (all 7 valid statuses). The kanban drag and the detail
// StatusSelect set "assigned"/"needs_reassignment", so both must validate.
export const maintenanceStatusSchema = z.enum([
	"open",
	"assigned",
	"in_progress",
	"needs_reassignment",
	"completed",
	"cancelled",
	"on_hold",
]);

// Base maintenance request input schema (matches database exactly)
export const maintenanceRequestInputSchema = z.object({
	unit_id: uuidSchema,
	tenant_id: uuidSchema,

	title: nonEmptyStringSchema
		.min(3, "Title must be at least 3 characters")
		.max(100, "Title cannot exceed 100 characters")
		.default("New Maintenance Request"),

	description: nonEmptyStringSchema
		.min(10, "Description must be at least 10 characters")
		.max(
			VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH,
			`Description cannot exceed ${VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH} characters`,
		),

	priority: maintenancePrioritySchema,

	status: maintenanceStatusSchema.default("open"),

	requested_by: uuidSchema.optional(),

	assigned_to: uuidSchema.optional(),

	// One of the owner's vendors (the DB trigger maintenance_request_vendor_rules
	// rejects any other, and moves an open request to assigned).
	vendor_id: uuidSchema.optional(),

	estimated_cost: positiveNumberSchema
		.max(
			VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
			"Estimated cost seems unrealistic",
		)
		.optional(),

	scheduled_date: z.string().optional(),

	completed_at: z.string().optional(),

	inspection_date: z.string().optional(),

	inspection_findings: z
		.string()
		.max(
			VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH,
			`Inspection findings cannot exceed ${VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH} characters`,
		)
		.optional(),

	inspector_id: uuidSchema.optional(),
});

// Full maintenance request schema (includes server-generated fields)
export const maintenanceRequestSchema = maintenanceRequestInputSchema.extend({
	id: uuidSchema,
	created_at: z.string(),
	updated_at: z.string(),
});

// Maintenance request update schema (partial input)
// PROP-05: estimated_cost/scheduled_date/vendor_id are nullable on the UPDATE
// schema only (create/input unchanged) so clearing them sends explicit null and
// nulls the column, instead of omitting and keeping the old value.
export const maintenanceRequestUpdateSchema = maintenanceRequestInputSchema
	.partial()
	.extend({
		id: uuidSchema.optional(),
		status: maintenanceStatusSchema.optional(),
		vendor_id: uuidSchema.nullable().optional(),
		estimated_cost: positiveNumberSchema
			.max(
				VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
				"Estimated cost seems unrealistic",
			)
			.nullable()
			.optional(),
		scheduled_date: z.string().nullable().optional(),
	});

// Maintenance request query schema (for search/filtering)
export const maintenanceRequestQuerySchema = z.object({
	search: z.string().optional(),
	unit_id: uuidSchema.optional(),
	tenant_id: uuidSchema.optional(),
	priority: maintenancePrioritySchema.optional(),
	status: maintenanceStatusSchema.optional(),
	assigned_to: uuidSchema.optional(),
	requested_by: uuidSchema.optional(),
	created_after: z.string().optional(),
	created_before: z.string().optional(),
	scheduled_after: z.string().optional(),
	scheduled_before: z.string().optional(),
	has_cost: z.boolean().optional(),
	min_cost: nonNegativeNumberSchema.optional(),
	max_cost: nonNegativeNumberSchema.optional(),
	sort_by: z
		.enum([
			"created_at",
			"scheduled_date",
			"priority",
			"status",
			"estimated_cost",
		])
		.optional(),
	sort_order: z.enum(["asc", "desc"]).optional().default("asc"),
	page: z.coerce.number().int().positive().default(1),
	limit: z.coerce
		.number()
		.int()
		.positive()
		.max(VALIDATION_LIMITS.API_QUERY_MAX_LIMIT)
		.default(20),
});

// Maintenance request creation schema
// Note: Only omit fields that exist in maintenanceRequestInputSchema (Zod 4 throws for non-existent keys)
export const maintenanceRequestCreateSchema = maintenanceRequestInputSchema
	.omit({
		status: true,
		completed_at: true,
	})
	.extend({
		status: maintenanceStatusSchema.default("open"),
	});

// Maintenance cost update schema
// No actual_cost: spend is the request's expenses, and nothing writes that
// column (66.2-39 parts N and P).
export const maintenanceCostUpdateSchema = z.object({
	estimated_cost: positiveNumberSchema
		.max(
			VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
			"Estimated cost seems unrealistic",
		)
		.optional(),
});

// Maintenance assignment schema
export const maintenanceAssignmentSchema = z.object({
	assigned_to: uuidSchema,
	scheduled_date: z.string().optional(),
});

// Maintenance completion schema
export const maintenanceCompletionSchema = z.object({
	completed_at: z.string().min(1, "Completion date is required"),
	completion_notes: z
		.string()
		.max(
			VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH,
			`Completion notes cannot exceed ${VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH} characters`,
		)
		.optional(),
});

// Maintenance inspection schema
export const maintenanceInspectionSchema = z.object({
	inspection_date: z.string().min(1, "Inspection date is required"),
	inspection_findings: z
		.string()
		.min(1, "Inspection findings are required")
		.max(
			VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH,
			`Inspection findings cannot exceed ${VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH} characters`,
		),
	inspector_id: uuidSchema,
});

// Export types
export type MaintenanceRequestInput = z.infer<
	typeof maintenanceRequestInputSchema
>;
export type MaintenanceRequestUpdateInput = z.infer<
	typeof maintenanceRequestUpdateSchema
>;
export type MaintenanceRequestQuery = z.infer<
	typeof maintenanceRequestQuerySchema
>;
export type MaintenanceRequestCreate = z.infer<
	typeof maintenanceRequestCreateSchema
>;
export type MaintenanceCostUpdate = z.infer<typeof maintenanceCostUpdateSchema>;
export type MaintenanceAssignment = z.infer<typeof maintenanceAssignmentSchema>;
export type MaintenanceCompletion = z.infer<typeof maintenanceCompletionSchema>;
export type MaintenanceInspection = z.infer<typeof maintenanceInspectionSchema>;

// Frontend-specific form schemas
export const maintenanceRequestFormSchema = z.object({
	unit_id: requiredString,
	tenant_id: requiredString,
	title: nonEmptyStringSchema
		.min(3, "Title must be at least 3 characters")
		.max(100, "Title cannot exceed 100 characters"),
	description: requiredString,
	priority: maintenancePrioritySchema,
	requested_by: z.string().optional(),
	estimated_cost: z.string().optional(),
	scheduled_date: z.string().optional(),
});

const maintenanceAssignmentFormSchema = z.object({
	assigned_to: requiredString,
	scheduled_date: z.string().optional(),
});

// Transform functions for form data
export const transformMaintenanceRequestFormData = (
	data: MaintenanceRequestFormData,
) => ({
	unit_id: data.unit_id,
	tenant_id: data.tenant_id,
	title: data.title,
	description: data.description,
	priority: data.priority,
	requested_by: data.requested_by || undefined,
	estimated_cost: data.estimated_cost
		? parseFloat(data.estimated_cost)
		: undefined,
	scheduled_date: data.scheduled_date || undefined,
});

export type MaintenanceRequestFormData = z.infer<
	typeof maintenanceRequestFormSchema
>;
export type MaintenanceAssignmentFormData = z.infer<
	typeof maintenanceAssignmentFormSchema
>;
export type TransformedMaintenanceRequestData = ReturnType<
	typeof transformMaintenanceRequestFormData
>;

/**
 * Per-field validators for the request page's Add Expense dialog, attached as
 * each field's `validators.onChange` so a rule renders inline (A-04).
 * `expenses.amount` is numeric(10,2) dollars, so cents are allowed.
 */
export const expenseFormFieldSchemas = {
	amount: requiredCentsAmountStringSchema("Enter the amount"),
	expense_date: z.string().min(1, "Select the date of the expense"),
};

/**
 * The Schedule Work dialog's date: required, today or later (the owner's local
 * calendar day, matching the date input's `min`).
 */
export const scheduledDateFieldSchema = z
	.string()
	.min(1, { error: "Select a date", abort: true })
	.refine((v) => v >= formatLocalYmd(new Date()), "Pick today or a later date");
