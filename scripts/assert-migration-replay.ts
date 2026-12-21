/**
 * CLI in front of scripts/migration-replay-assertions.ts, for
 * .github/workflows/migration-replay.yml.
 *
 * The workflow does the querying -- that is the part that needs a database --
 * and passes what it read to one of these subcommands. The comparisons
 * themselves live in the module next door, where
 * migration-replay-assertions.test.ts can fail them on purpose.
 *
 *   bun scripts/assert-migration-replay.ts applied <expected> <applied>
 *   bun scripts/assert-migration-replay.ts no-network <wrappers> <server> <tables>
 *   bun scripts/assert-migration-replay.ts test-cast   # rows on stdin
 *   bun scripts/assert-migration-replay.ts billing-insights   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts property-performance   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts owner-figures   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts blog-banlist   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts subscription-write-guard   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts local-day-and-trim   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts expenses   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts rent-roll   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts rent-late-alerts   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts collection-rate   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts revenue-trends   # JSON on stdin
 *   bun scripts/assert-migration-replay.ts occupancy-trends   # JSON on stdin
 *
 * Exit 0 on success, 1 on a failed assertion (with a GitHub `::error::`
 * annotation), 2 on misuse.
 */
import { readFileSync } from "node:fs";
import {
	type AssertionResult,
	errorAnnotation,
	warningAnnotation,
} from "./assertion-result";
import {
	assertBillingInsightsFromLedger,
	assertBlogBanlistGate,
	assertCollectionRate,
	assertEveryMigrationApplied,
	assertExpenses,
	assertLocalDayAndTrim,
	assertNoMigrationReachedTheNetwork,
	assertOccupancyTrends,
	assertOwnerFiguresComputed,
	assertPropertyPerformanceRentReceived,
	assertRentLateAlerts,
	assertRentRoll,
	assertRevenueTrends,
	assertSeededCast,
	assertSubscriptionWriteGuard,
} from "./migration-replay-assertions";

const USAGE = `usage:
  bun scripts/assert-migration-replay.ts applied <expected> <applied>
  bun scripts/assert-migration-replay.ts no-network <wrappers> <server> <tables>
  bun scripts/assert-migration-replay.ts test-cast   # rows on stdin
  bun scripts/assert-migration-replay.ts billing-insights   # JSON on stdin
  bun scripts/assert-migration-replay.ts property-performance   # JSON on stdin
  bun scripts/assert-migration-replay.ts owner-figures   # JSON on stdin
  bun scripts/assert-migration-replay.ts blog-banlist   # JSON on stdin
  bun scripts/assert-migration-replay.ts subscription-write-guard   # JSON on stdin
  bun scripts/assert-migration-replay.ts local-day-and-trim   # JSON on stdin
  bun scripts/assert-migration-replay.ts expenses   # JSON on stdin
  bun scripts/assert-migration-replay.ts rent-roll   # JSON on stdin
  bun scripts/assert-migration-replay.ts rent-late-alerts   # JSON on stdin
  bun scripts/assert-migration-replay.ts collection-rate   # JSON on stdin
  bun scripts/assert-migration-replay.ts revenue-trends   # JSON on stdin
  bun scripts/assert-migration-replay.ts occupancy-trends   # JSON on stdin`;

function finish(result: AssertionResult): never {
	if (!result.ok) {
		console.log(errorAnnotation(result.message));
		console.log(result.message);
		process.exit(1);
	}
	// No replay assertion returns `unverified` today -- each of them either
	// compares what it was given or refuses the input. The branch exists because
	// the shared type permits it, and printing a result that proved nothing as a
	// plain success line is the exact failure this gate family is about. Exit 1:
	// unlike the drift gate, this one runs against a stack it built itself, so
	// "could not check" means the run is broken rather than under-credentialled.
	if (result.unverified === true) {
		console.log(warningAnnotation(result.message));
		console.log(result.message);
		process.exit(1);
	}
	console.log(result.message);
	process.exit(0);
}

function misuse(reason: string): never {
	console.log(errorAnnotation(reason));
	console.log(USAGE);
	process.exit(2);
}

const [subcommand, ...args] = process.argv.slice(2);

// Plain conditionals rather than a switch: `finish` and `misuse` return
// `never`, which makes a trailing `break` unreachable code to tsc and its
// absence a fallthrough to biome. Nothing below the conditionals is reachable
// for a known subcommand.
if (subcommand === "applied") {
	if (args.length !== 2) misuse("`applied` takes exactly two arguments");
	finish(assertEveryMigrationApplied(args[0] ?? "", args[1] ?? ""));
}
if (subcommand === "no-network") {
	if (args.length !== 3) misuse("`no-network` takes exactly three arguments");
	finish(
		assertNoMigrationReachedTheNetwork(
			args[0] ?? "",
			args[1] ?? "",
			args[2] ?? "",
		),
	);
}
if (subcommand === "test-cast") {
	// fd 0, so this works the same under bun and node.
	finish(assertSeededCast(readFileSync(0, "utf8")));
}
if (subcommand === "billing-insights") {
	finish(assertBillingInsightsFromLedger(readFileSync(0, "utf8")));
}
if (subcommand === "property-performance") {
	finish(assertPropertyPerformanceRentReceived(readFileSync(0, "utf8")));
}
if (subcommand === "owner-figures") {
	finish(assertOwnerFiguresComputed(readFileSync(0, "utf8")));
}
if (subcommand === "blog-banlist") {
	finish(assertBlogBanlistGate(readFileSync(0, "utf8")));
}
if (subcommand === "subscription-write-guard") {
	finish(assertSubscriptionWriteGuard(readFileSync(0, "utf8")));
}
if (subcommand === "local-day-and-trim") {
	finish(assertLocalDayAndTrim(readFileSync(0, "utf8")));
}
if (subcommand === "expenses") {
	finish(assertExpenses(readFileSync(0, "utf8")));
}
if (subcommand === "rent-roll") {
	finish(assertRentRoll(readFileSync(0, "utf8")));
}
if (subcommand === "rent-late-alerts") {
	finish(assertRentLateAlerts(readFileSync(0, "utf8")));
}
if (subcommand === "collection-rate") {
	finish(assertCollectionRate(readFileSync(0, "utf8")));
}
if (subcommand === "revenue-trends") {
	finish(assertRevenueTrends(readFileSync(0, "utf8")));
}
if (subcommand === "occupancy-trends") {
	finish(assertOccupancyTrends(readFileSync(0, "utf8")));
}
misuse(`unknown subcommand ${JSON.stringify(subcommand ?? "")}`);
