import type { RefObject } from "react";
import type { PropertyStatus } from "#types/core";

export interface PortfolioSummary {
	totalProperties: number;
	totalUnits: number;
	occupiedUnits: number;
	availableUnits: number;
	maintenanceUnits: number;
	overallOccupancyRate: number;
	totalMonthlyRevenue: number;
}

export type PropertiesSummary = PortfolioSummary;

export interface PropertyItem {
	id: string;
	name: string;
	addressLine1: string;
	addressLine2: string | null;
	city: string;
	state: string;
	postalCode: string;
	/**
	 * properties.property_type as stored (free text): shown through
	 * propertyTypeLabel and matched through toPropertyType, so a value outside
	 * the form's set reads as written and never as another type.
	 */
	propertyType: string;
	status: PropertyStatus;
	imageUrl: string | undefined;
	totalUnits: number;
	occupiedUnits: number;
	availableUnits: number;
	maintenanceUnits: number;
	occupancyRate: number;
	monthlyRevenue: number;
}

export interface PropertiesProps {
	properties: PropertyItem[];
	summary: PortfolioSummary;
	filter?: "all" | "occupied" | "available" | "maintenance";
	isLoading?: boolean;
	onPropertyClick?: (id: string) => void;
	onPropertyEdit?: (id: string) => void;
	onPropertyDelete?: (id: string) => void;
	onAddProperty?: () => void;
	onFilterChange?: (
		filter: "all" | "occupied" | "available" | "maintenance",
	) => void;
	/**
	 * The list region, where focus goes after a confirmed delete (C-01): the
	 * page's single delete shares it with the bulk delete here.
	 */
	listRegionRef?: RefObject<HTMLElement | null>;
	/**
	 * The empty state's Add Your First Property button, where focus goes when
	 * a confirmed delete empties the list and the region leaves with it.
	 */
	emptyStateActionRef?: RefObject<HTMLButtonElement | null>;
}
