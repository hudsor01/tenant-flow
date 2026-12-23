/**
 * A stored phone number as people read it (QA 2026-11-29 F22/F34/F41).
 *
 * Phones are stored in E.164 ("+15125550142") by the database's to_e164, which
 * reads the same numbers as US ones (LEFT-05). A US number (10 digits, or 11 with a leading 1) reads
 * "(512) 555-0142"; anything else (an extension, an international number,
 * a partial entry) shows as typed, trimmed, since reformatting it could
 * misstate it, and to_e164 stores it as typed too. Display only.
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

/** What an edit form shows for a stored phone: formatted, or empty. */
export function phoneInputValue(stored: string | null | undefined): string {
	return stored ? formatPhone(stored) : "";
}

/** A tel: link for a phone number as typed: its digits and a leading +. */
export function telHref(phone: string | null): string | undefined {
	if (!phone) return undefined;
	const dialable = phone.replace(/[^\d+]/g, "");
	return dialable === "" ? undefined : `tel:${dialable}`;
}
