import type { ColumnSort, Row, RowData } from "@tanstack/react-table";
import type { FC, SVGProps } from "react";
import type { DataTableConfig } from "#config/data-table";

declare module "@tanstack/react-table" {
	interface TableMeta<TData extends RowData> {
		queryKeys?: QueryKeys;
		readOnly?: boolean;
		/**
		 * Opens the page's delete confirmation for a row, so a row action can
		 * reach page state while the columns stay one module-level array: a
		 * column set rebuilt per render remounts every cell (and the focused
		 * actions trigger with it).
		 */
		onRowDelete?: (row: TData) => void;
		// Phantom field to satisfy linter - this type is required by module augmentation
		_phantom?: TData;
	}

	interface ColumnMeta<TData extends RowData, TValue> {
		// Phantom fields to satisfy linter - these types are required by module augmentation
		_phantom?: [TData, TValue];
		label?: string;
		placeholder?: string;
		variant?: FilterVariant;
		/** Horizontal alignment for the cell + header in flex-cell tables (numeric -> "right"). */
		align?: "left" | "right";
		options?: Option[];
		range?: [number, number];
		unit?: string;
		/**
		 * Formats the range filter's chosen bounds on its trigger (money as
		 * `formatCurrency`, e.g.); without it the bounds print as plain numbers
		 * followed by `unit`.
		 */
		formatValue?: (value: number) => string;
		icon?: FC<SVGProps<SVGSVGElement>>;
	}
}

export interface QueryKeys {
	page: string;
	perPage: string;
	sort: string;
	filters: string;
	joinOperator: string;
}

export interface Option {
	label: string;
	value: string;
	count?: number;
	icon?: FC<SVGProps<SVGSVGElement>>;
}

export type FilterOperator = DataTableConfig["operators"][number];
export type FilterVariant = DataTableConfig["filterVariants"][number];
export type JoinOperator = DataTableConfig["joinOperators"][number];

export interface ExtendedColumnSort<TData> extends Omit<ColumnSort, "id"> {
	id: Extract<keyof TData, string>;
}

export interface FilterItemSchema {
	id: string;
	value: string | string[];
	variant: FilterVariant;
	operator: FilterOperator;
	filterId: string;
}

export interface ExtendedColumnFilter<TData> extends FilterItemSchema {
	id: Extract<keyof TData, string>;
}

export interface DataTableRowAction<TData> {
	row: Row<TData>;
	variant: "update" | "delete";
}
