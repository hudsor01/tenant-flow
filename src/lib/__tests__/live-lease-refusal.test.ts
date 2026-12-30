/**
 * A property or unit with a live lease is not deleted (2026-12-30): the
 * database refuses it, and the owner reads why instead of a generic error.
 */

import { readdirSync, readFileSync } from "node:fs";
import type { PostgrestError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, captureException } = vi.hoisted(() => ({
	from: vi.fn(),
	captureException: vi.fn(),
}));
vi.mock("#lib/supabase/client", () => ({ createClient: () => ({ from }) }));
vi.mock("#lib/sentry-lazy", async (original) => ({
	...(await original<typeof import("#lib/sentry-lazy")>()),
	captureException,
}));

import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { propertyMutations } from "#hooks/api/query-keys/property-keys";
import { unitMutations } from "#hooks/api/query-keys/unit-keys";
import { isExpectedRefusal } from "#lib/expected-refusal-error";
import { userFacingErrorMessage } from "#lib/mutation-error-handler";

const file = readdirSync("supabase/migrations").find((name) =>
	/^\d{14}_refuse_delete_with_live_lease\.sql$/.test(name),
);
const sql = readFileSync(`supabase/migrations/${file}`, "utf8")
	.replace(/--.*$/gm, "")
	.replace(/\s+/g, " ");

const COPY =
	"Oak St has a lease that is active or out for signature. End or cancel the lease, then delete the property.";

function refusedWith(error: Partial<PostgrestError>) {
	from.mockReturnValue({
		update: () => ({ eq: () => Promise.resolve({ error }) }),
	});
}

async function failureOf(run: Promise<unknown>): Promise<unknown> {
	return run.then(
		() => null,
		(error: unknown) => error,
	);
}

describe.each([
	[
		"property",
		() =>
			new MutationObserver(
				new QueryClient(),
				propertyMutations.delete(),
			).mutate("id"),
	],
	[
		"unit",
		() =>
			new MutationObserver(new QueryClient(), unitMutations.delete()).mutate(
				"id",
			),
	],
])("deleting a %s", (_name, remove) => {
	beforeEach(() => captureException.mockReset());

	it("shows the database's reason and reports nothing", async () => {
		refusedWith({ code: "P0001", hint: "live_lease", message: COPY });
		const error = await failureOf(remove());
		expect(isExpectedRefusal(error)).toBe(true);
		expect(userFacingErrorMessage(error)).toBe(COPY);
		expect(captureException).not.toHaveBeenCalled();
	});

	it("still reports any other failure", async () => {
		refusedWith({ code: "57014", hint: "", message: "statement timeout" });
		const error = await failureOf(remove());
		expect(isExpectedRefusal(error)).toBe(false);
		expect(captureException).toHaveBeenCalledTimes(1);
	});
});

describe("the migration", () => {
	it("guards both tables, for a signed-in owner only", () => {
		for (const table of ["properties", "units"]) {
			expect(sql).toContain(
				`before update of status on public.${table} for each row when (new.status = 'inactive' and old.status is distinct from 'inactive') execute function public.refuse_delete_with_live_lease();`,
			);
		}
		expect(sql).toContain("if (select auth.uid()) is null then return new;");
		expect(
			sql.match(/ l\.lease_status in \('active', 'pending_signature'\)/g),
		).toHaveLength(2);
		expect(sql.match(/hint = 'live_lease'/g)).toHaveLength(2);
		expect(sql).toContain(
			"revoke all on function public.refuse_delete_with_live_lease() from public, anon, authenticated;",
		);
	});

	it("lets no signed-in owner bring a deleted record back past the plan limits", () => {
		expect(sql).toContain(
			"before update of status on public.properties for each row execute function public.refuse_restore_of_deleted();",
		);
		expect(sql).toContain(
			"before insert or update of status, property_id on public.units for each row execute function public.refuse_restore_of_deleted();",
		);
		expect(sql).toContain(
			"if tg_op = 'UPDATE' and old.status = 'inactive' and new.status is distinct from 'inactive' then raise exception",
		);
		expect(sql).toContain(
			"where p.id in (old.property_id, new.property_id) and p.status = 'inactive' ) then raise exception",
		);
		expect(sql).toContain(
			"revoke all on function public.refuse_restore_of_deleted() from public, anon, authenticated;",
		);
	});

	it("lets no lease go live on a deleted property or unit, whoever writes it", () => {
		expect(sql).toContain(
			"before insert or update of lease_status, unit_id on public.leases for each row execute function public.refuse_live_lease_on_deleted();",
		);
		expect(sql).toContain(
			"and (u.status = 'inactive' or p.status = 'inactive') ) then raise exception",
		);
		const body = sql.slice(
			sql.indexOf("function public.refuse_live_lease_on_deleted() returns"),
			sql.indexOf("comment on function public.refuse_live_lease_on_deleted()"),
		);
		// The signing function writes with no signed-in user.
		expect(body).not.toContain("auth.uid()");
		expect(sql).toContain(
			"revoke all on function public.refuse_live_lease_on_deleted() from public, anon, authenticated;",
		);
	});

	it("leaves the units of a deleted property out of the plan's unit limit", () => {
		expect(sql).toContain(
			"FROM public.units WHERE owner_user_id = NEW.owner_user_id AND status <> 'inactive' AND EXISTS ( SELECT 1 FROM public.properties p WHERE p.id = units.property_id AND p.status <> 'inactive' );",
		);
	});
});
