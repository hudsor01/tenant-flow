/**
 * The lease page's heading names the lease by its property and unit (66.2-39
 * fix round 1, part P). It printed the first eight characters of the lease's
 * id after "Lease #". Each row asserts the whole heading: a string
 * toHaveTextContent only checks that the text contains it, so "Maple Court ·
 * Unit undefined" passed the property-only row (cycle 2, F53).
 */
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LeaseHeader } from "#components/leases/detail/lease-header";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";

vi.mock("#components/leases/download-signed-lease-button", () => ({
	DownloadSignedLeaseButton: () => null,
}));
vi.mock("#components/leases/rent-increase-notice-dialog", () => ({
	RentIncreaseNoticeDialog: () => null,
}));
vi.mock("#components/leases/send-for-signature-button", () => ({
	SendForSignatureButton: () => null,
}));
vi.mock("#components/leases/sign-lease-button", () => ({
	SignLeaseButton: () => null,
}));

const LEASE = { ...DEFAULT_LEASE, id: "3f2a9c1e-0000-4000-8000-000000000001" };

describe("the lease page's heading", () => {
	it.each([
		["Maple Court", "4B", "Maple Court · Unit 4B"],
		["Maple Court", null, "Maple Court"],
		[null, "4B", "Unit 4B"],
		["  ", null, "Lease"],
		// A named unit stands bare (QA 2026-11-29 F37): "Unit Main House" read
		// badly.
		[
			"QA O'Brien Family Residence",
			"Main House",
			"QA O'Brien Family Residence · Main House",
		],
		[null, "Main House", "Main House"],
	])(
		"for property %s, unit %s, reads %s",
		(propertyName, unitName, heading) => {
			render(
				<LeaseHeader
					lease={LEASE}
					tenant={null}
					propertyName={propertyName}
					unitName={unitName}
					onCancelSignature={async () => undefined}
					isCancelling={false}
					onUploadSignedCopy={() => undefined}
				/>,
			);
			const h2 = screen.getByRole("heading", { level: 2 });
			expect(h2.textContent).toBe(heading);
		},
	);
});
