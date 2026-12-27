/**
 * Property key dates (phase 69, COMPLY-01): when the insurance ends, a license
 * renews, property tax is due or an inspection is due.
 *
 * One row is one obligation and `due_date` is its next date. Marking it done
 * goes through `complete_property_key_date`, which moves a repeating date on
 * and closes a one-time one; it is given the date on screen, so a second click
 * or a page left open changes nothing (P0002, `isKeyDateMoved`).
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { addDays } from "date-fns";
import { noPlaceholder, QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { DiagnosticError } from "#lib/diagnostic-error";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { asRow, nullableString, requireString } from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { uuidSchema } from "#lib/validation/common";
import {
	KEY_DATE_KINDS,
	type KeyDateFormValues,
	NO_DOCUMENT,
} from "#lib/validation/property-key-dates";
import type { Tables, TablesInsert } from "#types/supabase";
import { mutationKeys } from "../mutation-keys";

/** How far ahead the dashboard looks. */
export const KEY_DATE_WINDOW_DAYS = 60;
/** The most the dashboard reads; its count is the whole window's. */
const UPCOMING_LIMIT = 100;
/** The most one property lists. */
const PROPERTY_LIMIT = 200;

export type PropertyKeyDate = Pick<
	Tables<"property_key_dates">,
	| "id"
	| "property_id"
	| "label"
	| "due_date"
	| "repeat_months"
	| "notes"
	| "document_id"
	| "completed_on"
	| "last_completed_on"
> & { kind: (typeof KEY_DATE_KINDS)[number] };

export type UpcomingKeyDate = PropertyKeyDate & { property_name: string };

const KEY_DATE_SELECT =
	"id, property_id, kind, label, due_date, repeat_months, notes, document_id, completed_on, last_completed_on" as const;

function mapKeyDate(raw: unknown): PropertyKeyDate {
	const mapper = "mapKeyDate";
	const row = asRow(mapper, raw);
	const kind = KEY_DATE_KINDS.find((value) => value === row.kind);
	const repeat = row.repeat_months ?? null;
	if (!kind || (repeat !== null && typeof repeat !== "number")) {
		throw new DiagnosticError(`${mapper}: invalid kind or repeat_months`);
	}
	return {
		id: requireString(mapper, row, "id"),
		property_id: requireString(mapper, row, "property_id"),
		kind,
		label: nullableString(mapper, row, "label"),
		due_date: requireString(mapper, row, "due_date"),
		repeat_months: repeat,
		notes: nullableString(mapper, row, "notes"),
		document_id: nullableString(mapper, row, "document_id"),
		completed_on: nullableString(mapper, row, "completed_on"),
		last_completed_on: nullableString(mapper, row, "last_completed_on"),
	};
}

function mapUpcomingKeyDate(raw: unknown): UpcomingKeyDate {
	const mapper = "mapUpcomingKeyDate";
	const property = asRow(mapper, asRow(mapper, raw).properties);
	return {
		...mapKeyDate(raw),
		property_name: requireString(mapper, property, "name"),
	};
}

/** The columns the form writes; an emptied field clears its column. */
function keyDateColumns(values: KeyDateFormValues) {
	return {
		kind: values.kind,
		label: values.label || null,
		due_date: values.due_date,
		repeat_months: values.repeat === "none" ? null : Number(values.repeat),
		notes: values.notes || null,
		document_id: values.document_id === NO_DOCUMENT ? null : values.document_id,
	};
}

/** The date was marked done or moved since this page read it. */
export function isKeyDateMoved(error: unknown): boolean {
	return (
		typeof error === "object" &&
		error !== null &&
		"code" in error &&
		error.code === "P0002"
	);
}

export const propertyKeyDateKeys = {
	all: ["property-key-dates"] as const,
	property: (propertyId: string) =>
		[...propertyKeyDateKeys.all, "property", propertyId] as const,
	upcoming: (today: string) =>
		[...propertyKeyDateKeys.all, "upcoming", today] as const,
};

