"use client";

import type { Column } from "@tanstack/react-table";
import { CalendarIcon, XCircle } from "lucide-react";

import type { MouseEvent } from "react";
import type { DateRange } from "react-day-picker";

import { Button } from "#components/ui/button";
import { Calendar } from "#components/ui/calendar";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "#components/ui/popover";
import { Separator } from "#components/ui/separator";
import { formatDate } from "#lib/formatters/date";
import { cn } from "#lib/utils";

type DateSelection = Date[] | DateRange;

function getIsDateRange(value: DateSelection): value is DateRange {
	return value && typeof value === "object" && !Array.isArray(value);
}

function parseAsDate(timestamp: number | string | undefined): Date | undefined {
	if (!timestamp) return undefined;
	const numericTimestamp =
		typeof timestamp === "string" ? Number(timestamp) : timestamp;
	const date = new Date(numericTimestamp);
	return !Number.isNaN(date.getTime()) ? date : undefined;
}

function parseColumnFilterValue(value: unknown) {
	if (value === null || value === undefined) {
		return [];
	}

	if (Array.isArray(value)) {
		return value.map((item) => {
			if (typeof item === "number" || typeof item === "string") {
				return item;
			}
			return undefined;
		});
	}

	if (typeof value === "string" || typeof value === "number") {
		return [value];
	}

	return [];
}

interface DataTableDateFilterProps<TData> {
	column: Column<TData, unknown>;
	title?: string;
	multiple?: boolean;
}

export function DataTableDateFilter<TData>({
	column,
	title,
	multiple,
}: DataTableDateFilterProps<TData>) {
	const columnFilterValue = column.getFilterValue();

	const selectedDates = (() => {
		if (!columnFilterValue) {
			return multiple ? { from: undefined, to: undefined } : [];
		}

		if (multiple) {
			const timestamps = parseColumnFilterValue(columnFilterValue);
			return {
				from: parseAsDate(timestamps[0]),
				to: parseAsDate(timestamps[1]),
			};
		}

		const timestamps = parseColumnFilterValue(columnFilterValue);
		const date = parseAsDate(timestamps[0]);
		return date ? [date] : [];
	})();

	const onSelect = (date: Date | DateRange | undefined) => {
		if (!date) {
			column.setFilterValue(undefined);
			return;
		}

		if (multiple && !("getTime" in date)) {
			const from = date.from?.getTime();
			const to = date.to?.getTime();
			column.setFilterValue(from || to ? [from, to] : undefined);
		} else if (!multiple && "getTime" in date) {
			column.setFilterValue(date.getTime());
		}
	};

	const onReset = (event: MouseEvent) => {
		event.stopPropagation();
		column.setFilterValue(undefined);
	};

	const hasValue = (() => {
		if (multiple) {
			if (!getIsDateRange(selectedDates)) return false;
			return selectedDates.from || selectedDates.to;
		}
		if (!Array.isArray(selectedDates)) return false;
		return selectedDates.length > 0;
	})();

	const formatDateRange = (range: DateRange) => {
		if (!range.from && !range.to) return "";
		if (range.from && range.to) {
			return `${formatDate(range.from)} - ${formatDate(range.to)}`;
		}
		return formatDate(range.from ?? range.to);
	};

	const label = (() => {
		if (multiple) {
			if (!getIsDateRange(selectedDates)) return null;

			const hasSelectedDates = selectedDates.from || selectedDates.to;
			const dateText = hasSelectedDates
				? formatDateRange(selectedDates)
				: "Select date range";

			return (
				<span className="flex items-center gap-2">
					<span>{title}</span>
					{hasSelectedDates && (
						<>
							<Separator
								orientation="vertical"
								className="mx-0.5 data-[orientation=vertical]:h-4"
							/>
							<span>{dateText}</span>
						</>
					)}
				</span>
			);
		}

		if (getIsDateRange(selectedDates)) return null;

		const hasSelectedDate = selectedDates.length > 0;
		const dateText = hasSelectedDate
			? formatDate(selectedDates[0])
			: "Select date";

		return (
			<span className="flex items-center gap-2">
				<span>{title}</span>
				{hasSelectedDate && (
					<>
						<Separator
							orientation="vertical"
							className="mx-0.5 data-[orientation=vertical]:h-4"
						/>
						<span>{dateText}</span>
					</>
				)}
			</span>
		);
	})();

	return (
		<Popover>
			<div className="relative inline-flex items-center">
				{hasValue && (
					<button
						type="button"
						aria-label={`Clear ${title} filter`}
						onClick={onReset}
						className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
					>
						<XCircle className="size-4" />
					</button>
				)}
				<PopoverTrigger asChild>
					<Button
						variant="outline"
						size="sm"
						className={cn("border-dashed font-normal", hasValue && "pl-8")}
					>
						{!hasValue && <CalendarIcon />}
						{label}
					</Button>
				</PopoverTrigger>
			</div>
			<PopoverContent className="w-auto p-0" align="start">
				{multiple ? (
					<Calendar
						autoFocus
						captionLayout="dropdown"
						mode="range"
						selected={
							getIsDateRange(selectedDates)
								? selectedDates
								: { from: undefined, to: undefined }
						}
						onSelect={onSelect}
					/>
				) : (
					<Calendar
						captionLayout="dropdown"
						mode="single"
						selected={
							!getIsDateRange(selectedDates) ? selectedDates[0] : undefined
						}
						onSelect={onSelect}
					/>
				)}
			</PopoverContent>
		</Popover>
	);
}
