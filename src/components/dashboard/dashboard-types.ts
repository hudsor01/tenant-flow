import type { PortfolioOccupancy } from "#lib/constants/status-types";

export type PortfolioRow = {
	id: string;
	property: string;
	address: string;
	units: { occupied: number; total: number };
	/** From the row's own units (portfolioOccupancy), never a lease status. */
	occupancy: PortfolioOccupancy;
	rent: number;
	maintenanceOpen: number;
};
