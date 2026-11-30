"use client";

import { Info } from "lucide-react";
import { Badge } from "#components/ui/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#components/ui/tooltip";
import { leaseTemplateSchema, stateNames } from "#lib/templates/lease-template";
import { cn } from "#lib/utils";
import type { USState } from "#types/lease-generator.types";

interface ClauseSelectorProps {
	selectedClauses: string[];
	onToggleClause: (id: string) => void;
	recommendedClauses: Set<string>;
	state: USState;
}

export function ClauseSelector({
	selectedClauses,
	onToggleClause,
	recommendedClauses,
	state,
}: ClauseSelectorProps) {
	return (
		<Card className="shadow-sm">
			<CardHeader>
				<CardTitle className="text-base">Clause Library</CardTitle>
				<CardDescription>
					Choose the clauses to include. Where TenantFlow has notes for{" "}
					{stateNames[state] ?? state}, recommended clauses are highlighted.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-5">
				{leaseTemplateSchema.sections.map((section) => (
					<div key={section.id} className="space-y-3">
						<div>
							<h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
								{section.title}
							</h3>
							<p className="mb-0 text-caption text-muted-foreground">
								{section.description}
							</p>
						</div>
						<div className="space-y-2">
							{section.clauses.map((clause) => {
								const selected = selectedClauses.includes(clause.id);
								const recommended = recommendedClauses.has(clause.id);
								return (
									<div
										key={clause.id}
										className={cn(
											"rounded-lg border p-3 transition-colors",
											selected
												? "border-primary bg-primary/5"
												: "border-border",
										)}
									>
										<div className="flex items-start justify-between gap-2">
											<Field
												orientation="horizontal"
												className="min-w-0 flex-1 items-start"
											>
												<Checkbox
													id={clause.id}
													aria-describedby={`${clause.id}-description`}
													checked={selected}
													onCheckedChange={() => onToggleClause(clause.id)}
												/>
												<div className="min-w-0">
													<FieldLabel
														htmlFor={clause.id}
														className="cursor-pointer flex-wrap text-foreground"
													>
														{clause.title}
														{recommended && (
															<Badge variant="secondary">Recommended</Badge>
														)}
													</FieldLabel>
													<FieldDescription
														id={`${clause.id}-description`}
														className="text-caption"
													>
														{clause.description}
													</FieldDescription>
												</div>
											</Field>
											<Tooltip>
												<TooltipTrigger asChild>
													<button
														type="button"
														aria-label="More information about this clause"
														className="shrink-0 text-muted-foreground"
													>
														<Info className="size-4" />
													</button>
												</TooltipTrigger>
												<TooltipContent className="max-w-xs text-xs">
													{clause.tooltip}
												</TooltipContent>
											</Tooltip>
										</div>
									</div>
								);
							})}
						</div>
					</div>
				))}
			</CardContent>
		</Card>
	);
}
