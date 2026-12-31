import {
	buildTwoOwners,
	must,
	type OwnerFixture,
	type TwoOwners,
} from "./_helpers/two-owners";

/**
 * Phase 66.7: one landlord's bank import is out of reach of another.
 *
 * Owner A imports a file, matches two of its rows and leaves the rest open.
 * Owner B, signed in with the public key, then tries to read, change and match
 * all of it, and to use A's payments, charges and expenses for a row of B's
 * own. Each refusal is paired with the same call working for its owner, so a
 * wrong argument or a missing grant cannot pass for isolation.
 */

const SUITE = "Isolation test bank import";

const TABLES = [
	"bank_accounts",
	"bank_imports",
	"bank_transactions",
	"bank_matches",
	"bank_expense_matches",
];

const ROWS = [
	{ line: 1, date: "2020-03-02", amount: 500, description: "MATCHED DEPOSIT" },
	{ line: 2, date: "2020-03-03", amount: 40, description: "OPEN DEPOSIT" },
	{ line: 3, date: "2020-03-04", amount: 30, description: "PAID DEPOSIT" },
	{ line: 4, date: "2020-03-05", amount: -60, description: "MATCHED COST" },
	{ line: 5, date: "2020-03-06", amount: -70, description: "OPEN COST" },
	{ line: 6, date: "2020-03-07", amount: -90, description: "SPLIT COST" },
];

type RowName =
	| "MATCHED DEPOSIT"
	| "OPEN DEPOSIT"
	| "PAID DEPOSIT"
	| "MATCHED COST"
	| "OPEN COST"
	| "SPLIT COST";

