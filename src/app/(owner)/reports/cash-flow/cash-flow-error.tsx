import { ArrowDownCircle } from "lucide-react";
import { Button } from "#components/ui/button";

interface CashFlowErrorProps {
	onRetry: () => void;
}

export function CashFlowError({ onRetry }: CashFlowErrorProps) {
	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<div className="max-w-md mx-auto text-center py-16">
				<div className="w-16 h-16 rounded-lg bg-destructive/10 flex items-center justify-center mx-auto mb-6">
					<ArrowDownCircle className="w-8 h-8 text-destructive" />
				</div>
				<h2 className="text-xl font-semibold text-foreground mb-3">
					Failed to Load Cash Flow
				</h2>
				<p className="text-muted-foreground mb-6">An error occurred</p>
				<Button onClick={onRetry} type="button">
					Try Again
				</Button>
			</div>
		</div>
	);
}
