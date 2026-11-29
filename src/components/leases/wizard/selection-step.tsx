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
 * - Auto-populate rent/deposit from selected unit
 * - Inline tenant record creation form
 */
import { useState } from "react";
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
import { FieldError } from "#components/ui/field";
import { Label } from "#components/ui/label";
import { Skeleton } from "#components/ui/skeleton";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import type { SelectionStepData } from "#lib/validation/lease-wizard.schemas";
import { InlineTenantCreate, TenantModeToggle } from "./selection-step-filters";

interface SelectionStepProps {
	data: Partial<SelectionStepData>;
	onChange: (data: Partial<SelectionStepData>) => void;
	onUnitSelected?: (rentAmount: number | null) => void;
	errors?: Partial<Record<string, string>>;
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

	const handlePropertyChange = (propertyId: string) => {
		const newData: Partial<SelectionStepData> = { property_id: propertyId };
		if (data.primary_tenant_id) {
			newData.primary_tenant_id = data.primary_tenant_id;
		}
		onChange(newData);
	};

	const handleUnitChange = (unitId: string) => {
		onChange({ ...data, unit_id: unitId });
		const selectedUnit = units?.find((u) => u.id === unitId);
		onUnitSelected?.(selectedUnit?.rent_amount ?? null);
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
				<div className="space-y-2">
					<Label id="property-label" htmlFor="property">
						Property *
					</Label>
					{propertiesLoading ? (
						<Skeleton className="h-10 w-full" />
					) : propertiesError ? (
						<div className="flex items-center gap-2 text-destructive-text text-sm p-3 bg-destructive/10 rounded-md">
							<AlertCircle className="h-4 w-4" />
							Failed to load properties. Please try again.
						</div>
					) : (
						<Combobox
							value={data.property_id ?? ""}
							onValueChange={handlePropertyChange}
						>
							<ComboboxAnchor>
								<ComboboxInput
									id="property"
									aria-labelledby="property-label"
									placeholder="Search properties..."
									autoFocus
								/>
								<ComboboxTrigger aria-label="Show properties" />
							</ComboboxAnchor>
							<ComboboxContent aria-labelledby="property-label">
								<ComboboxEmpty>No properties found</ComboboxEmpty>
								{properties?.map((property) => (
									<ComboboxItem key={property.id} value={property.id}>
										{property.name} - {property.address_line1}, {property.city}
									</ComboboxItem>
								))}
							</ComboboxContent>
						</Combobox>
					)}
					{errors?.property_id ? (
						<FieldError>{errors.property_id}</FieldError>
					) : null}
				</div>

				{/* Unit Selection */}
				<div className="space-y-2">
					<Label id="unit-label" htmlFor="unit">
						Unit *
					</Label>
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
							value={data.unit_id ?? ""}
							onValueChange={handleUnitChange}
							openOnFocus
						>
							<ComboboxAnchor>
								<ComboboxInput
									id="unit"
									aria-labelledby="unit-label"
									placeholder="Search units..."
								/>
								<ComboboxTrigger aria-label="Show units" />
							</ComboboxAnchor>
							<ComboboxContent aria-labelledby="unit-label">
								<ComboboxEmpty>No units found</ComboboxEmpty>
								{units?.map((unit) => (
									<ComboboxItem key={unit.id} value={unit.id}>
										{unit.unit_number || "Main Unit"}
									</ComboboxItem>
								))}
							</ComboboxContent>
						</Combobox>
					)}
					{errors?.unit_id ? <FieldError>{errors.unit_id}</FieldError> : null}
				</div>

				{/* Tenant Selection */}
				<div className="space-y-2">
					<div className="flex items-center justify-between">
						<Label id="tenant-label" htmlFor="tenant">
							Primary Tenant *
						</Label>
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
							value={data.primary_tenant_id ?? ""}
							onValueChange={handleTenantChange}
							openOnFocus
						>
							<ComboboxAnchor>
								<ComboboxInput
									id="tenant"
									aria-labelledby="tenant-label"
									placeholder="Search tenants..."
								/>
								<ComboboxTrigger aria-label="Show tenants" />
							</ComboboxAnchor>
							<ComboboxContent aria-labelledby="tenant-label">
								<ComboboxEmpty>No tenants found</ComboboxEmpty>
								{tenants?.map((tenant) => (
									<ComboboxItem key={tenant.id} value={tenant.id}>
										{tenant.first_name} {tenant.last_name} ({tenant.email})
									</ComboboxItem>
								))}
							</ComboboxContent>
						</Combobox>
					)}
					{errors?.primary_tenant_id ? (
						<FieldError>{errors.primary_tenant_id}</FieldError>
					) : null}
				</div>
			</div>
		</div>
	);
}
