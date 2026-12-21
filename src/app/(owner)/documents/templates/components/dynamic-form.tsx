"use client";

import { Plus, Trash2 } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Textarea } from "#components/ui/textarea";
import { DateInputWithYearMessage } from "#lib/forms/fields/date-input";
import { cn } from "#lib/utils";

export type ListItemField = {
	key: string;
	label: string;
	type: "text" | "email" | "tel" | "number" | "checkbox";
	placeholder?: string;
};

export type DynamicField = {
	name: string;
	label: string;
	type:
		| "text"
		| "email"
		| "tel"
		| "date"
		| "textarea"
		| "select"
		| "checkbox"
		| "number"
		| "list";
	placeholder?: string;
	description?: string;
	options?: Array<{ value: string; label: string }>;
	section?: string;
	fullWidth?: boolean;
	rows?: number;
	itemFields?: ListItemField[];
	addLabel?: string;
	itemLabel?: string;
};

interface FieldRenderProps {
	state: { value: unknown };
	handleChange: (value: unknown) => void;
	handleBlur: () => void;
}

interface DynamicFormProps {
	form: unknown;
	fields: DynamicField[];
}

export function DynamicForm({ form, fields }: DynamicFormProps) {
	const formApi = form as {
		Field: ComponentType<{
			name: string;
			children: (fieldApi: FieldRenderProps) => ReactNode;
		}>;
	};
	const sections = (() => {
		const map = new Map<string, DynamicField[]>();
		fields.forEach((field) => {
			const section = field.section ?? "Details";
			const current = map.get(section) ?? [];
			current.push(field);
			map.set(section, current);
		});
		return Array.from(map.entries());
	})();

	return (
		<div className="space-y-6">
			{sections.map(([section, sectionFields]) => (
				<div key={section} className="space-y-4">
					<h3 className="text-sm font-semibold text-muted-foreground">
						{section}
					</h3>
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
						{sectionFields.map((field) => (
							<formApi.Field key={field.name} name={field.name}>
								{(fieldApi) => {
									const value = fieldApi.state.value;
									const isFullWidth =
										field.fullWidth || field.type === "textarea";
									const listValue = Array.isArray(value) ? value : [];

									const createEmptyItem = () => {
										const fields = field.itemFields ?? [];
										return fields.reduce<Record<string, unknown>>(
											(acc, item) => {
												acc[item.key] = item.type === "checkbox" ? false : "";
												return acc;
											},
											{},
										);
									};

									return field.type === "list" ? (
										<Field
											className={cn(isFullWidth && "sm:col-span-2", "gap-2")}
											aria-labelledby={`${field.name}-label`}
										>
											<div className="space-y-3">
												<p
													id={`${field.name}-label`}
													className="text-sm font-medium"
												>
													{field.label}
												</p>
												{listValue.length === 0 ? (
													<p className="text-sm text-muted-foreground">
														No items yet. Add one to start.
													</p>
												) : null}
												{listValue.map(
													(item: Record<string, unknown>, index: number) => (
														<div
															key={`${field.name}-${index}`}
															className="space-y-3 rounded border p-3"
														>
															<div className="flex items-center justify-between">
																<p className="mb-0 text-sm font-medium">
																	{field.itemLabel ?? `Item ${index + 1}`}
																</p>
																<Button
																	type="button"
																	variant="ghost"
																	size="sm"
																	aria-label={`Remove ${field.itemLabel ?? "item"} ${index + 1}`}
																	onClick={() => {
																		const next = listValue.filter(
																			(_, idx: number) => idx !== index,
																		);
																		fieldApi.handleChange(next);
																	}}
																>
																	<Trash2 className="size-4" />
																</Button>
															</div>
															<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
																{field.itemFields?.map((itemField) => {
																	const itemValue = item?.[itemField.key];
																	const itemId = `${field.name}-${index}-${itemField.key}`;
																	const updateItem = (nextValue: unknown) => {
																		const next = listValue.map(
																			(
																				current: Record<string, unknown>,
																				idx: number,
																			) =>
																				idx === index
																					? {
																							...current,
																							[itemField.key]: nextValue,
																						}
																					: current,
																		);
																		fieldApi.handleChange(next);
																	};

																	return itemField.type === "checkbox" ? (
																		<Field
																			key={itemField.key}
																			orientation="horizontal"
																			className="gap-2"
																		>
																			<Checkbox
																				id={itemId}
																				checked={Boolean(itemValue)}
																				onCheckedChange={(checked) =>
																					updateItem(Boolean(checked))
																				}
																			/>
																			<FieldLabel
																				htmlFor={itemId}
																				className="font-normal"
																			>
																				{itemField.label}
																			</FieldLabel>
																		</Field>
																	) : (
																		<Field
																			key={itemField.key}
																			className="gap-1"
																		>
																			<FieldLabel
																				htmlFor={itemId}
																				className="text-xs text-muted-foreground"
																			>
																				{itemField.label}
																			</FieldLabel>
																			<Input
																				id={itemId}
																				type={itemField.type}
																				value={(itemValue as string) ?? ""}
																				onChange={(event) =>
																					updateItem(event.target.value)
																				}
																				placeholder={itemField.placeholder}
																			/>
																		</Field>
																	);
																})}
															</div>
														</div>
													),
												)}
												<Button
													type="button"
													variant="outline"
													size="sm"
													onClick={() => {
														const next = [...listValue, createEmptyItem()];
														fieldApi.handleChange(next);
													}}
												>
													<Plus className="mr-2 size-4" />
													{field.addLabel ?? "Add item"}
												</Button>
											</div>
											{field.description ? (
												<FieldDescription>{field.description}</FieldDescription>
											) : null}
										</Field>
									) : field.type === "checkbox" ? (
										<Field
											orientation="horizontal"
											className={cn(
												isFullWidth && "sm:col-span-2",
												"items-start rounded border p-3",
											)}
										>
											<Checkbox
												id={field.name}
												aria-describedby={
													field.description
														? `${field.name}-description`
														: undefined
												}
												checked={Boolean(value)}
												onCheckedChange={(checked) =>
													fieldApi.handleChange(Boolean(checked))
												}
											/>
											<div>
												{/* The checkbox's name is its visible label, and its
												    description is described-by (WCAG 4.1.2). */}
												<FieldLabel htmlFor={field.name}>
													{field.label}
												</FieldLabel>
												{field.description ? (
													<FieldDescription id={`${field.name}-description`}>
														{field.description}
													</FieldDescription>
												) : null}
											</div>
										</Field>
									) : (
										// Every other control is named by the FieldLabel above it,
										// rendered in the same branch as the control.
										<Field
											className={isFullWidth ? "sm:col-span-2" : undefined}
										>
											<FieldLabel htmlFor={field.name}>
												{field.label}
											</FieldLabel>
											{field.type === "textarea" ? (
												<Textarea
													id={field.name}
													value={String(value ?? "")}
													onChange={(event) =>
														fieldApi.handleChange(event.target.value)
													}
													onBlur={fieldApi.handleBlur}
													rows={field.rows ?? 4}
													placeholder={field.placeholder}
												/>
											) : field.type === "select" ? (
												<Select
													value={String(value ?? "")}
													onValueChange={fieldApi.handleChange}
												>
													<SelectTrigger id={field.name} className="w-full">
														<SelectValue placeholder={field.placeholder} />
													</SelectTrigger>
													<SelectContent>
														{field.options?.map((option) => (
															<SelectItem
																key={option.value}
																value={option.value}
															>
																{option.label}
															</SelectItem>
														))}
													</SelectContent>
												</Select>
											) : field.type === "date" ? (
												<DateInputWithYearMessage
													id={field.name}
													value={String(value ?? "")}
													onChange={(event) =>
														fieldApi.handleChange(event.target.value)
													}
													onBlur={fieldApi.handleBlur}
												/>
											) : (
												<Input
													id={field.name}
													type={field.type}
													value={String(value ?? "")}
													onChange={(event) =>
														fieldApi.handleChange(event.target.value)
													}
													onBlur={fieldApi.handleBlur}
													placeholder={field.placeholder}
												/>
											)}
											{field.description ? (
												<FieldDescription>{field.description}</FieldDescription>
											) : null}
										</Field>
									);
								}}
							</formApi.Field>
						))}
					</div>
				</div>
			))}
		</div>
	);
}
