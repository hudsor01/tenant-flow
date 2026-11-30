import { Skeleton } from "#components/ui/skeleton";

/** The edit form's loading state: its page's Suspense fallback and the server render. */
export function TenantEditFormSkeleton() {
	return (
		<div className="space-y-6">
			<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<Skeleton className="h-10 w-full" />
				<Skeleton className="h-10 w-full" />
			</div>
			<Skeleton className="h-10 w-full" />
			<Skeleton className="h-10 w-full" />
			<Skeleton className="h-24 w-full" />
		</div>
	);
}
