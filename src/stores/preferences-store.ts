import { createStore } from "zustand/vanilla";
import { DEFAULT_THEME_MODE } from "#lib/theme-utils";
import type { ThemeMode } from "#types/domain";

/**
 * View types for different entities in the application.
 * - maintenance: 'kanban' (workflow) | 'table' (data-dense)
 * - leases/tenants: locked to 'table' (best practice per UX research)
 */
export type ViewPreferences = {
	maintenance: "kanban" | "table";
};

const DEFAULT_VIEW_PREFERENCES: ViewPreferences = {
	maintenance: "kanban", // Workflow-driven per UX research
};

export type PreferencesState = {
	themeMode: ThemeMode;
	viewPreferences: ViewPreferences;
	setThemeMode: (mode: ThemeMode) => void;
	setViewPreference: <K extends keyof ViewPreferences>(
		entity: K,
		view: ViewPreferences[K],
	) => void;
};

/**
 * LocalStorage key for persisting view preferences (maintenance kanban/table toggle).
 */
export const VIEW_PREFERENCES_STORAGE_KEY = "tenantflow-view-preferences";

/**
 * Get stored view preferences from localStorage.
 * SSR-guarded; validates `maintenance` against known values and merges over defaults
 * so unknown/missing keys degrade gracefully.
 */
export function getStoredViewPreferences(): ViewPreferences | null {
	if (typeof window === "undefined") return null;
	try {
		const stored = localStorage.getItem(VIEW_PREFERENCES_STORAGE_KEY);
		if (!stored) return null;
		const parsed = JSON.parse(stored);
		if (
			parsed &&
			typeof parsed === "object" &&
			["kanban", "table"].includes(parsed.maintenance)
		) {
			return { maintenance: parsed.maintenance };
		}
	} catch {
		// Corrupted value — degrade to defaults
	}
	return null;
}

/**
 * Persist view preferences to localStorage.
 */
export function persistViewPreferences(prefs: ViewPreferences): void {
	if (typeof window === "undefined") return;
	localStorage.setItem(VIEW_PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
}

export const createPreferencesStore = (init?: Partial<PreferencesState>) =>
	createStore<PreferencesState>()((set) => ({
		themeMode: init?.themeMode ?? DEFAULT_THEME_MODE,
		viewPreferences: init?.viewPreferences ?? DEFAULT_VIEW_PREFERENCES,
		setThemeMode: (mode) => set({ themeMode: mode }),
		setViewPreference: (entity, view) =>
			set((state) => {
				const newPrefs = {
					...state.viewPreferences,
					[entity]: view,
				};
				persistViewPreferences(newPrefs);
				return { viewPreferences: newPrefs };
			}),
	}));
