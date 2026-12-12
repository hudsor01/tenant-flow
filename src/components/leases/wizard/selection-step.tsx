"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertCircle, UserPlus } from "lucide-react";
/**
 * Lease Creation Wizard - Step 1: Selection
 * Property, Unit, and Tenant selection with cascading filters
 *
 * Features:
 * - Cascading property -> unit -> tenant selection
 * - Vacant unit filtering (only shows available units)
 * - Prefill the rent from the selected unit (a seeded unit too)
 * - Inline tenant record creation form
 */
import { useEffect, useRef, useState } from "react";
import {
	Combobox,
	ComboboxAnchor,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItem,
	ComboboxTrigger,
} from "#components/ui/combobox";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { Skeleton } from "#components/ui/skeleton";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { formatCurrency } from "#lib/utils/currency";
import type { SelectionStepData } from "#lib/validation/lease-wizard.schemas";
import { InlineTenantCreate, TenantModeToggle } from "./selection-step-filters";

interface SelectionStepProps {
	data: Partial<SelectionStepData>;
	onChange: (data: Partial<SelectionStepData>) => void;
	/** A unit's rent, to prefill the terms. `onlyIfEmpty` for a unit the
	 * wizard was seeded with, so a rent already typed is never replaced. */
	onUnitSelected?: (
		rentAmount: number | null,
		options?: { onlyIfEmpty: boolean },
	) => void;
	errors?: Partial<Record<string, string>>;
}

const propertyLabel = (p: {
	name: string;
	address_line1: string;
	city: string;
}) => `${p.name} - ${p.address_line1}, ${p.city}`;
/**
 * A unit as the rest of the app names it ("Unit A", "Main House";
 * formatUnitLabel), with its rent, so two similar units are told apart before
 * they are picked (dashboard audit 2026-12-12: the list read "A", "B", "C").
 * The label is the combobox's value, so it stays unique: unit numbers are
 * unique per property.
 */
const unitLabel = (u: {
	unit_number: string | null;
	rent_amount?: number | null;
}) => {
	const name = formatUnitLabel(u.unit_number) ?? "Main Unit";
	return u.rent_amount
		? `${name} · ${formatCurrency(u.rent_amount, {
				minimumFractionDigits: 0,
				maximumFractionDigits: 0,
			})}/mo`
		: name;
};
const tenantLabel = (t: {
	first_name: string | null;
	last_name: string | null;
	email: string | null;
}) => `${t.first_name ?? ""} ${t.last_name ?? ""} (${t.email ?? ""})`.trim();

/** The id of the option a chosen label names. */
function idForLabel<T extends { id: string }>(
	options: readonly T[] | undefined,
	label: (option: T) => string,
	chosen: string,
): string | undefined {
	return options?.find((option) => label(option) === chosen)?.id;
}

/**
 * Dice UI's combobox is built for a value that is its own label: it filters
 * by the value, fills the input with the chosen item's label, and seeds the
 * input from `defaultValue`. With uuid values, typing "Maple" fuzzy-matched
 * letters in ids and dropped Maple Court, and a value the wizard was seeded
 * with (`?property=&unit=&tenant=` from the add-tenant flow) showed an empty
 * input, since only a clicked item sets the input's text (QA 2026-11-29 F24).
 * So each item's value is its label, a choice maps back to its id, and a
 * selection already made seeds `defaultValue`: each combobox mounts only once
 * its options load, so the label is known on its first render.
 */
function seededLabel<T>(
	selected: T | undefined,
	label: (option: T) => string,
): { defaultValue?: string } {
	return selected ? { defaultValue: label(selected) } : {};
}

