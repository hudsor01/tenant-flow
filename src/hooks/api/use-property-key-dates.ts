"use client";

/** Hooks over `query-keys/property-key-date-keys.ts` (phase 69). */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { isPostgrestNotFound } from "#lib/postgrest-error-handler";
import {
	isKeyDateMoved,
	propertyKeyDateKeys,
	propertyKeyDateMutations,
} from "./query-keys/property-key-date-keys";

export function useCreateKeyDateMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...propertyKeyDateMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: [propertyKeyDateKeys.all],
			successMessage: "Key date added",
			errorContext: "Add key date",
		}),
	});
}

export function useUpdateKeyDateMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...propertyKeyDateMutations.update(),
		...createMutationCallbacks(queryClient, {
			invalidate: [propertyKeyDateKeys.all],
			successMessage: "Changes saved",
			errorContext: "Update key date",
			goneError: {
				when: isPostgrestNotFound,
				notice: "This date was deleted, so it can't be edited.",
			},
		}),
	});
}

export function useCompleteKeyDateMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...propertyKeyDateMutations.complete(),
		...createMutationCallbacks(queryClient, {
			invalidate: [propertyKeyDateKeys.all],
			successMessage: "Marked done",
			errorContext: "Mark key date done",
			goneError: {
				when: isKeyDateMoved,
				notice: "This date was already marked done or changed.",
			},
		}),
	});
}

export function useDeleteKeyDateMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...propertyKeyDateMutations.delete(),
		...createMutationCallbacks(queryClient, {
			invalidate: [propertyKeyDateKeys.all],
			successMessage: "Key date deleted",
			errorContext: "Delete key date",
		}),
	});
}
