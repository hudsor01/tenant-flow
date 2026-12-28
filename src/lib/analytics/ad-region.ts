/**
 * Where a visitor must be asked before ad measurement runs (LEGAL-02): the
 * European Economic Area, the United Kingdom and Switzerland.
 *
 * Imported by `src/proxy.ts` and by every public page, so it holds no
 * dependency of its own.
 */

/**
 * The session cookie the proxy sets for a visitor from one of these places,
 * from the country Vercel reads off the IP address. The public pages are
 * static, so the page itself cannot say it. Nobody else gets the cookie.
 */
export const AD_REGION_COOKIE = "tf-ad-region";
export const AD_REGION_OPT_IN = "opt-in";

/** EU members and their overseas regions with codes of their own, the rest of the EEA, the UK with its islands and Gibraltar, and Switzerland. */
const OPT_IN_COUNTRIES: ReadonlySet<string> = new Set(
	(
		"AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " +
		"AX GF GP MF MQ RE YT " +
		"IS LI NO " +
		"GB GG IM JE GI " +
		"CH"
	).split(" "),
);

export function isOptInCountry(country: string | null): boolean {
	return country !== null && OPT_IN_COUNTRIES.has(country.toUpperCase());
}

/** Time zones of these places that are not named `Europe/`. */
const OTHER_OPT_IN_ZONES: ReadonlySet<string> = new Set([
	"Africa/Ceuta",
	"Arctic/Longyearbyen",
	"Asia/Famagusta",
	"Asia/Nicosia",
	"Atlantic/Azores",
	"Atlantic/Canary",
	"Atlantic/Faroe",
	"Atlantic/Madeira",
	"Atlantic/Reykjavik",
]);

/**
 * Whether this visitor must be asked first: the proxy's cookie says so, or the
 * device's clock is set to a European time zone, which covers a visitor whose
 * IP address says otherwise (a VPN) or a cookie the browser refused. A
 * `Europe/` zone outside the list above is asked too; that costs one question.
 */
export function adOptInRequired(): boolean {
	const cookie = `${AD_REGION_COOKIE}=${AD_REGION_OPT_IN}`;
	if (document.cookie.split("; ").includes(cookie)) return true;
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
	return zone.startsWith("Europe/") || OTHER_OPT_IN_ZONES.has(zone);
}
