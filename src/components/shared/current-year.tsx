/**
 * The year for a copyright line. The server runs on UTC and may have built the
 * page last year, so around New Year its year and the browser's differ. Either
 * is fine here, so React keeps the server's instead of reporting a hydration
 * error. Not for a year the reader acts on, such as a report's.
 */
export function CurrentYear() {
	return <span suppressHydrationWarning>{new Date().getFullYear()}</span>;
}