export const propertyKeyDateQueries = {
	/** One property's dates: open ones by due date, then finished ones. */
	property: (propertyId: string) =>
		queryOptions({
			// Keyed by one record: no other record's result stands in.
			placeholderData: noPlaceholder,
			queryKey: propertyKeyDateKeys.property(propertyId),
			queryFn: async (): Promise<PropertyKeyDate[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("property_key_dates")
					.select(KEY_DATE_SELECT)
					.eq("property_id", propertyId)
					.order("completed_on", { ascending: false, nullsFirst: true })
					.order("due_date", { ascending: true })
					.order("id", { ascending: true })
					.limit(PROPERTY_LIMIT);
				if (error) handlePostgrestError(error, "property key dates");
				return (data ?? []).map(mapKeyDate);
			},
			enabled: uuidSchema.safeParse(propertyId).success,
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	/** Every property's open dates that are overdue or inside the window. */
	upcoming: (today: string) =>
		queryOptions({
			queryKey: propertyKeyDateKeys.upcoming(today),
			queryFn: async (): Promise<{
				rows: UpcomingKeyDate[];
				total: number;
			}> => {
				const supabase = createClient();
				const end = formatLocalYmd(
					addDays(parseLocalYmd(today) ?? new Date(), KEY_DATE_WINDOW_DAYS),
				);
				const { data, error, count } = await supabase
					.from("property_key_dates")
					.select(`${KEY_DATE_SELECT}, properties!inner(name, status)`, {
						count: "exact",
					})
					.is("completed_on", null)
					.neq("properties.status", "inactive")
					.lte("due_date", end)
					.order("due_date", { ascending: true })
					.order("id", { ascending: true })
					.limit(UPCOMING_LIMIT);
				if (error) handlePostgrestError(error, "property key dates");
				const rows = (data ?? []).map(mapUpcomingKeyDate);
				return { rows, total: count ?? rows.length };
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),
};

export const propertyKeyDateMutations = {
	create: () =>
		mutationOptions({
			mutationKey: mutationKeys.propertyKeyDates.create,
			mutationFn: async (input: {
				propertyId: string;
				values: KeyDateFormValues;
			}): Promise<void> => {
				const supabase = createClient();
				const user = await getCachedUser();
				// anchor_day is the trigger's to set and owners hold no grant on
				// it; the generated type can't know that and calls it required.
				const { error } = await supabase.from("property_key_dates").insert({
					owner_user_id: requireOwnerUserId(user?.id),
					property_id: input.propertyId,
					...keyDateColumns(input.values),
				} as TablesInsert<"property_key_dates">);
				if (error) handlePostgrestError(error, "property key dates");
			},
		}),
	update: () =>
		mutationOptions({
			mutationKey: mutationKeys.propertyKeyDates.update,
			mutationFn: async (input: {
				id: string;
				values: KeyDateFormValues;
			}): Promise<void> => {
				const supabase = createClient();
				const { error } = await supabase
					.from("property_key_dates")
					.update(keyDateColumns(input.values))
					.eq("id", input.id)
					.select("id")
					.single();
				if (error) handlePostgrestError(error, "property key dates");
			},
		}),
	complete: () =>
		mutationOptions({
			mutationKey: mutationKeys.propertyKeyDates.complete,
			mutationFn: async (input: {
				id: string;
				dueDate: string;
				today: string;
			}): Promise<void> => {
				const supabase = createClient();
				const { error } = await supabase.rpc("complete_property_key_date", {
					p_id: input.id,
					p_due_date: input.dueDate,
					p_today: input.today,
				});
				if (error) {
					handlePostgrestError(error, "property key dates", {
						expected: isKeyDateMoved,
					});
				}
			},
		}),
	delete: () =>
		mutationOptions({
			mutationKey: mutationKeys.propertyKeyDates.delete,
			mutationFn: async (id: string): Promise<void> => {
				const supabase = createClient();
				const { error } = await supabase
					.from("property_key_dates")
					.delete()
					.eq("id", id);
				if (error) handlePostgrestError(error, "property key dates");
			},
		}),
};