export function SelectionStep({
	data,
	onChange,
	onUnitSelected,
	errors,
}: SelectionStepProps) {
	const [inviteMode, setInviteMode] = useState(false);

	const {
		data: properties,
		isLoading: propertiesLoading,
		error: propertiesError,
	} = useQuery(propertyQueries.selectOptions());

	const {
		data: units,
		isLoading: unitsLoading,
		error: unitsError,
	} = useQuery(unitQueries.availableByProperty(data.property_id));

	const {
		data: tenants,
		isLoading: tenantsLoading,
		error: tenantsError,
	} = useQuery(tenantQueries.listForLease());

	const selectedProperty = properties?.find((p) => p.id === data.property_id);
	const selectedUnit = units?.find((u) => u.id === data.unit_id);
	const selectedTenant = tenants?.find((t) => t.id === data.primary_tenant_id);
	// A unit the wizard was seeded with prefills the rent once its options
	// load, as a chosen one does, unless a rent is already entered (QA
	// 2026-11-29 F25: only a hand-picked unit prefilled).
	const seededRentPrefilled = useRef(false);
	useEffect(() => {
		if (seededRentPrefilled.current || !selectedUnit) return;
		seededRentPrefilled.current = true;
		onUnitSelected?.(selectedUnit.rent_amount ?? null, { onlyIfEmpty: true });
	}, [selectedUnit, onUnitSelected]);

	const handlePropertyChange = (propertyId: string) => {
		const newData: Partial<SelectionStepData> = { property_id: propertyId };
		if (data.primary_tenant_id) {
			newData.primary_tenant_id = data.primary_tenant_id;
		}
		onChange(newData);
	};

	const handleUnitChange = (unitId: string) => {
		onChange({ ...data, unit_id: unitId });
		const chosen = units?.find((u) => u.id === unitId);
		onUnitSelected?.(chosen?.rent_amount ?? null);
	};

	const handleTenantChange = (tenantId: string) => {
		onChange({ ...data, primary_tenant_id: tenantId });
	};

	return (
		<div className="space-y-6">
			<div>
				<h3 className="text-lg font-medium mb-4">Select Property & Tenant</h3>
				<p className="text-muted-foreground text-sm mb-6">
					Choose the property, unit, and tenant for this lease agreement.
				</p>
			</div>

			<div className="space-y-4">
				{/* Property Selection */}
				<Field data-invalid={Boolean(errors?.property_id)}>
					<FieldLabel id="property-label" htmlFor="property">
						Property *
					</FieldLabel>
					{propertiesLoading ? (
						<Skeleton className="h-10 w-full" />
					) : propertiesError ? (
						<div className="flex items-center gap-2 text-destructive-text text-sm p-3 bg-destructive/10 rounded-md">
							<AlertCircle className="h-4 w-4" />
							Failed to load properties. Please try again.
						</div>
					) : (
						<Combobox
							{...seededLabel(selectedProperty, propertyLabel)}
							onValueChange={(chosen) => {
								const id = idForLabel(properties, propertyLabel, chosen);
								if (id) handlePropertyChange(id);
							}}
						>
							<ComboboxAnchor>
								<ComboboxInput
									id="property"
									aria-labelledby="property-label"
									aria-invalid={Boolean(errors?.property_id)}
									placeholder="Search properties..."
									autoFocus
								/>
								<ComboboxTrigger aria-label="Show properties" />
							</ComboboxAnchor>
							<ComboboxContent aria-labelledby="property-label">
								<ComboboxEmpty>No properties found</ComboboxEmpty>
								{(properties ?? []).map((property) => (
									<ComboboxItem
										key={property.id}
										value={propertyLabel(property)}
									>
										{propertyLabel(property)}
									</ComboboxItem>
								))}
							</ComboboxContent>
						</Combobox>
					)}
					{errors?.property_id ? (
						<FieldError>{errors.property_id}</FieldError>
					) : null}
				</Field>

				{/* Unit Selection */}
				<Field data-invalid={Boolean(errors?.unit_id)}>
					<FieldLabel id="unit-label" htmlFor="unit">
						Unit *
					</FieldLabel>
					{!data.property_id ? (
						<div className="flex items-center gap-2 text-muted-foreground text-sm p-3 bg-muted rounded-md">
							<AlertCircle className="h-4 w-4" />
							Select a property first
						</div>
					) : unitsLoading ? (
						<Skeleton className="h-10 w-full" />
					) : unitsError ? (
						<div className="flex items-center gap-2 text-destructive-text text-sm p-3 bg-destructive/10 rounded-md">
							<AlertCircle className="h-4 w-4" />
							Failed to load units. Please try again.
						</div>
					) : units?.length === 0 ? (
						<div className="flex items-center gap-2 text-muted-foreground text-sm p-3 bg-muted rounded-md">
							<AlertCircle className="h-4 w-4" />
							No available units for this property
						</div>
					) : (
						// E-01: open the list when the input takes focus, not only from the
						// chevron. The property combobox does not: it autofocuses on load.
						<Combobox
							// A new property's units start unchosen.
							key={data.property_id ?? "none"}
							{...seededLabel(selectedUnit, unitLabel)}
							onValueChange={(chosen) => {
								const id = idForLabel(units, unitLabel, chosen);
								if (id) handleUnitChange(id);
							}}
							openOnFocus
						>
							<ComboboxAnchor>
								<ComboboxInput
									id="unit"
									aria-labelledby="unit-label"
									aria-invalid={Boolean(errors?.unit_id)}
									placeholder="Search units..."
								/>
								<ComboboxTrigger aria-label="Show units" />
							</ComboboxAnchor>
							<ComboboxContent aria-labelledby="unit-label">
								<ComboboxEmpty>No units found</ComboboxEmpty>
								{(units ?? []).map((unit) => (
									<ComboboxItem key={unit.id} value={unitLabel(unit)}>
										{unitLabel(unit)}
									</ComboboxItem>
								))}
							</ComboboxContent>
						</Combobox>
					)}
					{errors?.unit_id ? <FieldError>{errors.unit_id}</FieldError> : null}
				</Field>

				{/* Tenant Selection */}
				<Field data-invalid={Boolean(errors?.primary_tenant_id)}>
					<div className="flex items-center justify-between">
						<FieldLabel id="tenant-label" htmlFor="tenant">
							Primary Tenant *
						</FieldLabel>
						<TenantModeToggle
							inviteMode={inviteMode}
							onToggle={() => setInviteMode(!inviteMode)}
						/>
					</div>

					{inviteMode ? (
						<InlineTenantCreate
							propertyId={data.property_id}
							onToggleMode={() => setInviteMode(false)}
							onCreated={handleTenantChange}
						/>
					) : tenantsLoading ? (
						<Skeleton className="h-10 w-full" />
					) : tenantsError ? (
						<div className="flex items-center gap-2 text-destructive-text text-sm p-3 bg-destructive/10 rounded-md">
							<AlertCircle className="h-4 w-4" />
							Failed to load tenants. Please try again.
						</div>
					) : tenants?.length === 0 ? (
						<Empty>
							<EmptyHeader>
								<EmptyMedia variant="icon">
									<UserPlus />
								</EmptyMedia>
								<EmptyTitle>No Tenants Available</EmptyTitle>
								<EmptyDescription className="mb-0">
									{data.property_id
										? 'No tenants added to this property yet. Use "Add New Tenant" above to get started.'
										: 'No tenants found. Use "Add New Tenant" above to get started.'}
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<Combobox
							{...seededLabel(selectedTenant, tenantLabel)}
							onValueChange={(chosen) => {
								const id = idForLabel(tenants, tenantLabel, chosen);
								if (id) handleTenantChange(id);
							}}
							openOnFocus
						>
							<ComboboxAnchor>
								<ComboboxInput
									id="tenant"
									aria-labelledby="tenant-label"
									aria-invalid={Boolean(errors?.primary_tenant_id)}
									placeholder="Search tenants..."
								/>
								<ComboboxTrigger aria-label="Show tenants" />
							</ComboboxAnchor>
							<ComboboxContent aria-labelledby="tenant-label">
								<ComboboxEmpty>No tenants found</ComboboxEmpty>
								{(tenants ?? []).map((tenant) => (
									<ComboboxItem key={tenant.id} value={tenantLabel(tenant)}>
										{tenantLabel(tenant)}
									</ComboboxItem>
								))}
							</ComboboxContent>
						</Combobox>
					)}
					{errors?.primary_tenant_id ? (
						<FieldError>{errors.primary_tenant_id}</FieldError>
					) : null}
				</Field>
			</div>
		</div>
	);
}
