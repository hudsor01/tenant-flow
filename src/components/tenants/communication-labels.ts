/** The history's words for each kind of entry (tenant_communications.channel). */
export const CHANNEL_LABELS = {
	call: "Phone call",
	text: "Text message",
	in_person: "In person",
	email: "Email",
	letter: "Letter",
	note: "Note",
} as const;

export function channelLabel(channel: string): string {
	return (
		Object.entries(CHANNEL_LABELS).find(([key]) => key === channel)?.[1] ??
		"Note"
	);
}
