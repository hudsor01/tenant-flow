/**
 * A stored phone number as people read it (QA 2026-11-29 F22/F34/F41).
 *
 * Phones are saved as typed ("5125550142", "512.555.0142"), and lists showed
 * them that way. A US number (10 digits, or 11 with a leading 1) reads
 * "(512) 555-0142"; anything else (an extension, an international number,
 * a partial entry) shows as typed, trimmed, since reformatting it could
 * misstate it. Display only: the stored value and `tel:` links are unchanged.
 */
export function formatPhone(raw: string): string {
	const trimmed = raw.trim();
	const digits = trimmed.replace(/\D/g, "");
	// Only separators may be dropped: any letter (an "ext") keeps the number
	// as typed.
	if (/[^\d\s().+-]/.test(trimmed)) return trimmed;
	const national =
		digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
	if (national.length !== 10) return trimmed;
	if (trimmed.startsWith("+") && !trimmed.startsWith("+1")) return trimmed;
	return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
}

/** A tel: link for a phone number as typed: its digits and a leading +. */
export function telHref(phone: string | null): string | undefined {
	if (!phone) return undefined;
	const dialable = phone.replace(/[^\d+]/g, "");
	return dialable === "" ? undefined : `tel:${dialable}`;
}