describe("Bank import: one landlord cannot reach another's", () => {
	let owners: TwoOwners;
	let a: OwnerFixture;
	let b: OwnerFixture;
	const rowsOf = new Map<string, Map<string, string>>();
	const accountOf = new Map<string, string>();
	let receiptA = "";
	let expenseA = "";

	const row = (owner: OwnerFixture, name: RowName): string => {
		const id = rowsOf.get(owner.ownerId)?.get(name);
		if (!id) throw new Error(`No ${name} row for this owner`);
		return id;
	};

	async function importFile(owner: OwnerFixture): Promise<void> {
		const result = must(
			"import",
			await owner.client.rpc("import_bank_transactions", {
				p_account_name: SUITE,
				p_columns: { date: "Date" },
				p_file_name: "example.csv",
				p_rows: ROWS,
			}),
		);
		expect(result).toEqual({ added: ROWS.length, repeated: 0 });
		const saved = must(
			"read rows",
			await owners.service
				.from("bank_transactions")
				.select("id, description, account_id, bank_accounts!inner(name)")
				.eq("owner_user_id", owner.ownerId)
				.eq("bank_accounts.name", SUITE),
		);
		rowsOf.set(
			owner.ownerId,
			new Map(saved.map((r) => [String(r.description), String(r.id)])),
		);
		accountOf.set(owner.ownerId, String(saved[0]?.account_id));
	}

	beforeAll(async () => {
		owners = await buildTwoOwners(SUITE);
		({ a, b } = owners);
		// The same account name on both sides: names must not be shared.
		await importFile(a);
		await importFile(b);

		const receipt = must(
			"payment",
			await owners.service
				.from("rent_receipts")
				.insert({
					charge_id: a.paidChargeId,
					lease_id: a.leaseId,
					owner_user_id: a.ownerId,
					amount: 30,
					method: "check",
					received_date: "2020-03-04",
				})
				.select("id")
				.single(),
		);
		receiptA = String(receipt.id);
		const expense = must(
			"expense",
			await owners.service
				.from("expenses")
				.insert({
					owner_user_id: a.ownerId,
					property_id: a.propertyId,
					category: "supplies",
					vendor_name: "Example Hardware",
					amount: 70,
					expense_date: "2020-03-06",
				})
				.select("id")
				.single(),
		);
		expenseA = String(expense.id);

		const deposit = await a.client.rpc("match_bank_deposit", {
			p_transaction_id: row(a, "MATCHED DEPOSIT"),
			p_receipt_ids: [],
			p_charges: [{ charge_id: a.paidChargeId, amount: 470 }],
		});
		expect(deposit.error).toBeNull();
		const cost = await a.client.rpc("match_bank_withdrawal", {
			p_transaction_id: row(a, "MATCHED COST"),
			p_property_id: a.propertyId,
			p_unit_id: a.unitId,
			p_category: "repairs",
			p_vendor_name: "Example Plumbing",
		});
		expect(cost.error).toBeNull();
	});

	afterAll(async () => {
		await owners?.clear();
	});

	/** Everything of A's a leak could show. */
	const idsOfA = () => [
		a.leaseId,
		a.propertyId,
		a.openChargeId,
		receiptA,
		expenseA,
		...(rowsOf.get(a.ownerId)?.values() ?? []),
	];

	const snapshotOfA = async () =>
		Promise.all(
			TABLES.map(async (table) =>
				must(
					`snapshot ${table}`,
					await owners.service
						.from(table)
						.select("*")
						.eq("owner_user_id", a.ownerId)
						.order("created_at")
						.order(table.endsWith("matches") ? "transaction_id" : "id"),
				),
			),
		);

	it("keeps the two accounts of the same name apart", () => {
		expect(accountOf.get(a.ownerId)).toBeTruthy();
		expect(accountOf.get(b.ownerId)).toBeTruthy();
		expect(accountOf.get(a.ownerId)).not.toBe(accountOf.get(b.ownerId));
	});

	it.each(TABLES)(
		"%s: A reads A's rows, B reads none of them",
		async (table) => {
			const mine = await a.client
				.from(table)
				.select("owner_user_id")
				.eq("owner_user_id", a.ownerId);
			expect(mine.error).toBeNull();
			expect(mine.data?.length).toBeGreaterThan(0);

			const theirs = await b.client
				.from(table)
				.select("owner_user_id")
				.eq("owner_user_id", a.ownerId);
			expect(theirs.error).toBeNull();
			expect(theirs.data).toEqual([]);

			const everything = await b.client.from(table).select("owner_user_id");
			expect(everything.error).toBeNull();
			for (const r of everything.data ?? []) {
				expect(r.owner_user_id).toBe(b.ownerId);
			}
		},
	);

	it.each(TABLES)("%s: signed out, there is nothing to read", async (table) => {
		const { data, error } = await owners.signedOut.from(table).select("*");
		expect(error?.code).toBe("42501");
		expect(data).toBeNull();
	});

	it.each(TABLES)("%s: B cannot add a row directly", async (table) => {
		const { error } = await b.client
			.from(table)
			.insert({ owner_user_id: a.ownerId });
		expect(error?.code).toBe("42501");
	});

	it("the review lists show each landlord only their own", async () => {
		const read = async (owner: OwnerFixture) => {
			const deposits = await owner.client.rpc("get_bank_deposits");
			const withdrawals = await owner.client.rpc("get_bank_withdrawals");
			return JSON.stringify([
				must("deposits", deposits),
				must("withdrawals", withdrawals),
			]);
		};
		const forA = await read(a);
		const forB = await read(b);
		// The control: A's lists do carry these ids.
		for (const id of idsOfA()) {
			expect(forA).toContain(id);
			expect(forB).not.toContain(id);
		}
		expect(forB).toContain(row(b, "OPEN DEPOSIT"));
		expect(forB).toContain(row(b, "OPEN COST"));
	});

	it("B cannot learn which rows A has saved or matched", async () => {
		const repeated = (owner: OwnerFixture) =>
			owner.client.rpc("get_repeated_bank_lines", {
				p_account_id: accountOf.get(a.ownerId),
				p_rows: ROWS,
			});
		expect((await repeated(a)).data).toEqual([1, 2, 3, 4, 5, 6]);
		expect((await repeated(b)).data).toEqual([]);

		const matched = (owner: OwnerFixture) =>
			owner.client.rpc("bank_transaction_is_matched", {
				p_transaction_id: row(a, "MATCHED DEPOSIT"),
			});
		expect((await matched(a)).data).toBe(true);
		expect((await matched(b)).data).toBe(false);
	});

	it("signed out, none of the functions run", async () => {
		const calls = [
			owners.signedOut.rpc("get_bank_deposits"),
			owners.signedOut.rpc("get_bank_withdrawals"),
			owners.signedOut.rpc("import_bank_transactions", {
				p_account_name: SUITE,
				p_columns: {},
				p_file_name: "example.csv",
				p_rows: ROWS,
			}),
			owners.signedOut.rpc("match_bank_deposit", {
				p_transaction_id: row(a, "OPEN DEPOSIT"),
				p_receipt_ids: [],
				p_charges: [{ charge_id: a.openChargeId, amount: 40 }],
			}),
			owners.signedOut.rpc("match_bank_withdrawal", {
				p_transaction_id: row(a, "OPEN COST"),
				p_expense_id: expenseA,
			}),
			owners.signedOut.rpc("undo_bank_match", {
				p_transaction_id: row(a, "MATCHED COST"),
				p_today: "2020-04-01",
			}),
			owners.signedOut.rpc("forget_bank_payer", {
				p_transaction_ids: [row(a, "MATCHED DEPOSIT")],
			}),
		];
		for (const { error } of await Promise.all(calls)) {
			expect(error?.code).toBe("42501");
			expect(error?.message).toContain("permission denied for function");
		}
	});

	it("B cannot change, match, undo or remove what A imported", async () => {
		const before = await snapshotOfA();

		const ignored = await b.client
			.from("bank_transactions")
			.update({ ignored: true })
			.eq("id", row(a, "OPEN COST"))
			.select("id");
		expect(ignored.error).toBeNull();
		expect(ignored.data).toEqual([]);
		// The control: the same update reaches a row of B's own.
		const own = await b.client
			.from("bank_transactions")
			.update({ ignored: true })
			.eq("id", row(b, "MATCHED COST"))
			.select("id");
		expect(own.data).toEqual([{ id: row(b, "MATCHED COST") }]);

		// Not even its owner may rewrite a bank row's amount.
		const rewritten = await a.client
			.from("bank_transactions")
			.update({ amount: 1 })
			.eq("id", row(a, "OPEN COST"));
		expect(rewritten.error?.code).toBe("42501");

		// Runs as the caller, so it finds nothing of A's to change.
		const forgotten = await b.client.rpc("forget_bank_payer", {
			p_transaction_ids: [row(a, "MATCHED DEPOSIT")],
		});
		expect(forgotten.error).toBeNull();

		const removed = await b.client
			.from("bank_imports")
			.delete()
			.eq("owner_user_id", a.ownerId)
			.select("id");
		expect(removed.error).toBeNull();
		expect(removed.data).toEqual([]);

		const refused = [
			await b.client.rpc("match_bank_deposit", {
				p_transaction_id: row(a, "OPEN DEPOSIT"),
				p_receipt_ids: [],
				p_charges: [{ charge_id: b.openChargeId, amount: 40 }],
			}),
			await b.client.rpc("match_bank_withdrawal", {
				p_transaction_id: row(a, "OPEN COST"),
				p_property_id: b.propertyId,
				p_category: "repairs",
			}),
			await b.client.rpc("undo_bank_match", {
				p_transaction_id: row(a, "MATCHED DEPOSIT"),
				p_today: "2020-04-01",
			}),
			await b.client.rpc("undo_bank_match", {
				p_transaction_id: row(a, "MATCHED COST"),
				p_today: "2020-04-01",
			}),
		];
		for (const { error } of refused) {
			expect(error).toMatchObject({ code: "42501", message: "Access denied" });
		}

		expect(await snapshotOfA()).toEqual(before);
	});

	it("B cannot use A's payment, charge, expense, property or unit for B's own row", async () => {
		const deposit = (args: Record<string, unknown>) =>
			b.client.rpc("match_bank_deposit", {
				p_transaction_id: row(b, "OPEN DEPOSIT"),
				p_receipt_ids: [],
				p_charges: [],
				...args,
			});
		const cost = (args: Record<string, unknown>) =>
			b.client.rpc("match_bank_withdrawal", {
				p_transaction_id: row(b, "OPEN COST"),
				p_category: "repairs",
				...args,
			});
		expect((await deposit({ p_receipt_ids: [receiptA] })).error?.message).toBe(
			"That payment can no longer be matched.",
		);
		expect(
			(
				await deposit({
					p_charges: [{ charge_id: a.openChargeId, amount: 40 }],
				})
			).error?.message,
		).toBe("That charge can no longer be paid.");
		expect((await cost({ p_expense_id: expenseA })).error?.message).toBe(
			"That expense can no longer be matched.",
		);
		expect((await cost({ p_property_id: a.propertyId })).error?.message).toBe(
			"Choose one of your properties.",
		);
		expect(
			(await cost({ p_property_id: b.propertyId, p_unit_id: a.unitId })).error
				?.message,
		).toBe("The unit is not on this property");
	});

	it("the refused rows, payment, charge and expense all still work for their owner", async () => {
		const results = [
			await a.client.rpc("match_bank_deposit", {
				p_transaction_id: row(a, "OPEN DEPOSIT"),
				p_receipt_ids: [],
				p_charges: [{ charge_id: a.openChargeId, amount: 40 }],
			}),
			await a.client.rpc("match_bank_deposit", {
				p_transaction_id: row(a, "PAID DEPOSIT"),
				p_receipt_ids: [receiptA],
				p_charges: [],
			}),
			await a.client.rpc("match_bank_withdrawal", {
				p_transaction_id: row(a, "OPEN COST"),
				p_expense_id: expenseA,
			}),
			await a.client.rpc("undo_bank_match", {
				p_transaction_id: row(a, "MATCHED COST"),
				p_today: "2020-04-01",
			}),
			await b.client.rpc("match_bank_deposit", {
				p_transaction_id: row(b, "OPEN DEPOSIT"),
				p_receipt_ids: [],
				p_charges: [{ charge_id: b.openChargeId, amount: 40 }],
			}),
			await b.client.rpc("match_bank_withdrawal", {
				p_transaction_id: row(b, "OPEN COST"),
				p_property_id: b.propertyId,
				p_unit_id: b.unitId,
				p_category: "repairs",
			}),
		];
		expect(results.map(({ error }) => error)).toEqual(results.map(() => null));
	});

	it("A's split receipt is one line that B can't read or match", async () => {
		const splitId = crypto.randomUUID();
		const parts = must(
			"split",
			await a.client
				.from("expenses")
				.insert(
					[60, 30].map((amount) => ({
						owner_user_id: a.ownerId,
						property_id: a.propertyId,
						category: "supplies",
						vendor_name: "Example Hardware",
						amount,
						expense_date: "2020-03-07",
						split_id: splitId,
					})),
				)
				.select("id"),
		).map(({ id }) => String(id));

		const seen = await b.client
			.from("expenses")
			.select("id")
			.eq("split_id", splitId);
		expect(seen).toMatchObject({ error: null, data: [] });
		const stolen = await b.client.rpc("match_bank_withdrawal", {
			p_transaction_id: row(b, "SPLIT COST"),
			p_expense_id: parts[0],
		});
		expect(stolen.error?.message).toBe(
			"That expense can no longer be matched.",
		);

		const list = must(
			"withdrawals",
			await a.client.rpc("get_bank_withdrawals"),
		) as { expenses: { id: string; amount: number }[] };
		const lines = list.expenses.filter(({ id }) => parts.includes(id));
		expect(lines.map(({ amount }) => Number(amount))).toEqual([90]);

		const matched = await a.client.rpc("match_bank_withdrawal", {
			p_transaction_id: row(a, "SPLIT COST"),
			p_expense_id: lines[0]?.id,
		});
		expect(matched.error).toBeNull();
		const rows = must(
			"matches",
			await a.client
				.from("bank_expense_matches")
				.select("expense_id")
				.eq("transaction_id", row(a, "SPLIT COST")),
		);
		expect(rows.map(({ expense_id }) => String(expense_id)).sort()).toEqual(
			[...parts].sort(),
		);
	});

	it("A stops a matched deposit from suggesting its payer, and keeps the match", async () => {
		const read = async () =>
			JSON.stringify(
				must("deposits", await a.client.rpc("get_bank_deposits")),
			).split(row(a, "MATCHED DEPOSIT")).length - 1;
		// Once as reviewed, once as remembered.
		expect(await read()).toBe(2);
		const forget = (leaseId: string) =>
			a.client.rpc("forget_bank_payer", {
				p_transaction_ids: [row(a, "MATCHED DEPOSIT")],
				p_lease_id: leaseId,
			});
		// Another lease's payer is not this one.
		expect((await forget(b.leaseId)).error).toBeNull();
		expect(await read()).toBe(2);
		expect((await forget(a.leaseId)).error).toBeNull();
		expect(await read()).toBe(1);
	});
});
