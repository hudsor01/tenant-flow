"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import type { ClauseItem } from "./template-types";

interface ClausesEditorProps {
	clauses: ClauseItem[];
	onChange: (clauses: ClauseItem[]) => void;
}

export function ClausesEditor({ clauses, onChange }: ClausesEditorProps) {
	const handleAdd = () => {
		const next = [...clauses, { id: crypto.randomUUID(), text: "" }];
		onChange(next);
	};

	const handleUpdate = (index: number, value: string) => {
		const next = clauses.map((clause, idx) =>
			idx === index ? { ...clause, text: value } : clause,
		);
		onChange(next);
	};

	const handleRemove = (index: number) => {
		onChange(clauses.filter((_, idx) => idx !== index));
	};

	return (
		<Card>
			<CardHeader className="flex flex-row items-center justify-between">
				<CardTitle>Your clauses</CardTitle>
				<Button type="button" variant="outline" size="sm" onClick={handleAdd}>
					<Plus className="mr-2 size-4" />
					Add clause
				</Button>
			</CardHeader>
			<CardContent className="space-y-4">
				{clauses.length === 0 ? (
					<p className="mb-0 text-sm text-muted-foreground">
						Add any clauses you want on this document. TenantFlow doesn't check
						them against your state's law.
					</p>
				) : null}
				{clauses.map((clause, index) => (
					<Field key={clause.id}>
						<div className="flex items-center justify-between">
							<FieldLabel htmlFor={`clause-${clause.id}`}>
								Clause {index + 1}
							</FieldLabel>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								aria-label={`Remove clause ${index + 1}`}
								onClick={() => handleRemove(index)}
							>
								<Trash2 className="size-4" />
							</Button>
						</div>
						<Input
							id={`clause-${clause.id}`}
							value={clause.text}
							onChange={(event) => handleUpdate(index, event.target.value)}
							placeholder="Type the clause as it should read"
						/>
					</Field>
				))}
			</CardContent>
		</Card>
	);
}
