/**
 * Mutation Keys
 * Centralized mutation key factory for useMutationState tracking
 *
 * Usage:
 * - Add mutationKey to useMutation calls
 * - Use with useMutationState to track pending mutations globally
 */

export const mutationKeys = {
	// Properties
	properties: {
		create: ["mutations", "properties", "create"] as const,
		update: ["mutations", "properties", "update"] as const,
		delete: ["mutations", "properties", "delete"] as const,
		deleteImage: ["mutations", "properties", "deleteImage"] as const,
	},

	// Tenants
	tenants: {
		create: ["mutations", "tenants", "create"] as const,
		update: ["mutations", "tenants", "update"] as const,
		delete: ["mutations", "tenants", "delete"] as const,
		markMovedOut: ["mutations", "tenants", "markMovedOut"] as const,
	},

	// Unit turnovers
	turnovers: {
		start: ["mutations", "turnovers", "start"] as const,
		finish: ["mutations", "turnovers", "finish"] as const,
		addRepairs: ["mutations", "turnovers", "addRepairs"] as const,
	},

	// Leases
	leases: {
		create: ["mutations", "leases", "create"] as const,
		update: ["mutations", "leases", "update"] as const,
		markSignedOnPaper: ["mutations", "leases", "markSignedOnPaper"] as const,
		markSignedOnPaperBulk: [
			"mutations",
			"leases",
			"markSignedOnPaperBulk",
		] as const,
		sign: ["mutations", "leases", "sign"] as const,
		sendForSignature: ["mutations", "leases", "sendForSignature"] as const,
		cancelSignature: ["mutations", "leases", "cancelSignature"] as const,
		resendSignature: ["mutations", "leases", "resendSignature"] as const,
		finalizeSignature: ["mutations", "leases", "finalizeSignature"] as const,
		terminate: ["mutations", "leases", "terminate"] as const,
		renew: ["mutations", "leases", "renew"] as const,
		delete: ["mutations", "leases", "delete"] as const,
	},

	// Maintenance
	maintenance: {
		create: ["mutations", "maintenance", "create"] as const,
		update: ["mutations", "maintenance", "update"] as const,
		delete: ["mutations", "maintenance", "delete"] as const,
		uploadPhoto: ["mutations", "maintenance", "uploadPhoto"] as const,
		deletePhoto: ["mutations", "maintenance", "deletePhoto"] as const,
	},

	// Vendors
	vendors: {
		create: ["mutations", "vendors", "create"] as const,
		update: ["mutations", "vendors", "update"] as const,
		delete: ["mutations", "vendors", "delete"] as const,
	},

	// Units
	units: {
		create: ["mutations", "units", "create"] as const,
		update: ["mutations", "units", "update"] as const,
		delete: ["mutations", "units", "delete"] as const,
	},

	// Documents
	documents: {
		delete: ["mutations", "documents", "delete"] as const,
		upload: ["mutations", "documents", "upload"] as const,
	},

	// Tenant notices (Phase 66.5, ROLL-03): `send` emails a saved late notice
	// (late rent, or an unpaid balance) through the send-tenant-notice Edge
	// Function.
	tenantNotices: {
		send: ["mutations", "tenantNotices", "send"] as const,
	},

	// Tenant communication log (phase 67): `log` and `delete` write the owner's
	// own entries; `sendEmail` goes through the send-tenant-email Edge Function.
	propertyKeyDates: {
		create: ["mutations", "propertyKeyDates", "create"] as const,
		update: ["mutations", "propertyKeyDates", "update"] as const,
		complete: ["mutations", "propertyKeyDates", "complete"] as const,
		delete: ["mutations", "propertyKeyDates", "delete"] as const,
	},
	tenantCommunications: {
		log: ["mutations", "tenantCommunications", "log"] as const,
		delete: ["mutations", "tenantCommunications", "delete"] as const,
		sendEmail: ["mutations", "tenantCommunications", "sendEmail"] as const,
	},

	// Owner feedback (pre-campaign fix list P0-5): `send` posts the /feedback
	// form through the send-feedback Edge Function.
	feedback: {
		send: ["mutations", "feedback", "send"] as const,
	},

	// Admin campaign results (phase 66.8): saves an ad spend export.
	adminCampaigns: {
		importSpend: ["mutations", "adminCampaigns", "importSpend"] as const,
	},

	// Document Categories (v2.6 Phase 66)
	documentCategories: {
		create: ["mutations", "documentCategories", "create"] as const,
		update: ["mutations", "documentCategories", "update"] as const,
		deleteWithReassign: [
			"mutations",
			"documentCategories",
			"deleteWithReassign",
		] as const,
		reorder: ["mutations", "documentCategories", "reorder"] as const,
	},

	// Auth
	auth: {
		logout: ["mutations", "auth", "logout"] as const,
		resetPassword: ["mutations", "auth", "resetPassword"] as const,
		updatePassword: ["mutations", "auth", "updatePassword"] as const,
	},

	// Notifications
	notifications: {
		markRead: ["mutations", "notifications", "markRead"] as const,
		markUnread: ["mutations", "notifications", "markUnread"] as const,
		markAllRead: ["mutations", "notifications", "markAllRead"] as const,
	},

	// Profile
	profile: {
		update: ["mutations", "profile", "update"] as const,
		uploadAvatar: ["mutations", "profile", "uploadAvatar"] as const,
		deleteAvatar: ["mutations", "profile", "deleteAvatar"] as const,
		updatePhone: ["mutations", "profile", "updatePhone"] as const,
	},

	// One spreadsheet for the whole portfolio (phase 75)
	portfolioImport: {
		save: ["mutations", "portfolioImport", "save"] as const,
	},

	// Setup wizard
	onboarding: {
		recordTenancy: ["mutations", "onboarding", "recordTenancy"] as const,
	},

	// MFA
	mfa: {
		enroll: ["mutations", "mfa", "enroll"] as const,
		verify: ["mutations", "mfa", "verify"] as const,
		unenroll: ["mutations", "mfa", "unenroll"] as const,
	},

	// Sessions
	sessions: {
		revoke: ["mutations", "sessions", "revoke"] as const,
	},

	// Bank statement imports (66.7).
	bankImports: {
		save: ["mutations", "bankImports", "save"] as const,
		remove: ["mutations", "bankImports", "remove"] as const,
		match: ["mutations", "bankImports", "match"] as const,
		undo: ["mutations", "bankImports", "undo"] as const,
		ignore: ["mutations", "bankImports", "ignore"] as const,
		forget: ["mutations", "bankImports", "forget"] as const,
	},

	// Security deposits (66.6): append-only, apart from the rent ledger.
	deposits: {
		record: ["mutations", "deposits", "record"] as const,
		deduct: ["mutations", "deposits", "deduct"] as const,
		giveBack: ["mutations", "deposits", "giveBack"] as const,
		setMovedOut: ["mutations", "deposits", "setMovedOut"] as const,
		reverse: ["mutations", "deposits", "reverse"] as const,
	},

	// Rent ledger (v10.0 Phase 55) — append-only bookkeeping. `reverseEntry`
	// covers both reversal RPCs (reverse_charge / reverse_receipt) because they
	// are one user-facing action: post an offsetting entry.
	rentLedger: {
		recordReceipt: ["mutations", "rentLedger", "recordReceipt"] as const,
		markMonthPaidBulk: [
			"mutations",
			"rentLedger",
			"markMonthPaidBulk",
		] as const,
		addLine: ["mutations", "rentLedger", "addLine"] as const,
		startTracking: ["mutations", "rentLedger", "startTracking"] as const,
		startTrackingBulk: [
			"mutations",
			"rentLedger",
			"startTrackingBulk",
		] as const,
		reverseEntry: ["mutations", "rentLedger", "reverseEntry"] as const,
	},

	// Expenses (Phase 66.4, D-23): every expense write, from any entry point
	// (/expenses, property detail, maintenance detail). `delete` is the soft
	// delete to the 'inactive' sentinel.
	expenses: {
		create: ["mutations", "expenses", "create"] as const,
		createSplit: ["mutations", "expenses", "createSplit"] as const,
		update: ["mutations", "expenses", "update"] as const,
		delete: ["mutations", "expenses", "delete"] as const,
	},

	// Recurring expense rules (Phase 66.4, D-12, C-8): `create` is the
	// create_expense_recurrence RPC, `update` the granted columns, `stop` sets
	// `active = false` (final).
	expenseRecurrences: {
		create: ["mutations", "expenseRecurrences", "create"] as const,
		update: ["mutations", "expenseRecurrences", "update"] as const,
		stop: ["mutations", "expenseRecurrences", "stop"] as const,
	},

	// Rental applications (v10.0 Phase 66) — the complete owner write surface.
	// `rental_applications` has no INSERT or UPDATE policy for any role, so every
	// entry here is a SECURITY DEFINER RPC except `delete`, which is the one
	// direct-table write the DELETE policy covers.
	applications: {
		setStatus: ["mutations", "applications", "setStatus"] as const,
		setNotes: ["mutations", "applications", "setNotes"] as const,
		recordConversion: [
			"mutations",
			"applications",
			"recordConversion",
		] as const,
		delete: ["mutations", "applications", "delete"] as const,
		createLink: ["mutations", "applications", "createLink"] as const,
		revokeLink: ["mutations", "applications", "revokeLink"] as const,
	},

	// Reports
	reports: {
		exportFinancialAnalytics: [
			"mutations",
			"reports",
			"export-financial-analytics",
		] as const,
		downloadYearEndPdf: [
			"mutations",
			"reports",
			"download-year-end-pdf",
		] as const,
		downloadTaxDocumentPdf: [
			"mutations",
			"reports",
			"download-tax-document-pdf",
		] as const,
	},

	// Subscriptions
	subscriptions: {
		cancel: ["mutations", "subscriptions", "cancel"] as const,
		reactivate: ["mutations", "subscriptions", "reactivate"] as const,
	},

	// Owner Notification Settings
	ownerNotificationSettings: {
		update: ["mutations", "ownerNotificationSettings", "update"] as const,
	},

	// Emergency Contact (owner-side, public.users)
	ownerEmergencyContact: {
		update: ["mutations", "ownerEmergencyContact", "update"] as const,
		delete: ["mutations", "ownerEmergencyContact", "delete"] as const,
	},
} as const;

/** Check if a key is a mutation key */
export function isMutationKey(key: readonly unknown[]): boolean {
	return key[0] === "mutations";
}
