/**
 * usePendingMutations Hook
 * TanStack Query v5 pattern for tracking mutation state globally
 *
 * Uses useMutationState to provide:
 * - Count of pending mutations
 * - List of pending mutation operations
 * - Loading indicator state
 */

import type { MutationCache, QueryClient } from "@tanstack/react-query";
import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { isMutationKey, mutationKeys } from "./mutation-keys";

interface MutationInfo {
	key: readonly string[];
	domain: string;
	operation: string;
}

/**
 * Extract human-readable info from mutation key
 * Key format: ['mutations', 'domain', 'operation']
 */
function describeMutation(key: readonly unknown[]): MutationInfo {
	const [, domain, operation] = key as string[];
	return {
		key: key as readonly string[],
		domain: domain ?? "unknown",
		operation: operation ?? "unknown",
	};
}

/**
 * Format mutation operation for display
 * e.g., "create properties" -> "Creating property..."
 */
function formatOperation(domain: string, operation: string): string {
	const domainSingular = domain.replace(/s$/, "");
	const operationMap: Record<string, string> = {
		save: "Saving transactions",
		createSplit: "Saving expenses",
		remove: "Removing import",
		create: `Creating ${domainSingular}`,
		update: `Updating ${domainSingular}`,
		delete: `Deleting ${domainSingular}`,
		markMovedOut: "Moving out tenant",
		sign: "Signing lease",
		sendForSignature: "Sending for signature",
		terminate: "Terminating lease",
		renew: "Renewing lease",
		markSignedOnPaper: "Marking lease signed",
		markSignedOnPaperBulk: "Marking leases signed",
		markMonthPaidBulk: "Marking leases paid",
		startTrackingBulk: "Starting rent tracking",
		complete: "Completing request",
		assign: "Assigning request",
		uploadImage: "Uploading image",
		deleteImage: "Deleting image",
	};
	return operationMap[operation] ?? `${operation} ${domainSingular}`;
}

/**
 * Track all pending mutations across the application
 *
 * @returns Object with:
 * - mutations: Array of pending mutation info
 * - count: Number of pending mutations
 * - isPending: Boolean if any mutations are pending
 * - operations: Human-readable operation descriptions
 */
export function usePendingMutations() {
	const pendingMutations = useMutationState({
		filters: { status: "pending" },
		select: (mutation) => {
			const key = mutation.options.mutationKey;
			if (!key || !isMutationKey(key)) {
				return null;
			}
			return describeMutation(key);
		},
	});

	// Filter out nulls (mutations without keys)
	const mutations = pendingMutations.filter(
		(m): m is MutationInfo => m !== null,
	);

	return {
		mutations,
		count: mutations.length,
		isPending: mutations.length > 0,
		operations: mutations.map((m) => formatOperation(m.domain, m.operation)),
	};
}

type MutationKeyTable = typeof mutationKeys;

/**
 * Which keyed mutations save the owner's records, one flag per key in
 * `mutationKeys`; the mapped type makes the list exhaustive, so a new key
 * fails typecheck until it is classified here.
 *
 * `false`: nothing of the owner's is being saved, so a failure is not "Not
 * saved". Sign-in and security steps (a wrong MFA code, a rejected password),
 * downloads and exports, Stripe subscription changes, notification read
 * marks, the e-sign actions and the emails to a tenant, which run through an
 * Edge Function (lease-signature, send-tenant-notice, send-tenant-email), can answer
 * 402 with an upgrade prompt, and report their own outcome, and the feedback
 * form's send (send-feedback), which saves none of the owner's records. Each
 * of those still toasts its failure (handleMutationError).
 */
const SAVES_RECORDS: {
	readonly [D in keyof MutationKeyTable]: {
		readonly [O in keyof MutationKeyTable[D]]: boolean;
	};
} = {
	properties: { create: true, update: true, delete: true, deleteImage: true },
	turnovers: { start: true, finish: true, addRepairs: true },
	portfolioImport: {
		save: true,
	},
	bankImports: {
		save: true,
		remove: true,
		match: true,
		undo: true,
		ignore: true,
		forget: true,
	},
	tenants: { create: true, update: true, delete: true, markMovedOut: true },
	leases: {
		create: true,
		update: true,
		sign: false,
		sendForSignature: false,
		cancelSignature: false,
		resendSignature: false,
		finalizeSignature: false,
		terminate: true,
		renew: true,
		markSignedOnPaper: true,
		markSignedOnPaperBulk: true,
		delete: true,
	},
	maintenance: {
		create: true,
		update: true,
		delete: true,
		uploadPhoto: true,
		deletePhoto: true,
	},
	vendors: { create: true, update: true, delete: true },
	units: { create: true, update: true, delete: true },
	documents: { delete: true, upload: true },
	tenantNotices: { send: false },
	propertyKeyDates: {
		create: true,
		update: true,
		complete: true,
		delete: true,
	},
	tenantCommunications: { log: true, delete: true, sendEmail: false },
	feedback: { send: false },
	adminCampaigns: { importSpend: true },
	documentCategories: {
		create: true,
		update: true,
		deleteWithReassign: true,
		reorder: true,
	},
	auth: { logout: false, resetPassword: false, updatePassword: false },
	notifications: { markRead: false, markUnread: false, markAllRead: false },
	profile: {
		update: true,
		uploadAvatar: true,
		deleteAvatar: true,
		updatePhone: true,
	},
	onboarding: { recordTenancy: true },
	mfa: { enroll: false, verify: false, unenroll: false },
	sessions: { revoke: false },
	deposits: {
		record: true,
		deduct: true,
		giveBack: true,
		setMovedOut: true,
		reverse: true,
	},
	rentLedger: {
		recordReceipt: true,
		markMonthPaidBulk: true,
		addLine: true,
		startTracking: true,
		startTrackingBulk: true,
		reverseEntry: true,
	},
	expenses: { create: true, createSplit: true, update: true, delete: true },
	expenseRecurrences: { create: true, update: true, stop: true },
	applications: {
		setStatus: true,
		setNotes: true,
		recordConversion: true,
		delete: true,
		createLink: true,
		revokeLink: true,
	},
	reports: {
		exportFinancialAnalytics: false,
		downloadYearEndPdf: false,
		downloadTaxDocumentPdf: false,
	},
	subscriptions: { cancel: false, reactivate: false },
	ownerNotificationSettings: { update: true },
	ownerEmergencyContact: { update: true, delete: true },
};

