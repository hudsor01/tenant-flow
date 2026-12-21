import { useSelector } from "@tanstack/react-form";
import { Plus } from "lucide-react";
import type { ChangeEvent } from "react";

import { Button } from "#components/ui/button";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { Input } from "#components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Textarea } from "#components/ui/textarea";
import { useAllTenants } from "#hooks/api/use-tenant";
import type { useMaintenanceForm } from "#hooks/use-maintenance-form";
import { MAINTENANCE_PRIORITY_OPTIONS } from "#lib/constants/status-types";
import { formatUnitName } from "#lib/formatters/unit-label";
import { DateInputWithYearMessage } from "#lib/forms/fields/date-input";
import {
	optionalWholeDollarStringSchema,
	requiredUuidSelectionSchema,
} from "#lib/validation/common";
import { dateYearSchema } from "#lib/validation/date-year";
import { maintenanceRequestCreateSchema } from "#lib/validation/maintenance";
import type { MaintenancePriority, Property, Unit } from "#types/core";
import { VendorFormDialog } from "./vendor-form-dialog";
import { VendorSelect } from "./vendor-select";

// B-07: the form stores "" until a unit/tenant is picked, so the create
// schema's bare uuid rule ("Invalid UUID format") would be the empty-field
// message. Both stay required: maintenance_requests.unit_id/tenant_id are
// NOT NULL.
const unitSelectionSchema = requiredUuidSelectionSchema("Select a unit");
const tenantSelectionSchema = requiredUuidSelectionSchema(
	"Select the tenant who reported this",
);

interface MaintenanceFormFieldsProps {
	form: ReturnType<typeof useMaintenanceForm>;
	propertiesData: Property[] | undefined;
	unitsByProperty: Map<string, Unit[]>;
	/** The edited request's vendor name, for a vendor no longer active. */
	currentVendorName?: string | null | undefined;
}

/**
 * The lease statuses whose tenants live in (or are moving into) the unit, so
 * the tenant picker offers them for the unit's requests (QA 2026-11-29 F40).
 */
const UNIT_LEASE_STATUSES: ReadonlySet<string> = new Set([
	"active",
	"pending_signature",
]);

const TENANT_HINT_ID = "tenant_id-hint";

