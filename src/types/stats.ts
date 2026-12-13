/**
 * Statistics and Analytics Data Types
 * Consolidated source for all stats, metrics, and statistical aggregations
 */

// Import analytics types for internal use (NO re-export per CLAUDE.md rules)
import type { MetricTrend } from "./analytics";

// Property statistics
export interface PropertyStats {
	total: number;
	occupied: number;
	vacant: number;
	occupancyRate: number;
	totalMonthlyRent: number;
	averageRent: number;
}

// Tenant statistics
export interface TenantStats {
	total: number;
	active: number;
	inactive: number;
	newThisMonth: number;
	pending?: number;
	// Additional fields used by frontend
	totalTenants?: number;
	activeTenants?: number;
	totalRent?: number;
	avgRent?: number;
	recentAdditions?: number;
	withContactInfo?: number;
}

// Unit statistics
export interface UnitStats {
	total: number;
	occupied: number;
	vacant: number;
	maintenance: number;
	averageRent: number;
	available: number;
	occupancyRate: number;
	totalPotentialRent: number;
	totalActualRent: number;
}

// Unit statistics (alternative naming - for API responses)
export interface UnitStatistics {
	totalUnits: number;
	availableUnits: number;
	occupiedUnits: number;
	maintenanceUnits: number;
	averageRent: number;
	// Additional properties needed by tests
	total: number;
	occupied: number;
	vacant: number;
	occupancyRate: number;
}

// Lease statistics
export interface LeaseStats {
	total: number;
	active: number;
	expired: number;
	expiringSoon: number;
	terminated?: number;
	totalMonthlyRent?: number;
	averageRent?: number;
	total_security_deposits?: number;
	expiringLeases?: number;
}

// Lease statistics (alternative naming - for API responses)
export interface LeaseStatistics {
	totalLeases: number;
	activeLeases: number;
	expiredLeases: number;
	pendingLeases: number;
	totalRentRoll: number;
	// Additional properties needed by tests
	total: number;
	active: number;
}

// Maintenance statistics
export interface MaintenanceStats {
	total: number;
	open: number;
	inProgress: number;
	completed: number;
	completedToday: number;
	avgResolutionTime: number;
	/**
	 * Every request by priority, open and closed alike, as
	 * get_dashboard_data_v2 keys them (20261203000149): the
	 * maintenance_requests priority values. It cannot say how many OPEN
	 * requests are urgent (get_maintenance_stats' `urgent` does). The type
	 * said medium/emergency, which the RPC never sends, until the 2026-12-12
	 * dashboard audit found an urgent count reading undefined.
	 */
	byPriority: {
		low: number;
		normal: number;
		high: number;
		urgent: number;
	};
}

export interface MaintenanceAnalyticsData {
	categoryBreakdown?: Record<string, number>;
	statusBreakdown?: Record<string, number>;
	completionRate?: number;
	avgResponseTime?: number;
	avgSatisfaction?: number;
	totalCost?: number;
}

// Dashboard aggregated statistics (comprehensive version)
export interface DashboardStats {
	properties: PropertyStats;
	tenants: TenantStats;
	units: UnitStats;
	leases: LeaseStats;
	maintenance: MaintenanceStats;
	revenue: {
		monthly: number;
		yearly: number;
	};

	totalProperties?: number;
	totalUnits?: number;
	totalTenants?: number;
	totalRevenue?: number;
	occupancyRate?: number;
	maintenanceRequests?: number;
}

// Financial overview and stats types
export interface DashboardFinancialStats {
	totalRevenue: number;
	monthlyRecurring: number;
	occupancyRate: number;
	activeLeases: number;
	totalUnits: number;
	monthlyRevenueFormatted?: string;
	revenueChange?: number;
	monthlyExpensesFormatted?: string;
	monthlyExpenses?: number;
	expenseChange?: number;
	netOperatingIncome?: number;
	noiGrowth?: number;
	profitMargin?: number;
}

// Cache system types
export interface CacheEntry<T = unknown> {
	data: T;
	version: number;
	timestamp: number;
	ttl: number;
	dependencies: string[];
}

export interface CacheStats {
	hits: number;
	misses: number;
	invalidations: number;
	entries: number;
	memoryUsage: number;
	hitRatio: number;
}

// User statistics
export interface UserStats {
	totalUsers: number;
	activeUsers: number;
	newUsersThisMonth: number;
	verifiedUsers: number;
}

// Dashboard trend data (uses MetricTrend from analytics.ts)
export interface DashboardTrendData {
	occupancyRate: MetricTrend;
	activeTenants: MetricTrend;
	monthlyRevenue: MetricTrend;
	openMaintenance: MetricTrend;
}

export interface DashboardTimeSeriesOptions {
	metric:
		| "occupancy_rate"
		| "active_tenants"
		| "monthly_revenue"
		| "total_maintenance"
		| "open_maintenance";
	days?: number;
}
