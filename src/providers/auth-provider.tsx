"use client";

import * as Sentry from "@sentry/nextjs";
import type {
	AuthChangeEvent,
	Session,
	SupabaseClient,
} from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useRef } from "react";
import { mutationKeys } from "#hooks/api/mutation-keys";
import { authKeys } from "#hooks/api/use-auth";
import {
	matchesAnyRoutePrefix,
	PRIVATE_ROUTE_PREFIXES,
} from "#lib/routes/private-routes";
import { createClient } from "#lib/supabase/client";
import {
	authUserQueryOptions,
	setQueryClientRef,
} from "#lib/supabase/get-cached-user";

// Lazy singleton - only created when first accessed at runtime (not during SSG)
let supabaseClient: SupabaseClient | null = null;
function getSupabaseClient(): SupabaseClient {
	if (!supabaseClient) {
		supabaseClient = createClient();
	}
	return supabaseClient;
}

// Auth context for derived state access
interface AuthContextType {
	isAuthenticated: boolean;
	isLoading: boolean;
	session: Session | null | undefined;
	user: Session["user"] | null | undefined;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthStoreProvider = ({ children }: { children: ReactNode }) => {
	const queryClient = useQueryClient();
	// Prevent duplicate listeners in React Strict Mode
	const listenerSetupRef = useRef(false);

	// Register the QueryClient for getCachedUser() in non-React contexts WHILE
	// rendering, not in an effect: children's queries start in their own
	// effects, which run before this component's, so a ref set in an effect
	// missed the first wave of queryFns and each sent its own getUser()
	// (QA 2026-11-28 API-02). Idempotent, so a re-render repeats it harmlessly.
	setQueryClientRef(queryClient);

	// Official Supabase onAuthStateChange pattern with React Query integration
	useEffect(() => {
		// Prevent setting up multiple listeners in React Strict Mode
		if (listenerSetupRef.current) {
			return;
		}
		listenerSetupRef.current = true;

		const {
			data: { subscription },
		} = getSupabaseClient().auth.onAuthStateChange(
			(event: AuthChangeEvent, session: Session | null) => {
				// Official Supabase pattern: handle auth state changes
				if (event === "SIGNED_OUT") {
					queryClient.setQueryData(authKeys.session(), null);
					queryClient.setQueryData(authKeys.user(), null);
					const signingOutHere =
						queryClient.isMutating({ mutationKey: mutationKeys.auth.logout }) +
							queryClient.isMutating({
								mutationKey: mutationKeys.sessions.revoke,
							}) >
						0;
					const onOwnerPage = matchesAnyRoutePrefix(
						window.location.pathname,
						PRIVATE_ROUTE_PREFIXES,
					);
					// This client ends with the page being left. Until then a page
					// that renders again must not ask for its data with no session.
					if (signingOutHere || onOwnerPage) {
						const defaults = queryClient.getDefaultOptions();
						queryClient.setDefaultOptions({
							...defaults,
							queries: { ...defaults.queries, enabled: false },
						});
					}
					// Everything the signed-out owner loaded goes, which also empties
					// the copy saved in this browser: the next account here must not
					// be shown it while its own loads.
					queryClient.getQueryCache().clear();
					// A sign-out in another tab, or on another device, reaches this tab
					// too. It would keep the owner's page on screen, so load it again:
					// the proxy sends it to /login. The sign-out this tab sent goes
					// there by itself.
					if (onOwnerPage && !signingOutHere) window.location.reload();
					// STATE-02: reset all Zustand stores to prevent cross-user state leakage
					import("#stores/reset-all-stores").then(({ resetAllStores }) =>
						resetAllStores(),
					);
				} else if (session) {
					queryClient.setQueryData(authKeys.session(), session);
					queryClient.setQueryData(authKeys.user(), session.user);
				}
			},
		);

		return () => {
			subscription.unsubscribe();
			listenerSetupRef.current = false;
		};
	}, [queryClient]);

	// Server-validated user fetch (AUTH-03: getUser() instead of getSession())
	// The same query getCachedUser() fetches through, so a cache miss is one
	// getUser() call for the provider and every queryFn together.
	const { data: user, isLoading: isUserLoading } = useQuery(
		authUserQueryOptions(),
	);

	// Set Sentry user context for error tracking: the id only. Sentry counts
	// affected users by id; the email would send the owner's PII to a third
	// party, which every Sentry.init here opts out of (`dataCollection`).
	useEffect(() => {
		if (user) {
			Sentry.setUser({ id: user.id });
			// Set role tag for filtering errors by user type (owner vs tenant)
			const role = user.app_metadata?.role as string | undefined;
			if (role) {
				Sentry.setTag("user.role", role);
			}
		} else {
			Sentry.setUser(null);
			Sentry.setTag("user.role", undefined);
		}
	}, [user]);

	const isLoading = isUserLoading;

	const authState: AuthContextType = {
		session: undefined,
		isAuthenticated: !!user,
		isLoading,
		user,
	};

	return (
		<AuthContext.Provider value={authState}>{children}</AuthContext.Provider>
	);
};

export function useAuth() {
	const context = useContext(AuthContext);

	if (!context) {
		throw new Error("useAuth must be used within AuthStoreProvider");
	}

	return context;
}