export function MaintenanceFormFields({
	form,
	propertiesData,
	unitsByProperty,
	currentVendorName,
}: MaintenanceFormFieldsProps) {
	// Tenant picker (Session 11 P2 #12, cycle-1 + cycle-2 review):
	// useAllTenants() pages over all rows so the dropdown is truly
	// unbounded (PostgREST max_rows = 1000 cap handled inside the
	// factory). Sort alphabetically by full name; first_name and
	// last_name are both string|null on TenantWithLeaseInfo, so the
	// comparator coerces nulls to "" before joining (a literal "null"
	// or "undefined" in a template literal would mis-sort).
	const { data: allTenants } = useAllTenants();
	const fullName = (t: NonNullable<typeof allTenants>[number]): string =>
		`${t.first_name ?? ""} ${t.last_name ?? ""}`.trim();
	// An option's text is its name: a tenant saved with only `name` (or only
	// an email) rendered an empty option, which axe's aria-toggle-field-name
	// failed on the open tenant list (66.2-39 fix round 4, Part 8h).
	const optionLabel = (t: NonNullable<typeof allTenants>[number]): string =>
		fullName(t) || t.name?.trim() || t.email?.trim() || "Unnamed tenant";
	const tenants = [...(allTenants ?? [])].sort((a, b) => {
		const nameA = fullName(a);
		const nameB = fullName(b);
		// Push fully-empty rows (no first or last name) to the bottom;
		// tiebreak by email when one side has a name and the other does not.
		if (!nameA && !nameB)
			return (a.email ?? a.id).localeCompare(b.email ?? b.id);
		if (!nameA) return 1;
		if (!nameB) return -1;
		return nameA.localeCompare(nameB);
	});

	// QA 2026-11-29 F40: the picker listed every tenant, so a request could
	// name a tenant who has never lived in the unit. It offers the tenants on
	// the chosen unit's active or pending leases, plus, while the unit is the
	// one the edited request was saved with, the tenant it was saved with
	// (whose lease may have ended since).
	const savedUnitId = form.options.defaultValues?.unit_id ?? "";
	const savedTenantId = form.options.defaultValues?.tenant_id ?? "";
	const tenantsForUnit = (unitId: string) =>
		unitId
			? tenants.filter(
					(tenant) =>
						(unitId === savedUnitId && tenant.id === savedTenantId) ||
						(tenant.leases ?? []).some(
							(lease) =>
								lease.unit_id === unitId &&
								UNIT_LEASE_STATUSES.has(lease.status),
						),
				)
			: [];
	const unitId = useSelector(form.store, (state) => state.values.unit_id);
	const unitTenants = tenantsForUnit(unitId);
	const tenantHint = !unitId
		? "Choose the unit first; its tenants are listed here."
		: unitTenants.length === 0
			? "This unit has no tenant on an active or pending lease."
			: null;

	return (
		<>
			{/* Unit Selection */}
			{/* FORMFIX-05: required-field validators so empty/invalid
			    unit/title/description surface FIELD errors before the mutation (no
			    raw PostgREST uuid error). Field-level only — the whole schema must
			    not validate the string-typed estimated_cost. */}
			<form.Field
				name="unit_id"
				validators={{
					onChange: unitSelectionSchema,
					onSubmit: unitSelectionSchema,
				}}
				listeners={{
					// A new unit keeps the picked tenant only when they are on its
					// leases; otherwise it picks the unit's one tenant, or none.
					onChange: ({ value }) => {
						const options = tenantsForUnit(value);
						const current = form.getFieldValue("tenant_id");
						if (options.some((tenant) => tenant.id === current)) return;
						form.setFieldValue(
							"tenant_id",
							options.length === 1 ? (options[0]?.id ?? "") : "",
							{ dontUpdateMeta: true },
						);
					},
				}}
			>
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						// min-w-0: the form's grid is one auto track, and a Select value is
						// nowrap, so a long one (a unit or tenant name) would widen the track
						// past the dialog at 320 instead of clipping in its trigger.
						// The label names the trigger through htmlFor alone: QA 2026-11-29
						// F40 read "Unit * Unit *" while aria-labelledby pointed at the
						// same label too.
						<Field data-invalid={isInvalid} className="min-w-0">
							<FieldLabel htmlFor="unit_id">Unit *</FieldLabel>
							<Select
								value={field.state.value ?? ""}
								onValueChange={field.handleChange}
							>
								<SelectTrigger
									id="unit_id"
									aria-invalid={isInvalid}
									className="w-full justify-between"
								>
									<SelectValue placeholder="Select unit" />
								</SelectTrigger>
								<SelectContent>
									{propertiesData?.map((property: Property) => {
										const propertyUnits =
											unitsByProperty.get(property.id) ?? [];
										if (propertyUnits.length === 0) return null;
										return (
											<div key={property.id}>
												<div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
													{property.name}
												</div>
												{propertyUnits.map((unit: Unit) => (
													<SelectItem key={unit.id} value={unit.id}>
														{formatUnitName(unit.unit_number)}
													</SelectItem>
												))}
											</div>
										);
									})}
								</SelectContent>
							</Select>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>

			{/* Tenant — pick by name; form stores the tenant.id */}
			<form.Field
				name="tenant_id"
				validators={{
					onChange: tenantSelectionSchema,
					onSubmit: tenantSelectionSchema,
				}}
			>
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid} className="min-w-0">
							<FieldLabel htmlFor="tenant_id">Tenant *</FieldLabel>
							<Select
								value={field.state.value ?? ""}
								onValueChange={field.handleChange}
								disabled={!unitId}
							>
								<SelectTrigger
									id="tenant_id"
									aria-invalid={isInvalid}
									aria-describedby={tenantHint ? TENANT_HINT_ID : undefined}
									className="w-full justify-between"
								>
									<SelectValue placeholder="Select tenant" />
								</SelectTrigger>
								<SelectContent>
									{unitTenants.map((tenant) => (
										<SelectItem key={tenant.id} value={tenant.id}>
											{optionLabel(tenant)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{tenantHint && (
								<FieldDescription id={TENANT_HINT_ID}>
									{tenantHint}
								</FieldDescription>
							)}
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>

			{/* Title Field */}
			<form.Field
				name="title"
				validators={{
					// .unwrap() strips the schema's .default() so the validator's input
					// type is `string` (not `string | undefined`) — the checks
					// (trim/min/max + messages) are preserved.
					onChange: maintenanceRequestCreateSchema.shape.title.unwrap(),
					onSubmit: maintenanceRequestCreateSchema.shape.title.unwrap(),
				}}
			>
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid}>
							<FieldLabel htmlFor="title">Title *</FieldLabel>
							<Input
								id="title"
								name="title"
								autoFocus
								placeholder="Kitchen faucet leak"
								value={field.state.value ?? ""}
								onChange={(e: ChangeEvent<HTMLInputElement>) =>
									field.handleChange(e.target.value)
								}
								onBlur={field.handleBlur}
								aria-invalid={isInvalid}
							/>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>

			{/* Description Field */}
			<form.Field
				name="description"
				validators={{
					onChange: maintenanceRequestCreateSchema.shape.description,
					onSubmit: maintenanceRequestCreateSchema.shape.description,
				}}
			>
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid}>
							<FieldLabel htmlFor="description">Description *</FieldLabel>
							<Textarea
								id="description"
								name="description"
								placeholder="Describe the issue in detail"
								rows={4}
								value={field.state.value ?? ""}
								onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
									field.handleChange(e.target.value)
								}
								onBlur={field.handleBlur}
								aria-invalid={isInvalid}
							/>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>

			{/* Priority Field */}
			<form.Field name="priority">
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid}>
							<FieldLabel htmlFor="priority">Priority *</FieldLabel>
							<Select
								value={field.state.value ?? ""}
								onValueChange={(value: string) =>
									field.handleChange(value as MaintenancePriority)
								}
							>
								<SelectTrigger aria-invalid={isInvalid} id="priority">
									<SelectValue placeholder="Select priority level" />
								</SelectTrigger>
								<SelectContent>
									{MAINTENANCE_PRIORITY_OPTIONS.map((option) => (
										<SelectItem key={option.value} value={option.value}>
											{option.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>

			{/* Vendor — one of the owner's active vendors, or none */}
			<form.Field name="vendor_id">
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid} className="min-w-0">
							<FieldLabel htmlFor="vendor_id">Vendor (optional)</FieldLabel>
							<div className="flex flex-wrap gap-2">
								<VendorSelect
									id="vendor_id"
									aria-invalid={isInvalid}
									value={field.state.value || null}
									currentVendorName={currentVendorName}
									onChange={(vendorId) => field.handleChange(vendorId ?? "")}
									className="w-auto min-w-48 flex-1"
								/>
								<VendorFormDialog
									onCreated={(vendor) => field.handleChange(vendor.id)}
									trigger={
										<Button type="button" variant="outline">
											<Plus className="size-4" aria-hidden="true" />
											Add a vendor
										</Button>
									}
								/>
							</div>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>

			{/* Estimated Cost Field */}
			{/* maintenance_requests.estimated_cost is an integer (whole-dollar)
			    column. The field value is a STRING, so attach the string-based
			    whole-dollar validator (a number schema would type-mismatch);
			    empty stays valid because the cost is optional. */}
			<form.Field
				name="estimated_cost"
				validators={{
					onChange: optionalWholeDollarStringSchema,
					onSubmit: optionalWholeDollarStringSchema,
				}}
			>
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid}>
							<FieldLabel htmlFor="estimated_cost">
								Estimated Cost (optional)
							</FieldLabel>
							<Input
								id="estimated_cost"
								name="estimated_cost"
								type="number"
								min="0"
								step="1"
								placeholder="0"
								value={field.state.value ?? ""}
								onChange={(e: ChangeEvent<HTMLInputElement>) =>
									field.handleChange(e.target.value)
								}
								onBlur={field.handleBlur}
								aria-invalid={isInvalid}
							/>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>

			{/* Scheduled Date Field */}
			<form.Field
				name="scheduled_date"
				validators={{
					onChange: dateYearSchema(form.options.defaultValues?.scheduled_date),
				}}
			>
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid}>
							<FieldLabel htmlFor="scheduled_date">
								Scheduled Date (optional)
							</FieldLabel>
							<DateInputWithYearMessage
								id="scheduled_date"
								name="scheduled_date"
								value={field.state.value ?? ""}
								onChange={(e: ChangeEvent<HTMLInputElement>) =>
									field.handleChange(e.target.value)
								}
								onBlur={field.handleBlur}
							/>
						</Field>
					);
				}}
			</form.Field>
		</>
	);
}