const keyId = (key: readonly unknown[]): string => JSON.stringify(key);

/** The saving keys, by their serialized tuple (a mutation carries only that). */
const SAVE_KEY_IDS: ReadonlySet<string> = (() => {
	const ids = new Set<string>();
	for (const domain of Object.keys(mutationKeys) as Array<
		keyof MutationKeyTable
	>) {
		const flags: Record<string, boolean> = SAVES_RECORDS[domain];
		for (const [operation, key] of Object.entries(mutationKeys[domain])) {
			if (flags[operation] === true) ids.add(keyId(key));
		}
	}
	return ids;
})();

interface SaveOutcomeStore {
	subscribe: (onChange: () => void) => () => void;
	getSnapshot: () => boolean;
}

const saveOutcomeStores = new WeakMap<MutationCache, SaveOutcomeStore>();

/**
 * The client's save outcomes, kept outside the mutation cache: a settled
 * mutation is garbage-collected after its gcTime (5 minutes here), and
 * "Not saved" must not quietly turn back into "Saved" while the change is
 * still unsaved.
 *
 * It listens to the cache's `success` and `error` actions, which arrive in
 * the order mutations settle, and keeps the outcome of the latest save to
 * settle, whatever order the saves were submitted in. A later successful
 * save clears a failure: a save the owner abandons (a guard refused it, the
 * dialog was closed) must not leave "Not saved" up for the session, and the
 * failure's own toast already said what went wrong. Outcomes of mutations
 * that are not saves (SAVES_RECORDS) change nothing. One store per cache,
 * for the cache's lifetime: the client lives as long as its QueryProvider,
 * which signing out unmounts (the owner shell's layout gives way to
 * /login's).
 */
function saveOutcomeStore(cache: MutationCache): SaveOutcomeStore {
	const existing = saveOutcomeStores.get(cache);
	if (existing) return existing;

	const listeners = new Set<() => void>();
	let unsaved = false;

	cache.subscribe((event) => {
		if (event.type !== "updated") return;
		const settled = event.action.type;
		if (settled !== "success" && settled !== "error") return;
		const key = event.mutation.options.mutationKey;
		if (!key || !SAVE_KEY_IDS.has(keyId(key))) return;

		const next = settled === "error";
		if (next === unsaved) return;
		unsaved = next;
		for (const listener of listeners) listener();
	});

	const store: SaveOutcomeStore = {
		subscribe: (onChange) => {
			listeners.add(onChange);
			return () => listeners.delete(onChange);
		},
		getSnapshot: () => unsaved,
	};
	saveOutcomeStores.set(cache, store);
	return store;
}

/**
 * Start recording save outcomes the moment the client exists (QueryProvider),
 * before any mutation can settle. The hook below attaches the same store on
 * its first render too, for a client built elsewhere (tests).
 */
export function trackSaveOutcomes(queryClient: QueryClient): void {
	saveOutcomeStore(queryClient.getMutationCache());
}

/**
 * Whether the owner's latest save failed: the most recent mutation to settle
 * under a saving key (see SAVES_RECORDS) errored. Feeds the sync indicator's
 * "Not saved"; the failure's own toast (handleMutationError) still says what
 * went wrong.
 *
 * Dashboard audit 2026-12-12: the indicator said "Saved" the moment a write
 * errored. The first fix read the settled keyed mutations in the cache, so
 * a wrong MFA code or a failed download read as "Not saved", any later
 * success cleared a failure that never saved, attempts were ordered by when
 * they were submitted, not settled, and the flag vanished when the failed
 * mutation was garbage-collected.
 */
export function useLastMutationFailed(): boolean {
	const store = saveOutcomeStore(useQueryClient().getMutationCache());
	return useSyncExternalStore(store.subscribe, store.getSnapshot, () => false);
}
