import { LEGAL_ENTITY_NAME, MAILING_ADDRESS_LINES } from "#lib/legal/company";

/** The mailing address line of a legal page's contact box. */
export function CompanyAddress() {
	return (
		<p className="mt-0 mb-2 last:mb-0">
			<strong>Mail:</strong> {LEGAL_ENTITY_NAME},{" "}
			{MAILING_ADDRESS_LINES.join(", ")}
		</p>
	);
}
