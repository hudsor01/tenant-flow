/**
 * Escape HTML special characters so owner-entered text renders as text in
 * generated HTML (the late notice that generate-pdf renders: late rent, or an
 * unpaid balance). The same function as
 * `supabase/functions/_shared/escape-html.ts` (the bodies match; the comments
 * differ); new browser code imports this one. `&` goes first so one pass never
 * escapes an entity twice.
 */
export function escapeHtml(str: string): string {
	return str
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
