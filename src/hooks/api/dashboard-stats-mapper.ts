import { z } from "zod";
import { DiagnosticError } from "#lib/diagnostic-error";
import type { DashboardStats } from "#types/stats";

/**
 * A count or sum from get_dashboard_data_v2. An aggregate over no rows may
 * come back null (an `avg`, a `sum`), which reads as 0; a MISSING key fails,
 * so a renamed field surfaces here instead of as `undefined` on screen.
 */
const figure = z
	.number()
	.nullable()
	.transform((value) => value ?? 0);

/**
 * The `stats` object of get_dashboard_data_v2 (20261203000149), key for key.
 * It was cast to DashboardStats unchecked (CLAUDE.md rule #8 asks for a typed
 * mapper at every RPC boundary), and the cast hid that `byPriority` arrives as
 * low/normal/high/urgent while the type said medium/emergency: the urgent
 * count read undefined (dashboard audit 2026-12-12).
 */
const dashboardStatsSchema = z.object({
	properties: z.object({
		total: figure,
		occupied: figure,
		vacant: figure,
		occupancyRate: figure,
		totalMonthlyRent: figure,
		averageRent: figure,
	}),
	tenants: z.object({
		total: figure,
		active: figure,
		inactive: figure,
		newThisMonth: figure,
	}),
	units: z.object({
		total: figure,
		occupied: figure,
		vacant: figure,
		maintenance: figure,
		available: figure,
		averageRent: figure,
		occupancyRate: figure,
		totalPotentialRent: figure,
		totalActualRent: figure,
	}),
	leases: z.object({
		total: figure,
		active: figure,
		expired: figure,
		expiringSoon: figure,
	}),
	maintenance: z.object({
		total: figure,
		open: figure,
		inProgress: figure,
		completed: figure,
		completedToday: figure,
		avgResolutionTime: figure,
		byPriority: z.object({
			low: figure,
			normal: figure,
			high: figure,
			urgent: figure,
		}),
	}),
	revenue: z.object({
		monthly: figure,
		yearly: figure,
	}),
});

/** Validates and narrows get_dashboard_data_v2's `stats`; throws on drift. */
export function mapDashboardStats(raw: unknown): DashboardStats {
	const parsed = dashboardStatsSchema.safeParse(raw);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		throw new DiagnosticError(
			`Unexpected dashboard stats shape at ${issue?.path.join(".") ?? "(root)"}: ${issue?.message ?? "invalid"}`,
		);
	}
	return parsed.data;
}
