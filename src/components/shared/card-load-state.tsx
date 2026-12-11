import { Button } from "#components/ui/button";
import { Skeleton } from "#components/ui/skeleton";

interface CardLoadStateProps {
	/** The load failed with nothing loaded: say so, with Try again. */
	failed: boolean;
	/** What could not load, as the owner reads it ("Couldn't load expenses."). */
	failedMessage: string;
	onRetry: () => void;
	/** Each placeholder row's height, sized to the rows it stands in for. */
	rowClassName: string;
	/** The gap between the placeholder rows. */
	className: string;
}

/**
 * A card's content before its data loads: three placeholder rows, or, once
 * the load failed with nothing loaded, a line saying so with Try again.
 * Never the card's empty state, which would read as nothing recorded.
 */
export function CardLoadState({
	failed,
	failedMessage,
	onRetry,
	rowClassName,
	className,
}: CardLoadStateProps) {
	if (failed) {
		return (
			<div className="flex flex-wrap items-center gap-3">
				{/* Never a raw PostgREST string: handlePostgrestError logged it. */}
				<p className="mb-0 text-sm text-muted-foreground">{failedMessage}</p>
				<Button type="button" variant="outline" size="sm" onClick={onRetry}>
					Try again
				</Button>
			</div>
		);
	}
	return (
		<div className={className}>
			{[0, 1, 2].map((row) => (
				<Skeleton key={row} className={`${rowClassName} w-full`} />
			))}
		</div>
	);
}
