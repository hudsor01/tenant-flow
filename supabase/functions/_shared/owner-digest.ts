/**
 * What the monthly summary email says (Phase 71). A leaf: no imports and no
 * `Deno`, so `__tests__/owner-digest.test.ts` runs it under Vitest. The
 * figures come from the `owner_digest` RPC.
 */

export interface OwnerDigest {
	today: string;
	units: number;
	occupied: number;
	tracked_leases: number;
	untracked_leases: number;
	rent_due: number;
	rent_received: number;
	still_owed: number;
	leases_ending: number;
	open_maintenance: number;
	urgent_maintenance: number;
	next_leases: { property: string; unit: string | null; end_date: string }[];
}

interface DigestSection {
	title: string;
	rows: { label: string; value: string }[];
	note: string | null;
	link: { label: string; path: string };
}

interface DigestCopy {
	subject: string;
	preheader: string;
	heading: string;
	greeting: string;
	sections: DigestSection[];
}

const MONEY = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
});

/** A date-only value in UTC, so no timezone moves the day. */
function formatDay(ymd: string, options: Intl.DateTimeFormatOptions): string {
	return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(
		new Date(`${ymd}T00:00:00Z`),
	);
}

const plural = (n: number, one: string, many: string) =>
	`${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The RPC's answer, or an error: a missing figure must never print as zero. */
export function readOwnerDigest(raw: unknown): OwnerDigest {
	if (!isRecord(raw)) throw new Error("owner_digest: not an object");
	const num = (key: string): number => {
		const value = raw[key];
		if (typeof value !== "number" || !Number.isFinite(value)) {
			throw new Error(`owner_digest: ${key} is not a number`);
		}
		return value;
	};
	const day = (value: unknown): string => {
		if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
			throw new Error("owner_digest: not a date");
		}
		return value;
	};
	if (!Array.isArray(raw["next_leases"])) {
		throw new Error("owner_digest: next_leases is not a list");
	}
	return {
		today: day(raw["today"]),
		units: num("units"),
		occupied: num("occupied"),
		tracked_leases: num("tracked_leases"),
		untracked_leases: num("untracked_leases"),
		rent_due: num("rent_due"),
		rent_received: num("rent_received"),
		still_owed: num("still_owed"),
		leases_ending: num("leases_ending"),
		open_maintenance: num("open_maintenance"),
		urgent_maintenance: num("urgent_maintenance"),
		next_leases: raw["next_leases"].map((lease: unknown) => {
			if (!isRecord(lease) || typeof lease["property"] !== "string") {
				throw new Error("owner_digest: a lease has no property");
			}
			const unit = lease["unit"];
			return {
				property: lease["property"],
				unit: typeof unit === "string" && unit.trim() ? unit.trim() : null,
				end_date: day(lease["end_date"]),
			};
		}),
	};
}

export function ownerDigestCopy(
	digest: OwnerDigest,
	month: string,
	firstName: string | null,
): DigestCopy {
	const monthName = formatDay(month, { month: "long" });
	const monthYear = formatDay(month, { month: "long", year: "numeric" });
	const today = formatDay(digest.today, { month: "long", day: "numeric" });
	const tracked = digest.tracked_leases > 0;

	const rent: DigestSection = tracked
		? {
				title: `Rent for ${monthName}`,
				rows: [
					{ label: "Due", value: MONEY.format(digest.rent_due) },
					{ label: "Received", value: MONEY.format(digest.rent_received) },
					...(digest.still_owed > 0
						? [
								{
									label: "Still owed, with earlier months",
									value: MONEY.format(digest.still_owed),
								},
							]
						: []),
				],
				note:
					digest.untracked_leases > 0
						? `${plural(digest.untracked_leases, "lease isn't", "leases aren't")} counted because you haven't started tracking rent on ${digest.untracked_leases === 1 ? "it" : "them"}.`
						: null,
				link: {
					label: "Open the rent roll",
					path: `/rent-roll?month=${month.slice(0, 7)}`,
				},
			}
		: {
				title: `Rent for ${monthName}`,
				rows: [],
				note: "Nothing to show: you weren't tracking rent on any lease that month. Start tracking from a lease's page to see it here.",
				link: { label: "Open your leases", path: "/leases" },
			};

	const more = digest.leases_ending - digest.next_leases.length;
	return {
		subject: `Your rentals in ${monthYear}`,
		preheader: tracked
			? `${MONEY.format(digest.rent_received)} received of ${MONEY.format(digest.rent_due)} due. ${digest.occupied} of ${plural(digest.units, "unit", "units")} occupied.`
			: `${digest.occupied} of ${plural(digest.units, "unit", "units")} occupied.`,
		heading: `Your rentals in ${monthYear}`,
		greeting: `Hi ${firstName?.trim() || "there"}, here is last month's rent and where your rentals stand on ${today}.`,
		sections: [
			rent,
			{
				title: "Occupancy",
				rows: [
					{
						label: "Occupied",
						value: `${digest.occupied} of ${plural(digest.units, "unit", "units")}`,
					},
				],
				note: null,
				link: { label: "Open your properties", path: "/properties" },
			},
			{
				title: "Leases ending in the next 60 days",
				rows: digest.next_leases.map((lease) => ({
					label: lease.unit
						? `${lease.property}, unit ${lease.unit}`
						: lease.property,
					value: formatDay(lease.end_date, { month: "short", day: "numeric" }),
				})),
				note:
					digest.leases_ending === 0
						? "None."
						: more > 0
							? `And ${plural(more, "more", "more")}.`
							: null,
				link: { label: "Open your leases", path: "/leases" },
			},
			{
				title: "Maintenance",
				rows: [
					{
						label: "Open requests",
						value: digest.open_maintenance.toLocaleString("en-US"),
					},
					...(digest.urgent_maintenance > 0
						? [
								{
									label: "Marked urgent",
									value: digest.urgent_maintenance.toLocaleString("en-US"),
								},
							]
						: []),
				],
				note: null,
				link: { label: "Open maintenance", path: "/maintenance" },
			},
		],
	};
}
