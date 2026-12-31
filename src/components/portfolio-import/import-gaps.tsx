"use client";

import { useId } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { NativeSelect } from "#components/ui/native-select";
import { DateInputWithYearMessage } from "#lib/forms/fields/date-input";
import type {
	FileGaps,
	Portfolio,
} from "#lib/portfolio-import/build-portfolio";
import { stateNames } from "#lib/templates/lease-template";

/** What the file leaves out, asked once for every row that lacks it. */
export function ImportGaps({
	missing,
	value,
	onChange,
}: {
	missing: Portfolio["gaps"];
	value: FileGaps;
	onChange: (value: FileGaps) => void;
}) {
	const id = useId();
	const set = (change: Partial<FileGaps>) => onChange({ ...value, ...change });

	return (
		<Card>
			<CardHeader>
				<CardTitle>Fill in what the file leaves out</CardTitle>
				<CardDescription>
					Used only for rows where the file is blank.
				</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{missing.place ? (
					<>
						<Field>
							<FieldLabel htmlFor={`${id}-city`}>City</FieldLabel>
							<Input
								id={`${id}-city`}
								value={value.city}
								maxLength={100}
								onChange={({ target }) => set({ city: target.value })}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-state`}>State</FieldLabel>
							<NativeSelect
								id={`${id}-state`}
								wrapperClassName="w-full"
								value={value.state}
								onChange={({ target }) => set({ state: target.value })}
							>
								<option value="">Choose a state</option>
								{Object.entries(stateNames).map(([code, name]) => (
									<option key={code} value={code}>
										{name}
									</option>
								))}
							</NativeSelect>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-zip`}>ZIP code</FieldLabel>
							<Input
								id={`${id}-zip`}
								inputMode="numeric"
								value={value.zip}
								maxLength={10}
								onChange={({ target }) => set({ zip: target.value })}
							/>
						</Field>
					</>
				) : null}
				{missing.leaseStart ? (
					<Field>
						<FieldLabel htmlFor={`${id}-start`}>Lease start date</FieldLabel>
						<DateInputWithYearMessage
							id={`${id}-start`}
							value={value.leaseStart}
							onChange={({ target }) => set({ leaseStart: target.value })}
							aria-describedby={`${id}-start-note`}
						/>
						<FieldDescription id={`${id}-start-note`} className="mb-0">
							Leave it empty to add those tenants without a lease.
						</FieldDescription>
					</Field>
				) : null}
			</CardContent>
		</Card>
	);
}
