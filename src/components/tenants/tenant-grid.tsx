"use client";

import { Check, Eye, Mail, MapPin, Pencil, Phone, Trash2 } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import { BorderBeam } from "#components/ui/border-beam";
import { Checkbox } from "#components/ui/checkbox";
import { formatPhone } from "#lib/formatters/phone";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import type { TenantItem } from "#types/sections/tenants";
import { TenantLeaseStatusBadge } from "./tenant-table-helpers";

interface TenantGridProps {
	tenants: TenantItem[];
	selectedIds: Set<string>;
	onSelectChange: (ids: string[]) => void;
	onView: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
	onContact: (id: string, method: "email" | "phone") => void;
}

interface TenantCardProps {
	tenant: TenantItem;
	isSelected: boolean;
	onSelect: () => void;
	onView: () => void;
	onEdit: () => void;
	onDelete: () => void;
	onContact: (method: "email" | "phone") => void;
	index: number;
}

function TenantCard({
	tenant,
	isSelected,
	onSelect,
	onView,
	onEdit,
	onDelete,
	onContact,
	index,
}: TenantCardProps) {
	const isActive = tenant.leaseStatus === "active";

	return (
		<BlurFade delay={0.05 + index * 0.03}>
			<div
				className={`bg-card border rounded-lg p-4 transition-all relative overflow-hidden ${
					isSelected ? "border-primary ring-2 ring-primary/20" : "border-border"
				}`}
			>
				{/* Active tenant gets a subtle BorderBeam */}
				{isActive && (
					<BorderBeam
						size={100}
						duration={12}
						colorFrom="color-mix(in oklab, var(--color-primary) 50%, transparent)"
						colorTo="transparent"
					/>
				)}

				{/* Header: Selection + Name */}
				<div className="flex items-start justify-between mb-3">
					<div className="flex items-center gap-3">
						<Checkbox
							checked={isSelected}
							onCheckedChange={() => onSelect()}
							aria-label={`Select ${tenant.fullName ?? "tenant"}`}
						/>
						<button
							onClick={onView}
							className="font-medium text-foreground hover:text-primary-text hover:underline transition-colors text-left"
						>
							{tenant.fullName}
						</button>
						{isActive && (
							<span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-xs font-medium bg-success/10 text-success-text rounded">
								<Check className="w-3 h-3" />
								Active
							</span>
						)}
					</div>
					{/* Read-only lease-status badge */}
					<div className="w-24">
						<TenantLeaseStatusBadge
							status={tenant.leaseStatus}
							ariaLabel={`Lease status for ${tenant.fullName}`}
						/>
					</div>
				</div>

				{/* Contact Info */}
				<div className="space-y-2 mb-4">
					{tenant.email && (
						<button
							onClick={() => onContact("email")}
							className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary-text transition-colors w-full group"
						>
							<Mail className="w-3.5 h-3.5 shrink-0 group-hover:scale-110 transition-transform" />
							<span className="truncate">{tenant.email}</span>
						</button>
					)}
					{tenant.phone && (
						<button
							onClick={() => onContact("phone")}
							className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary-text transition-colors w-full group"
						>
							<Phone className="w-3.5 h-3.5 shrink-0 group-hover:scale-110 transition-transform" />
							<span>{formatPhone(tenant.phone)}</span>
						</button>
					)}
				</div>

				{/* Property/Unit */}
				{tenant.currentProperty && (
					<div className="flex items-start gap-2 text-sm text-muted-foreground mb-4">
						<MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
						<div>
							<p className="mb-0 text-foreground">{tenant.currentProperty}</p>
							{tenant.currentUnit && (
								<p className="mb-0 text-xs">
									{formatUnitLabel(tenant.currentUnit)}
								</p>
							)}
						</div>
					</div>
				)}

				{/* Actions */}
				<div className="flex items-center justify-end gap-1 pt-3 border-t border-border">
					<button
						onClick={onView}
						className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
						aria-label="View tenant details"
						title="View"
					>
						<Eye className="w-4 h-4" />
					</button>
					<button
						onClick={onEdit}
						className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
						aria-label="Edit tenant"
						title="Edit"
					>
						<Pencil className="w-4 h-4" />
					</button>
					<button
						onClick={onDelete}
						className="p-2 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive-text transition-colors"
						aria-label="Delete tenant"
						title="Delete"
					>
						<Trash2 className="w-4 h-4" />
					</button>
				</div>
			</div>
		</BlurFade>
	);
}

export function TenantGrid({
	tenants,
	selectedIds,
	onSelectChange,
	onView,
	onEdit,
	onDelete,
	onContact,
}: TenantGridProps) {
	const toggleSelect = (id: string) => {
		const newSelected = new Set(selectedIds);
		if (newSelected.has(id)) {
			newSelected.delete(id);
		} else {
			newSelected.add(id);
		}
		onSelectChange(Array.from(newSelected));
	};

	return (
		<div className="p-4 overflow-auto max-h-[calc(100vh-400px)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
			{tenants.map((tenant, idx) => (
				<TenantCard
					key={tenant.id}
					tenant={tenant}
					index={idx}
					isSelected={selectedIds.has(tenant.id)}
					onSelect={() => toggleSelect(tenant.id)}
					onView={() => onView(tenant.id)}
					onEdit={() => onEdit(tenant.id)}
					onDelete={() => onDelete(tenant.id)}
					onContact={(method) => onContact(tenant.id, method)}
				/>
			))}
		</div>
	);
}
