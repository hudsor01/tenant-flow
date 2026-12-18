/**
 * The rent roll's groups flattened into the virtual list's items (66.5 UI-04):
 * per property, a header, then its rows in the RPC's order (units by natural
 * label, leases by start date), then a subtotal. The subtotal is only listed
 * when the property has a tracked lease: with none, SQL sends no figure, and a
 * row of blanks or zeros would read as "nothing owed" (D-04, ROLL-04).
 *
 * Nothing is summed here. Every figure an item shows is the one SQL sent.
 */
import type {
	RentRoll,
	RentRollProperty,
	RentRollRow,
} from "#hooks/api/query-keys/rent-roll-keys";

export type RentRollItem =
	| { kind: "property"; property: RentRollProperty }
	| { kind: "lease"; property: RentRollProperty; row: RentRollRow }
	| { kind: "vacant"; property: RentRollProperty; row: RentRollRow }
	| { kind: "subtotal"; property: RentRollProperty };

/** Fixed heights per item kind, in px (UI-04): multiples of 4. */
export const RENT_ROLL_ITEM_HEIGHT = {
	property: 44,
	lease: 64,
	vacant: 64,
	subtotal: 56,
} as const;

export function flattenRentRoll(roll: RentRoll): RentRollItem[] {
	return roll.properties.flatMap((property): RentRollItem[] => [
		{ kind: "property", property },
		...property.rows.map(
			(row): RentRollItem =>
				row.kind === "vacant"
					? { kind: "vacant", property, row }
					: { kind: "lease", property, row },
		),
		...(property.subtotal.trackedLeases >= 1
			? [{ kind: "subtotal", property } as const]
			: []),
	]);
}
