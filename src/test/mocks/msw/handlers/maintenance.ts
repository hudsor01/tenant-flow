import { HttpResponse, http } from "msw";
import {
	MAINTENANCE_DETAIL_POSTGREST_ROW,
	MAINTENANCE_LIST_POSTGREST_ROW,
	MAINTENANCE_REQUEST_POSTGREST_ROW,
} from "#test/utils/test-data";
import {
	postgrestList,
	postgrestSingle,
	supabaseUrl,
	wantsOneRow,
} from "../utils";

/**
 * Each answer is the row the query or mutation's own select returns, so its
 * mapper accepts it (`src/test/__tests__/msw-handlers-contract.test.ts`):
 * the list and the detail read with GET, a create inserts and selects its own
 * columns, an update selects the detail's columns, and a delete selects none.
 * A delete is the request's DELETE alone: the database drops its photos,
 * expenses and documents and queues their files, so no other table is read
 * and no other handler is needed (`msw-handlers-contract.test.ts` pins it).
 */
export const maintenanceHandlers = [
	http.get(supabaseUrl("/rest/v1/maintenance_requests"), ({ request }) => {
		return wantsOneRow(request)
			? postgrestSingle(MAINTENANCE_DETAIL_POSTGREST_ROW)
			: postgrestList([MAINTENANCE_LIST_POSTGREST_ROW], 1);
	}),
	http.post(supabaseUrl("/rest/v1/maintenance_requests"), () => {
		return postgrestSingle(MAINTENANCE_REQUEST_POSTGREST_ROW);
	}),
	http.patch(supabaseUrl("/rest/v1/maintenance_requests"), () => {
		return postgrestSingle(MAINTENANCE_DETAIL_POSTGREST_ROW);
	}),
	http.delete(supabaseUrl("/rest/v1/maintenance_requests"), () => {
		return new HttpResponse(null, { status: 204 });
	}),
];
