// Tenants Section Types
import type { RefObject } from "react";
import type { LeaseStatus } from "../core";

export interface TenantsProps {
	tenants: TenantItem[];

	selectedTenant?: TenantSectionDetail | undefined;

	onViewTenant: (tenantId: string) => void;
	onEditTenant: (tenantId: string) => void;
	onContactTenant: (tenantId: string, method: "email" | "phone") => void;
	onViewLease: (leaseId: string) => void;
	onDeleteTenant: (tenantId: string) => void;
	onBulkDelete: (tenantIds: string[], onConfirmed: () => void) => void;
	/** The list region, where focus goes after a confirmed delete (C-01). */
	listRegionRef?: RefObject<HTMLDivElement | null>;
	/**
	 * The empty state's Add Your First Tenant button, where focus goes when a
	 * confirmed delete empties the list and the region leaves with it.
	 */
	emptyStateActionRef?: RefObject<HTMLButtonElement | null>;
}

export interface TenantItem {
	id: string;
	userId?: string;
	fullName: string;
	email: string;
	phone?: string;
	avatarUrl?: string;
	status?: UserStatus;
	currentProperty?: string;
	currentUnit?: string;
	leaseStatus?: LeaseStatus;
	leaseId?: string;
	totalPaid: number;
	lastPaymentDate?: string;
}

export interface TenantSectionDetail extends TenantItem {
	firstName?: string;
	lastName?: string;
	dateOfBirth?: string;
	emergencyContactName?: string;
	emergencyContactPhone?: string;
	emergencyContactRelationship?: string;
	identityVerified?: boolean;
	stripeCustomerId?: string;
	currentLease?: CurrentLeaseInfo;
	leaseHistory?: LeaseHistoryItem[];
	createdAt?: string;
	updatedAt?: string;
}

export interface CurrentLeaseInfo {
	id: string;
	propertyName: string;
	unitNumber: string;
	startDate: string;
	endDate: string | null;
	rentAmount: number;
	status?: LeaseStatus;
}

export interface LeaseHistoryItem {
	id: string;
	propertyName: string;
	unitNumber: string;
	startDate: string;
	/** null for a month-to-month lease (QA 2026-11-29 F36). */
	endDate: string | null;
	rentAmount: number;
	status: LeaseStatus;
}

export type UserStatus = "active" | "inactive" | "suspended";
