#!/usr/bin/env bash
# Break each of this script's listed decision points in this repo's CI
# assertions and require a control to fail for it.
#
# It is NOT a claim of total branch coverage: the rows below are enumerated by
# hand, and a branch with no row here can still be uncovered. Review found
# exactly that -- the liveness clock's newest-commit comparison had no row and
# no mixed-timestamp fixture, so reading the OLDEST commit instead left the
# whole suite green. Adding a row is the fix for a gap like that; the rows are
# the record of which gaps have been closed.
#
#   bash scripts/mutation-sweep.sh                            # every row
#   SWEEP_SHARD=3 SWEEP_SHARDS=8 bash scripts/mutation-sweep.sh  # one shard
#   SWEEP_LIST=1 [SWEEP_SHARD=.. SWEEP_SHARDS=..] bash scripts/mutation-sweep.sh
#
# SHARDS. Each row re-runs the `scripts` and `src/lib/__tests__` suites, about
# 2 s locally and 17 s on a GitHub runner, almost all of it Vitest start-up, so
# one job's runtime grows with the row count: 179 rows ran past the old 45-minute
# limit. With SWEEP_SHARD=i and SWEEP_SHARDS=n set, row r runs only in shard
# ((r - 1) mod n) + 1, so every row runs in exactly one shard and the shards
# differ in size by at most one. Each shard runs its own baseline and restore
# check and fails on its own VACUOUS, NOT APPLIED or empty result; a row means
# exactly what it means unsharded. With neither variable set, every row runs.
# SWEEP_LIST=1 prints the rows a run would execute (`ROW<tab>r<tab>label`) and
# touches nothing; scripts/mutation-sweep.test.ts uses it to prove that the
# workflow's shards partition the rows.
#
# WHY THIS EXISTS, AND WHY IT IS COMMITTED. Two review passes over the gates in
# scripts/ each returned the same CLASS of defect: an assertion or a control
# that did not bind to what it claimed. Reviewing a third time would sample the
# class again; this enumerates it. Each row below breaks one branch and requires
# the suite to go red. A row reported VACUOUS is a branch nothing tests.
#
# WHAT IT STILL DOES NOT REACH: the fetching in
# scripts/verify-platform-config.ts. Its summary arithmetic was extracted into
# `summarizeResults` precisely so it could be covered by a unit test instead;
# what remains there is HTTP, which has no control short of a live run (the
# `config-drift` job is that run, on every PR touching these files and daily).
#
# It is in the repo rather than in a scratch directory because the earlier
# version of this was a shell script nobody else could run, which made
# "the mutations are each caught" a claim with nothing behind it -- the exact
# shape of defect it was written to find. (The workflow-contract mutations have
# since become ordinary committed tests, in scripts/workflow-contract.test.ts,
# because that module takes a directory and its fixtures need no mutation of
# tracked files. These cannot: they change module logic.)
#
# SAFETY. Refuses to run on a dirty tree, restores every file from a byte-exact
# backup through an EXIT trap, and verifies the restore before reporting. It
# never calls `git checkout` -- an earlier version did, over a whole directory,
# and silently discarded uncommitted work.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 9

LIST=${SWEEP_LIST:-}
SHARD=${SWEEP_SHARD:-}
SHARDS=${SWEEP_SHARDS:-}
if [ -z "$SHARD" ] && [ -z "$SHARDS" ]; then
  SHARD=1
  SHARDS=1
elif ! [[ $SHARD =~ ^[1-9][0-9]*$ && $SHARDS =~ ^[1-9][0-9]*$ ]] || [ "$SHARD" -gt "$SHARDS" ]; then
  echo "refusing to run: SWEEP_SHARD and SWEEP_SHARDS must both be set, as whole"
  echo "numbers with 1 <= SWEEP_SHARD <= SWEEP_SHARDS (got '$SHARD' and '$SHARDS')."
  exit 2
fi

if [ "$LIST" != 1 ] && { ! git diff --quiet || ! git diff --cached --quiet; }; then
  echo "refusing to run: the working tree has uncommitted changes, and this"
  echo "script edits tracked files. Commit or stash first."
  exit 2
fi

REPLAY=scripts/migration-replay-assertions.ts
PLATFORM=scripts/platform-config-assertions.ts
CONTRACT=scripts/workflow-contract.ts
RESULT=scripts/assertion-result.ts
REPLAY_CLI=scripts/assert-migration-replay.ts

FILES=("$REPLAY" "$PLATFORM" "$CONTRACT" "$RESULT" "$REPLAY_CLI")
if [ "$LIST" != 1 ]; then
  BACKUP=$(mktemp -d)
  LOG=$(mktemp)
  for f in "${FILES[@]}"; do cp "$f" "$BACKUP/$(basename "$f")"; done
  restore() { for f in "${FILES[@]}"; do cp "$BACKUP/$(basename "$f")" "$f"; done; }
  trap 'restore; rm -rf "$BACKUP" "$LOG"' EXIT
fi

caught=0; vacuous=0; unapplied=0
row=0; ran=0

# A heading between groups of rows; a listing prints only rows.
section() {
  if [ "$LIST" != 1 ]; then echo; echo "=== $1 ==="; fi
}

# $1 file, $2 needle, $3 replacement, $4 label
mutate() {
  local file=$1 needle=$2 replacement=$3 label=$4
  row=$((row + 1))
  if [ $(((row - 1) % SHARDS + 1)) -ne "$SHARD" ]; then return; fi
  ran=$((ran + 1))
  if [ "$LIST" = 1 ]; then
    printf 'ROW\t%d\t%s\n' "$row" "$label"
    return
  fi
  if ! NEEDLE="$needle" REPLACEMENT="$replacement" FILE="$file" python3 - <<'PY'
import os, pathlib, sys
p = pathlib.Path(os.environ["FILE"])
s = p.read_text()
needle = os.environ["NEEDLE"]
if needle not in s:
    sys.exit(3)
p.write_text(s.replace(needle, os.environ["REPLACEMENT"], 1))
PY
  then
    printf 'NOT APPLIED  %s\n' "$label"
    unapplied=$((unapplied + 1))
    restore
    return
  fi
  CI=true bun run test:unit -- scripts src/lib/__tests__ > "$LOG" 2>&1
  if [ $? -eq 0 ]; then
    printf 'VACUOUS      %s\n' "$label"
    vacuous=$((vacuous + 1))
  else
    printf 'caught       %s\n' "$label"
    caught=$((caught + 1))
  fi
  restore
}

if [ "$LIST" != 1 ]; then
  echo "=== baseline (shard $SHARD/$SHARDS) ==="
  CI=true bun run test:unit -- scripts src/lib/__tests__ > "$LOG" 2>&1
  if [ $? -ne 0 ]; then echo "baseline is RED; fix that before sweeping"; exit 1; fi
  grep -oE 'Tests  [0-9]+ passed' "$LOG"
fi

section "migration-replay assertions"
mutate "$REPLAY" 'return /^\d+$/.test(trimmed) ? Number(trimmed) : null;' \
                 'return /^\d*$/.test(trimmed) ? Number(trimmed) : null;' \
                 'parseCount accepts an empty string'
mutate "$REPLAY" 'if (expected === 0) {' 'if (expected === -1) {' \
                 'the zero-migration-files vacuity guard is removed'
mutate "$REPLAY" 'if (expected !== applied) {' 'if (false) {' \
                 'applied-vs-expected comparison always passes'
mutate "$REPLAY" 'if (wrappers !== 1) {' 'if (false) {' \
                 'the wrappers-present check always passes'
mutate "$REPLAY" 'if (server !== 0 || tables !== 0) {' 'if (false) {' \
                 'the Stripe-server/foreign-table check always passes'
mutate "$REPLAY" 'if (received.length === 0) {' 'if (false) {' \
                 'the no-rows guard is removed'
mutate "$REPLAY" 'if ([...widened].sort().join("\n") === expected.join("\n")) {' \
                 'if (false) {' \
                 'the t/f boolean diagnosis is removed'
mutate "$REPLAY" 'const duplicated = [' 'const duplicated: string[] = []; const unusedDuplicated = [' \
                 'duplicate-row detection is removed'
mutate "$REPLAY" 'if (trimmed === "") {' 'if (false) {' \
                 'empty billing-insights output is not reported as a broken fixture'
mutate "$REPLAY" 'const parsed = parseJsonObject(trimmed);
	if (parsed === null) {' 'const parsed = parseJsonObject(trimmed);
	if (false) {' \
                 'unparseable billing-insights output is compared anyway'
mutate "$REPLAY" 'if (value === null || typeof value !== "object" || Array.isArray(value)) {' \
                 'if (value === null || typeof value !== "object") {' \
                 'a JSON array is read as the billing-insights object'
mutate "$REPLAY" 'ownerA !== null &&
		ownerA["unpaidTotal"] === 0 &&' 'false &&
		ownerA["unpaidTotal"] === 0 &&' \
                 'the hard-coded-body diagnosis is removed'
mutate "$REPLAY" 'ownerA["unpaidTotal"] === 0 &&
		' '' \
                 'the hard-coded-body diagnosis ignores unpaidTotal'
mutate "$REPLAY" 'ownerA["unpaidCount"] === 0 &&
		' '' \
                 'the hard-coded-body diagnosis ignores unpaidCount'
mutate "$REPLAY" ' &&
		ownerA["lateFeeTotal"] === 0' '' \
                 'the hard-coded-body diagnosis ignores lateFeeTotal'
mutate "$REPLAY" 'if (actual === null) {' 'if (false) {' \
                 'a missing billing-insights call is not reported'
mutate "$REPLAY" 'if (actual[key] !== value) {' 'if (false) {' \
                 'the billing-insights figure comparison always passes'
mutate "$REPLAY" 'Object.entries(EXPECTED_BILLING_INSIGHTS)' 'Object.entries({})' \
                 'no billing-insights call is compared'
mutate "$REPLAY" 'EXPECTED_BILLING_INSIGHTS_EXECUTE,
		mismatches,' '{},
		mismatches,' \
                 'the billing-insights grants are not compared'
mutate "$REPLAY" 'if (parsed["guard_refuses_another_owner"] !== true) {' 'if (false) {' \
                 'the billing-insights guard result is ignored'
mutate "$REPLAY" 'if (parsed["guard_refuses_another_owner"] !== true) {' \
                 'if (parsed["guard_refuses_another_owner"] === false) {' \
                 'an unreported billing-insights guard result passes'
mutate "$REPLAY" '	if (mismatches.length > 0) {
		return {
			ok: false,
			message: `get_billing_insights does not return' '	if (false) {
		return {
			ok: false,
			message: `get_billing_insights does not return' \
                 'billing-insights mismatches are not reported'
mutate "$REPLAY" 'if (collected + unpaid - credit !== charged) {' 'if (false) {' \
                 'the balance-sheet partition check always passes'
mutate "$REPLAY" 'collectPartitionBreaks(label, actual, mismatches);' '' \
                 'no call is checked for the balance-sheet partition'
mutate "$REPLAY" '		collected === null ||
		unpaid === null ||
		credit === null ||
		charged === null' '		false' \
                 'a missing figure is also reported as a broken partition'
mutate "$REPLAY" 'return typeof value === "number" ? Math.round(value * 100) : null;' \
                 'return typeof value === "number" ? value * 100 : null;' \
                 'the partition compares floating-point dollars, not cents'
mutate "$REPLAY" '	if (actual === null) return;
	const collected' '	const collected' \
                 'the partition check reads a call that is missing'
mutate "$REPLAY" 'if (sum !== charged) {' 'if (false) {' \
                 'the by-type partition check always passes'
mutate "$REPLAY" '		collectTypeSplitBreaks(label, actual, mismatches);' '' \
                 'no call is checked for the by-type partition'
mutate "$REPLAY" 'if (charged === null || parts.some((part) => part === null)) return;' \
                 'if (charged === null) return;' \
                 'a missing by-type figure is also reported as a broken partition'
mutate "$REPLAY" '	if (actual === null) return;
	const parts = [' '	const parts = [' \
                 'the by-type partition check reads a call that is missing'
mutate "$REPLAY" '		cents(actual["creditTotal"]),
' '' \
                 'the by-type partition leaves out the credits'
mutate "$REPLAY" 'if (line === "") {' 'if (false) {' \
                 'empty property-performance output is not reported as a broken fixture'
mutate "$REPLAY" 'if (printed === null) {' 'if (false) {' \
                 'unparseable property-performance output is compared anyway'
mutate "$REPLAY" 'if (typeof today !== "string" || trailingStart === null) {' 'if (false) {' \
                 'an unusable today is compared anyway'
mutate "$REPLAY" 'return at(0) === ymd ? at(days) : null;' 'return at(days);' \
                 'a today that is no calendar day rolls over into a window'
mutate "$REPLAY" '? shiftYmd(today, -30) : null;' '? shiftYmd(today, -31) : null;' \
                 'the trailing window is expected to start a day early'
mutate "$REPLAY" 'taxRows.length > 0 &&' '' \
                 'an empty tax-year call is called the hard-coded body'
mutate "$REPLAY" 'taxRows.every((entry) => {' 'taxRows.some((entry) => {' \
                 'one zero row is called the hard-coded body'
mutate "$REPLAY" 'rowObject["total_revenue"] === 0 &&' '' \
                 'the old-body diagnosis ignores the revenue'
mutate "$REPLAY" ' &&
				rowObject["timeframe"] === TAX_2025_REQUEST' '' \
                 'the old-body diagnosis ignores the echoed window'
mutate "$REPLAY" 'if (!Array.isArray(actual)) {' 'if (false) {' \
                 'a missing property-performance call is not reported'
mutate "$REPLAY" 'if (actual.length !== rows.length) {' 'if (false) {' \
                 'a call with the wrong number of rows is not reported'
mutate "$REPLAY" '{ ...row },' '{},' \
                 'no property-performance row is compared'
mutate "$REPLAY" 'EXPECTED_PROPERTY_PERFORMANCE_EXECUTE,
		problems,' '{},
		problems,' \
                 'the property-performance grants are not compared'
mutate "$REPLAY" 'if (printed["backwards_range_sqlstate"] !== BACKWARDS_RANGE_SQLSTATE) {' 'if (false) {' \
                 'an accepted backwards range is ignored'
mutate "$REPLAY" 'if (guard !== true) {' 'if (false) {' \
                 'the property-performance guard result is ignored'
mutate "$REPLAY" 'if (guard !== true) {' 'if (guard === false) {' \
                 'an unreported property-performance guard result passes'
mutate "$REPLAY" 'if (problems.length > 0) {' 'if (false) {' \
                 'property-performance mismatches are not reported'
mutate "$REPLAY" 'for (const helper of LEDGER_HELPERS) {' 'for (const helper of [] as string[]) {' \
                 'the ledger helpers'"'"' grants are not compared'
mutate "$REPLAY" 'asJsonObject(helpers?.[helper]),
			NO_CLIENT_ROLE,' 'asJsonObject(helpers?.[helper]),
			{},' \
                 'a ledger helper'"'"'s grants are compared with nothing'
mutate "$REPLAY" '		collectYearEndTie(label, printed[label], problems);' '' \
                 'the year-end tie is not checked'
mutate "$REPLAY" '	owner_a_tie: { received: 383_350, expenses: 31_225 },' '' \
                 'owner A'"'"'s tie (a deleted property'"'"'s rent) is not checked'
mutate "$REPLAY" '		end === null ||' '		false ||' \
                 'a missing tie is reported as a mismatch, not as missing'
mutate "$REPLAY" '		spent === null ||' '		false ||' \
                 'a tie with no expense figure is not reported as missing'
mutate "$REPLAY" 'if (end - start !== table || table !== expected.received) {' \
                 'if (table !== expected.received) {' \
                 'the summary is not compared with the table'
mutate "$REPLAY" 'if (end - start !== table || table !== expected.received) {' \
                 'if (end - start !== table) {' \
                 'a tie on the wrong figure passes'
mutate "$REPLAY" 'if (spent !== tableSpent || tableSpent !== expected.expenses) {' \
                 'if (tableSpent !== expected.expenses) {' \
                 'the summary'"'"'s expenses are not compared with the table'"'"'s'
mutate "$REPLAY" 'if (spent !== tableSpent || tableSpent !== expected.expenses) {' \
                 'if (spent !== tableSpent) {' \
                 'an expense tie on the wrong figure passes'
mutate "$REPLAY" 'Object.entries(EVERY_PROPERTY_LISTED)' 'Object.entries({})' \
                 'the full property list is not checked'
mutate "$REPLAY" 'if (printed[key] !== value) {' 'if (false) {' \
                 'a property list cut short passes'
mutate "$REPLAY" 'Object.entries(EXPECTED_KEYSET_PAGES)' 'Object.entries({})' \
                 'no keyset page of the property list is compared'
mutate "$REPLAY" 'printed["keyset_cursor_without_keyset_sqlstate"] !== KEYSET_CURSOR_SQLSTATE' 'false' \
                 'a keyset cursor the function ignores without p_keyset passes'
mutate "$REPLAY" 'export function assertOwnerFiguresComputed(raw: string): AssertionResult {
	const text = raw.trim();
	if (text === "") {' 'export function assertOwnerFiguresComputed(raw: string): AssertionResult {
	const text = raw.trim();
	if (false) {' \
                 'empty owner-figures output is not reported as a broken fixture'
mutate "$REPLAY" 'if (parsedFigures === null) {' 'if (false) {' \
                 'unparseable owner-figures output is compared anyway'
mutate "$REPLAY" 'if (typeof today !== "string" || shiftYmd(today, 0) === null) {' \
                 'if (typeof today !== "string") {' \
                 'an owner-figures today that is no calendar day is compared anyway'
mutate "$REPLAY" 'if (diagnoses.length > 0) {' 'if (false) {' \
                 'an old owner-figures body is not named'
mutate "$REPLAY" 'atPath(printed, "dashboard_stats_a.units.occupancyChange") === 0 &&' '' \
                 'the dashboard-stats diagnosis ignores occupancyChange'
mutate "$REPLAY" 'atPath(printed, "dashboard_stats_a.revenue.growth") === 0 &&' '' \
                 'the dashboard-stats diagnosis ignores growth'
mutate "$REPLAY" '		!hasKey(stats, "occupancyChangeWindow")' '		true' \
                 'the dashboard-stats diagnosis ignores the window'
mutate "$REPLAY" 'asJsonObject(atPath(printed, "dashboard_v2_a.units")) !== null &&' '' \
                 'a missing v2 payload is called the old body'
mutate "$REPLAY" '!hasKey(atPath(printed, "dashboard_v2_a.units"), "occupancyChangeWindow")' 'false' \
                 'the v2 diagnosis is removed'
mutate "$REPLAY" 'atPath(printed, "expenses_c_year_to_date.year_over_year_change") === null &&' '' \
                 'the expense diagnosis ignores the change'
mutate "$REPLAY" '!hasKey(ytd, "year_over_year_prior_period")' 'true' \
                 'the expense diagnosis ignores the prior period'
mutate "$REPLAY" 'atPath(printed, "maintenance_a.total_cost") === 0 &&' '' \
                 'the maintenance diagnosis ignores the cost'
mutate "$REPLAY" '!hasKey(maintenance, "costed_requests")' 'true' \
                 'the maintenance diagnosis ignores costed_requests'
mutate "$REPLAY" 'hasKey(atPath(printed, "overview_a_window.overview"), "accounts_receivable")
	) {' 'false
	) {' \
                 'the financial-overview diagnosis is removed'
mutate "$REPLAY" '		hasKey(atPath(printed, "dashboard_v2_a.units"), "occupancyChangeWindow") &&' '' \
                 'the v2 trends diagnosis also names production'"'"'s body'
mutate "$REPLAY" '		!hasKey(trendOccupancy, "window")' '		false' \
                 'the v2 trends diagnosis is removed'
mutate "$REPLAY" '				month["occupied_units"] > month["total_units"]' '				false' \
                 'the occupancy series diagnosis is removed'
mutate "$REPLAY" '				month["occupied_units"] > month["total_units"]' '				month["occupied_units"] >= month["total_units"]' \
                 'a fully let month is called the series'"'"' old body'
mutate "$REPLAY" '		!hasKey(overview, "lease_profitability")' '		false' \
                 'the lease profitability diagnosis is removed'
mutate "$REPLAY" '		asJsonObject(overview) !== null &&' '' \
                 'a missing overview call is called the old body'
mutate "$REPLAY" $'for (const at of expected.series["position_a_months"]?.keys() ?? []) {' $'for (const at of [].keys()) {' \
                 'the helper is never compared with the series'
mutate "$REPLAY" $'\t\tconst monthsAgo = at + 1;\n\t\tconst helperRate = Array.isArray(printedHelper)' $'\t\tconst monthsAgo = at + 1;\n\t\tif (monthsAgo > 1) continue;\n\t\tconst helperRate = Array.isArray(printedHelper)' \
                 'the helper is compared with the series on one past month only'
mutate "$REPLAY" '		if (helperRate === undefined || helperRate !== seriesRate) {' '		if (helperRate !== seriesRate) {' \
                 'two missing rates pass as equal'
mutate "$REPLAY" '		if (helperRate === undefined || helperRate !== seriesRate) {' '		if (helperRate === undefined) {' \
                 'a disagreement of the helper and the series passes'
mutate "$REPLAY" '			OWNER_A_COUNTED_UNITS.has(lease.unit) &&' '' \
                 'the occupancy model counts a soft-deleted unit'"'"'s lease'
mutate "$REPLAY" '			RUNNING_STATUSES.has(lease.status) &&' '' \
                 'the occupancy model counts a lease that never ran'
mutate "$REPLAY" '	"terminated",
]);' ']);' \
                 'the occupancy model does not count a terminated lease on the days it ran'
mutate "$REPLAY" '			start <= to &&' '' \
                 'the occupancy model counts a lease before it starts'
mutate "$REPLAY" '			end >= from' '			true' \
                 'the occupancy model counts a lease after it ends'
mutate "$REPLAY" '		(total, lease) => total + lease.rent,' '		(total) => total,' \
                 'the rent model sums no lease'"'"'s rent'
mutate "$REPLAY" '(_, at) => shiftYmd(today, at - 29) ?? "",' '(_, at) => shiftYmd(today, at - 28) ?? "",' \
                 'the 30-day series is expected a day late'
mutate "$REPLAY" 'const day = lastDay < today ? lastDay : today;' 'const day = lastDay;' \
                 'this month'"'"'s 6-month point is expected on its last day, not today'
mutate "$REPLAY" 'const lastDay = shiftYmd(monthStartYmd(today, at - 4), -1) ?? "";' \
                 'const lastDay = monthStartYmd(today, at - 5);' \
                 'each 6-month point is expected on its month'"'"'s first day'
mutate "$REPLAY" $'\t\tshiftYmd(monthStartYmd(today, 1 - monthsAgo), -1) ?? "",\n\t];' $'\t\tmonthStartYmd(today, 1 - monthsAgo),\n\t];' \
                 $'the occupancy series\' month is expected to end on the next month\'s 1st'
mutate "$REPLAY" $'\t\tmonthStartYmd(today, -monthsAgo),\n\t\tshiftYmd' $'\t\tmonthStartYmd(today, 1 - monthsAgo),\n\t\tshiftYmd' \
                 'the occupancy series labels each month a month late'
mutate "$REPLAY" $'monthsAgo === 0 ? 50 : ownerAOccupancy(today, lastDay, lastDay);' $'monthsAgo === 0 ? 50 : ownerAOccupancy(today, from, lastDay);' \
                 'the occupancy model counts a past month by overlap, not on its last day'
mutate "$REPLAY" $'occupancy_rate: ownerAOccupancy(today, lastDay, lastDay),' $'occupancy_rate: ownerAOccupancy(today, today, today),' \
                 $'the helper months are expected on today, not on each month\'s last day'
mutate "$REPLAY" 'const l12RanOnM0 = (shiftYmd(today, -2) ?? "") <= monthStartYmd(today, 0);' 'const l12RanOnM0 = (shiftYmd(today, -2) ?? "") < monthStartYmd(today, 0);' \
                 'R3'"'"'s spend goes to L1 on the day L12 starts'
mutate "$REPLAY" 'if (!hasKey(parent, key)) {' 'if (false) {' \
                 'an absent owner figure is reported as undefined, not absent'
mutate "$REPLAY" 'if (actual !== value) {' 'if (false) {' \
                 'the owner-figure comparison always passes'
mutate "$REPLAY" 'if (!Array.isArray(actual) || actual.length !== rows.length) {' \
                 'if (!Array.isArray(actual)) {' \
                 'a series of the wrong length is not reported'
mutate "$REPLAY" '{ ...expectedRow },' '{},' \
                 'no series row is compared'
mutate "$REPLAY" 'if (JSON.stringify(actualKeys) !== JSON.stringify(keys)) {' 'if (false) {' \
                 'a key left behind in the overview is ignored'
mutate "$REPLAY" 'if (now !== null && then !== null) {' 'if (false) {' \
                 'the dashboard functions are not checked against their helper'
mutate "$REPLAY" 'if (cents(atPath(parsedFigures, path)) !== now - then) {' 'if (false) {' \
                 'a disagreement with the helper is ignored'
mutate "$REPLAY" 'EXPECTED_OWNER_FIGURES_EXECUTE,
	)) {' '{},
	)) {' \
                 'the owner-figure grants are not compared'
mutate "$REPLAY" 'if (guard?.[name] !== true) {' 'if (guard?.[name] === false) {' \
                 'an unreported owner-figure guard passes'
mutate "$REPLAY" 'if (failures.length > 0) {' 'if (false) {' \
                 'owner-figure mismatches are not reported'
mutate "$REPLAY" 'const window = `${shiftYmd(today, -30)}/${today}`;' \
                 'const window = `${shiftYmd(today, -31)}/${today}`;' \
                 'the trend window is expected to start a day early'
mutate "$REPLAY" 'return utcYmd(year - 1, month - 1, Math.min(day, lastDay));' \
                 'return utcYmd(year - 1, month - 1, day);' \
                 'February 29 a year back rolls over into March'
mutate "$REPLAY" 'monthStartYmd(today, at - 11).slice(0, 7),' 'monthStartYmd(today, at - 12).slice(0, 7),' \
                 'the 12 months are expected a month early'
mutate "$REPLAY" 'daysBetween(monthStartYmd(today, -3), monthStartYmd(today, -1)) * 24 - 58;' \
                 'daysBetween(monthStartYmd(today, -3), monthStartYmd(today, -1)) * 24 - 34;' \
                 'a resolution is measured from the wrong hour'
mutate "$REPLAY" 'pending: PENDING_AT_MONTH_END[at] ?? 0,' 'pending: 1,' \
                 'a request open across month ends is not expected'
mutate "$REPLAY" '			tileOpen !== trendOpen ||' '' \
                 'the open-maintenance tile is not compared with its trend'
mutate "$REPLAY" '			tileOpen !== propertyOpen' '			false' \
                 'the open-maintenance tile is not compared with the property rows'
mutate "$REPLAY" '		["dashboard_v2_a", "dashboard_stats_a"],' '' \
                 'owner A'"'"'s open-maintenance count is not checked'
mutate "$REPLAY" 'atPath(printed, "dashboard_v2_a.maintenance_open") === 2 &&' 'false &&' \
                 'the status-open maintenance body is not named'
mutate "$REPLAY" 'if (typeof tileOpen === "number" && statsOpen !== tileOpen) {' 'if (false) {' \
                 'get_dashboard_stats'"'"' open maintenance is not compared with the tile'
mutate "$REPLAY" '			"dashboard_stats_a.maintenance_open": 3,' '' \
                 'owner A'"'"'s get_dashboard_stats open maintenance is not pinned'
mutate "$REPLAY" '			"dashboard_stats_b.maintenance_open": 2,' '' \
                 'owner B'"'"'s get_dashboard_stats open maintenance is not pinned'
mutate "$REPLAY" 'atPath(printed, "dashboard_stats_a.maintenance_open") === 2 &&' 'false &&' \
                 'the status-open get_dashboard_stats body is not named'
mutate "$REPLAY" 'if (blogText === "") {' 'if (false) {' \
                 'empty blog-banlist output is not reported as a broken fixture'
mutate "$REPLAY" 'if (blogParsed === null) {' 'if (false) {' \
                 'unparseable blog-banlist output is compared anyway'
mutate "$REPLAY" 'contentCase?.["state"] === "23514" &&' 'false &&' \
                 'the content-only blog body is not named'
mutate "$REPLAY" 'titleCase?.["state"] === "00000" &&' '' \
                 'the content-only diagnosis ignores the title'
mutate "$REPLAY" 'excerptCase?.["state"] === "00000"
	) {' 'true
	) {' \
                 'the content-only diagnosis ignores the excerpt'
mutate "$REPLAY" 'contentCase?.["state"] === "23514" &&' 'true &&' \
                 'the content-only diagnosis ignores the content'
mutate "$REPLAY" 'for (const [label, expected] of Object.entries(EXPECTED_BLOG_BANLIST)) {' \
                 'for (const [label, expected] of Object.entries({ "clean-published": EXPECTED_BLOG_BANLIST["clean-published"] })) {' \
                 'only one blog-banlist case is compared'
mutate "$REPLAY" '{ state: expected.state, message: expected.message ?? null },' \
                 '{ state: expected.state },' \
                 'a blog rejection'"'"'s message (phrase and field) is not compared'
mutate "$REPLAY" '		EXPECTED_BLOG_BANLIST_PRIVILEGES,' '		{},' \
                 'the blog trigger function'"'"'s privileges are not compared'
mutate "$REPLAY" ': { ...privileges, config: JSON.stringify(privileges["config"]) },' \
                 ': { ...privileges, config: '"'"'["search_path=public"]'"'"' },' \
                 'the blog trigger function'"'"'s search_path is not compared'
mutate "$REPLAY" '		EXPECTED_BLOG_BANLIST_TRIGGER,' '		{},' \
                 'the blog trigger itself is not compared'
mutate "$REPLAY" '	"update-published-to-published": personaHit("title"),' \
                 '	"update-published-to-published": ACCEPTED,' \
                 'the blog expectation stops gating an edit of a published post'
mutate "$REPLAY" '	"update-in-review-to-in-review": phraseHit("autopay", "excerpt"),' \
                 '	"update-in-review-to-in-review": ACCEPTED,' \
                 'the blog expectation stops gating an edit of an in-review post'
mutate "$REPLAY" '	"update-published-clean-edit": ACCEPTED,' \
                 '	"update-published-clean-edit": personaHit("title"),' \
                 'the blog expectation rejects a clean edit of a published post'
mutate "$REPLAY" '	"update-published-ungated-field": ACCEPTED,' \
                 '	"update-published-ungated-field": personaHit("title"),' \
                 'the blog expectation gates an edit that changes no gated field'
mutate "$REPLAY" '	"update-published-legacy-edit": personaHit("title"),' \
                 '	"update-published-legacy-edit": ACCEPTED,' \
                 'the blog expectation lets an older post'"'"'s violation through a gated edit'
mutate "$REPLAY" '	"update-published-legacy-slug": personaHit("title"),' \
                 '	"update-published-legacy-slug": ACCEPTED,' \
                 'the blog expectation stops gating a slug edit of a published post'
mutate "$REPLAY" '	"update-published-legacy-meta": personaHit("title"),' \
                 '	"update-published-legacy-meta": ACCEPTED,' \
                 'the blog expectation stops gating a meta description edit of a published post'
mutate "$REPLAY" '	"update-published-legacy-category": personaHit("title"),' \
                 '	"update-published-legacy-category": ACCEPTED,' \
                 'the blog expectation stops gating a category edit of a published post'
mutate "$REPLAY" '	"update-published-to-draft": ACCEPTED,' \
                 '	"update-published-to-draft": personaHit("title"),' \
                 'the blog expectation blocks unpublishing an older post'
mutate "$REPLAY" '	"update-null-status-to-published": personaHit("title"),' \
                 '	"update-null-status-to-published": ACCEPTED,' \
                 'the blog expectation lets a status-less row publish ungated'
mutate "$REPLAY" 'editCase?.["state"] === "00000" &&' 'false &&' \
                 'the ungated-edit blog body is not named'
mutate "$REPLAY" 'editCase?.["state"] === "00000" &&' 'true &&' \
                 'the ungated-edit diagnosis ignores the published edit'
mutate "$REPLAY" 'inReviewEditCase?.["state"] === "00000" &&' '' \
                 'the ungated-edit diagnosis ignores the in-review edit'
mutate "$REPLAY" 'legacyEditCase?.["state"] === "00000" &&' '' \
                 'the ungated-edit diagnosis ignores the older post'"'"'s edit'
mutate "$REPLAY" 'draftCase?.["state"] === "23514"
	) {' 'true
	) {' \
                 'the ungated-edit diagnosis ignores the draft'"'"'s move to published'
mutate "$REPLAY" '		message: `banlist hit: property owner (persona word found in ${field})`,' \
                 '		message: `banlist hit: property owner (persona word found in content)`,' \
                 'the blog expectation names no field for a persona hit'
mutate "$REPLAY" 'acl: "{postgres=X/postgres}",' \
                 'acl: "{=X/postgres,postgres=X/postgres,service_role=X/postgres}",' \
                 'the blog expectation keeps the EXECUTE grants the chain had before 20261110123049'
mutate "$REPLAY" '	if (mismatches.length > 0) {
		return {
			ok: false,
			message: `validate_blog_post does not decide' '	if (false) {
		return {
			ok: false,
			message: `validate_blog_post does not decide' \
                 'a blog-banlist mismatch passes'

mutate "$REPLAY" 'if (localDayText === "") {' 'if (false) {' \
                 'empty local-day-and-trim output is not reported as a broken fixture'
mutate "$REPLAY" 'if (localDayParsed === null) {' 'if (false) {' \
                 'unparseable local-day-and-trim output is compared anyway'
mutate "$REPLAY" 'if (tabInsert?.["state"] === "42501") {' 'if (false) {' \
                 'the local-day-and-trim js_trim grant defect is not named'
mutate "$REPLAY" 'Object.entries(EXPECTED_LOCAL_DAY_AND_TRIM)' 'Object.entries({})' \
                 'no local-day-and-trim case is compared'
mutate "$REPLAY" '"day-far": { offset: 0 },' '"day-far": { offset: -9832 },' \
                 'the local-day-and-trim expectation keeps a far p_today'
mutate "$REPLAY" '		anon: false,
		authenticated,
' '		authenticated,
' \
                 'the local-day-and-trim expectation stops checking anon EXECUTE'
mutate "$REPLAY" 'if (localDayMismatches.length > 0) {' 'if (false) {' \
                 'a local-day-and-trim mismatch passes'

mutate "$REPLAY" 'if (expensesText === "") {' 'if (false) {' \
                 'empty expenses output is not reported as a broken fixture'
mutate "$REPLAY" 'if (expensesParsed === null) {' 'if (false) {' \
                 'unparseable expenses output is compared anyway'
mutate "$REPLAY" 'oldClient?.["state"] === "23502" ||' 'false ||' \
                 'the old-client expense insert refused by NOT NULL is not named'
mutate "$REPLAY" '|| oldClient?.["state"] === "42501") {' '|| false) {' \
                 'the old-client expense insert refused by the policy is not named'
mutate "$REPLAY" 'if (isPositiveCount(readers?.["maintenance_delta"])) {' 'if (false) {' \
                 'maintenance spend that counts a property expense is not named'
mutate "$REPLAY" 'return typeof value === "number" && value > 0;' \
                 'return typeof value === "number" && value > 1;' \
                 'the expenses named defects ignore a count of one'
mutate "$REPLAY" 'noResurrect !== null &&' 'false &&' \
                 'the generator re-creating a deleted occurrence is not named'
mutate "$REPLAY" '(noResurrect["status"] === "active" ||' '(false ||' \
                 'the generator diagnosis ignores a reactivated soft-deleted occurrence'
mutate "$REPLAY" 'isPositiveCount(noResurrect["first"]) ||' 'false ||' \
                 'the generator diagnosis ignores a first run that inserted'
mutate "$REPLAY" 'isPositiveCount(noResurrect["hard_deleted_rows"]) ||' 'false ||' \
                 'the generator diagnosis ignores a hard-deleted occurrence brought back'
mutate "$REPLAY" 'isPositiveCount(noResurrect["second"]))' 'false)' \
                 'the generator diagnosis ignores a second run that inserted'
mutate "$REPLAY" 'Object.entries(EXPECTED_EXPENSES)' 'Object.entries({})' \
                 'no expenses case is compared'
mutate "$REPLAY" 'return { state, constraint, message };' 'return { state };' \
                 'an expense refusal is compared by SQLSTATE alone, not by the guard'
mutate "$REPLAY" 'unit_is_ua1: true,
		category: "repairs",' 'unit_is_ua1: true,
		category: null,' \
                 'the expenses expectation lets the old-client insert go uncategorised'
mutate "$REPLAY" '"b-select-a": { state: "00000", rows: 0 },' \
                 '"b-select-a": { state: "00000", rows: 1 },' \
                 'the expenses expectation lets owner B read owner A expenses'
mutate "$REPLAY" '"receipt-upload-b": { state: "42501" },' \
                 '"receipt-upload-b": { state: "00000" },' \
                 'the expenses expectation lets owner B upload to owner A receipts'
mutate "$REPLAY" '"property-hard-delete": {
		state: "00000",' '"property-hard-delete": {
		state: "42501",' \
                 'the expenses expectation lets a property hard delete fail mid-cascade'
mutate "$REPLAY" 'expense_state: "00000",' 'expense_state: "42501",' \
                 'the expenses expectation refuses an update of an expense whose property is gone'
mutate "$REPLAY" 'rule_state: "00000",' 'rule_state: "42501",' \
                 'the expenses expectation refuses an update of a rule whose property is gone'
mutate "$REPLAY" 'lapsed_owner_rows: 0,' 'lapsed_owner_rows: 3,' \
                 'the expenses expectation lets the generator add a lapsed owner'"'"'s entries'
mutate "$REPLAY" 'returned_owner_rows: 3,' 'returned_owner_rows: 0,' \
                 'the expenses expectation lets a returning owner'"'"'s missed entries go missing'
mutate "$REPLAY" 'lease_expenses: 75,' 'lease_expenses: 1275,' \
                 'the expenses expectation charges a lease the whole-property cost'
mutate "$REPLAY" 'queued_receipt: 1,' 'queued_receipt: 0,' \
                 'the expenses expectation lets a cascaded expense keep its receipt unqueued'
mutate "$REPLAY" 'backoff_count: 0,' 'backoff_count: 2,' \
                 'the expenses expectation lets a storage-cleanup run retake the rows it just claimed'
mutate "$REPLAY" 'document_queued: 0,' 'document_queued: 1,' \
                 'the expenses expectation lets a document row queue another owner'"'"'s object'
mutate "$REPLAY" 'photo_queued: 0,' 'photo_queued: 1,' \
                 'the expenses expectation lets a photo row queue another owner'"'"'s object'
mutate "$REPLAY" '"privileges-claim_storage_object_deletions": localDayExecute(false),' \
                 '"privileges-claim_storage_object_deletions": localDayExecute(true),' \
                 'the expenses expectation lets an owner claim the storage-cleanup queue'
mutate "$REPLAY" 'settle_parked: 1,' 'settle_parked: 0,' \
                 'the expenses expectation lets a storage-cleanup settle leave a failed tenth attempt unparked'
mutate "$REPLAY" 'parked_claims: 0,' 'parked_claims: 1,' \
                 'the expenses expectation lets a storage-cleanup claim retake a parked row'
mutate "$REPLAY" 'parked_only_requests: 0,' 'parked_only_requests: 1,' \
                 'the expenses expectation lets the storage-cleanup invoker POST for parked rows alone'
mutate "$REPLAY" 'live_parked_left: 0,' 'live_parked_left: 1,' \
                 'the expenses expectation lets a parked path a live row names survive the claim'"'"'s sweep'
mutate "$REPLAY" 'foreign_document_queued: true,' 'foreign_document_queued: false,' \
                 'the expenses expectation lets another owner'"'"'s live row keep a queued file from removal'
mutate "$REPLAY" '"privileges-generate_recurring_expenses": localDayExecute(false),' \
                 '"privileges-generate_recurring_expenses": localDayExecute(true),' \
                 'the expenses expectation lets an owner run the generator'
mutate "$REPLAY" 'other_rows: 3,' 'other_rows: 0,' \
                 'the expenses expectation lets one failing rule stop every other rule'
mutate "$REPLAY" 'unitless_request_expense_moved: true,' 'unitless_request_expense_moved: false,' \
                 'the expenses expectation leaves a moved unit'"'"'s request cost behind'
mutate "$REPLAY" 'parked_rule_active: false,' 'parked_rule_active: true,' \
                 'the expenses expectation keeps a rule live after its unit moves onto a soft-deleted property'
mutate "$REPLAY" 'clear_state: "42501",' 'clear_state: "00000",' \
                 'the expenses expectation lets an ended rule be extended'
mutate "$REPLAY" 'rule_active_after_restore: false,' 'rule_active_after_restore: true,' \
                 'the expenses expectation lets a reactivated property restart its rules'
mutate "$REPLAY" '"unit-move-cross-owner": { state: "42501" },' \
                 '"unit-move-cross-owner": { state: "00000" },' \
                 'the expenses expectation lets a unit'"'"'s costs move onto another account'"'"'s property'
mutate "$REPLAY" $'\t\trows: 1,\n\t\trule_active_after_delete: false,' \
                 $'\t\trows: 1,\n\t\trule_active_after_delete: true,' \
                 'the expenses expectation keeps a rule live after its unit is soft-deleted'
mutate "$REPLAY" 'create_state: "23514",' 'create_state: "00000",' \
                 'the expenses expectation lets a rule be created on a soft-deleted unit'
mutate "$REPLAY" 'point_state: "23514",' 'point_state: "00000",' \
                 'the expenses expectation lets a live rule move onto a soft-deleted unit'
mutate "$REPLAY" $'\t\trule_unit_is_null: true,\n\t\trule_active: false,' \
                 $'\t\trule_unit_is_null: true,\n\t\trule_active: true,' \
                 'the expenses expectation keeps a hard-deleted unit'"'"'s rule live as a whole-property rule'
mutate "$REPLAY" $'"generator-skips-deleted-unit": {\n\t\tstate: "00000",\n\t\trows: 0,' \
                 $'"generator-skips-deleted-unit": {\n\t\tstate: "00000",\n\t\trows: 3,' \
                 'the expenses expectation lets the generator run a rule on a soft-deleted unit'
mutate "$REPLAY" 'delete_default_rows: 0,' 'delete_default_rows: 1,' \
                 'the expenses expectation lets an owner delete a default document category'
mutate "$REPLAY" 'flip_state: "42501",' 'flip_state: "00000",' \
                 'the expenses expectation lets an owner unmark a default document category'
mutate "$REPLAY" $'\t\tbefore_state: "22023",' $'\t\tbefore_state: "00000",' \
                 'the expenses expectation lets a rule'"'"'s last date fall before an entry it added'
mutate "$REPLAY" 'legacy_edit_state: "00000",' 'legacy_edit_state: "22023",' \
                 'the expenses expectation refuses a rule edit that leaves its last date alone'
mutate "$REPLAY" 'unit_clear_state: "23514",' 'unit_clear_state: "00000",' \
                 'the expenses expectation lets an entry of a recurring expense drop its unit'
mutate "$REPLAY" 'property_change_state: "23514",' 'property_change_state: "00000",' \
                 'the expenses expectation lets an entry of a recurring expense move property'
mutate "$REPLAY" 'request_state: "23514",' 'request_state: "00000",' \
                 'the expenses expectation lets an entry of a recurring expense take a maintenance request'
mutate "$REPLAY" 'old_entry_edit_state: "00000",' 'old_entry_edit_state: "23514",' \
                 'the expenses expectation locks the older entries of a rule moved to another unit'
mutate "$REPLAY" 'relink_state: "42501",' 'relink_state: "00000",' \
                 'the expenses expectation lets the owner link an expense to a recurring expense'
mutate "$REPLAY" 'insert_link_state: "42501",' 'insert_link_state: "00000",' \
                 'the expenses expectation lets the owner insert an entry of a recurring expense'
mutate "$REPLAY" 'entries_moved: 2,' 'entries_moved: 0,' \
                 'the expenses expectation leaves a moved unit'"'"'s recurring entries behind'
mutate "$REPLAY" 'mismatch_state: "23514",' 'mismatch_state: "00000",' \
                 'the expenses expectation lets a privileged write link an entry off its rule'"'"'s location'
mutate "$REPLAY" 'on_next_state: "22023",' 'on_next_state: "00000",' \
                 'the expenses expectation lets an entry of a live recurring expense take its next due date'
mutate "$REPLAY" 'past_last_date_state: "22023",' 'past_last_date_state: "00000",' \
                 'the expenses expectation lets an entry of a live recurring expense move past its last date'
mutate "$REPLAY" 'stopped_rule_state: "00000",' 'stopped_rule_state: "22023",' \
                 'the expenses expectation refuses a later date to an entry of a stopped recurring expense'
mutate "$REPLAY" 'move_state: "22023",' 'move_state: "00000",' \
                 'the expenses expectation lets a privileged write move an entry onto its next due date'
mutate "$REPLAY" 'insert_state: "00000",' 'insert_state: "22023",' \
                 'the expenses expectation refuses an insert past the next due date as a date change'
mutate "$REPLAY" 'between_state: "22023",' 'between_state: "00000",' \
                 'the expenses expectation lets a rule'"'"'s last date fall before an entry the owner moved'
mutate "$REPLAY" 'deleted_entry_state: "22023",' 'deleted_entry_state: "00000",' \
                 'the expenses expectation lets a rule'"'"'s last date fall before a soft-deleted entry'
mutate "$REPLAY" 'earlier_entry_state: "22023",' 'earlier_entry_state: "00000",' \
                 'the expenses expectation drops the occurrence bound once an entry moved earlier'
mutate "$REPLAY" 'ended_rule_state: "22023",' 'ended_rule_state: "00000",' \
                 'the expenses expectation lets an entry move after an ended rule'"'"'s last date'
mutate "$REPLAY" 'stopped_end_after_state: "22023",' 'stopped_end_after_state: "00000",' \
                 'the expenses expectation lets an entry move after a stopped rule'"'"'s last date'
mutate "$REPLAY" $'past_last_date_message:\n\t\t\t"The date must be before <date>, the date of the next entry this recurring expense adds.",' \
                 $'past_last_date_message:\n\t\t\t"The date must be on or before <date>, the last date of this recurring expense.",' \
                 'the expenses expectation names the looser bound when both entry date refusals apply'
mutate "$REPLAY" 'if (expensesMismatches.length > 0) {' 'if (false) {' \
                 'an expenses mismatch passes'

mutate "$REPLAY" 'if (rollText === "") {' 'if (false) {' \
                 'empty rent roll output is not reported as a broken fixture'
mutate "$REPLAY" 'if (rollParsed === null) {' 'if (false) {' \
                 'unparseable rent roll output is compared anyway'
mutate "$REPLAY" 'if (typeof today !== "string" || ownerDay === null) {' 'if (false) {' \
                 'a rent roll fixture that printed no day is compared anyway'
mutate "$REPLAY" 'if (rollParsed["anon_error"] !== "42501") {' 'if (false) {' \
                 'a rent roll answered to a caller with no user is not named'
mutate "$REPLAY" 'if (leaked.length > 0) {' 'if (false) {' \
                 'a cross-owner rent roll row is not named'
mutate "$REPLAY" 'label === "b_current" ? RENT_ROLL_OWNER_A_IDS : RENT_ROLL_OWNER_B_IDS;' \
                 'label === "b_current" ? new Set<string>() : RENT_ROLL_OWNER_B_IDS;' \
                 'owner B'"'"'s rent roll is never checked for owner A'"'"'s rows'
mutate "$REPLAY" 'label === "b_current" ? RENT_ROLL_OWNER_A_IDS : RENT_ROLL_OWNER_B_IDS;' \
                 'label === "b_current" ? RENT_ROLL_OWNER_A_IDS : new Set<string>();' \
                 'owner A'"'"'s rent rolls are never checked for owner B'"'"'s rows'
mutate "$REPLAY" 'if (excluded.length > 0) {' 'if (false) {' \
                 'a soft-deleted unit, property or lease, or a draft, in the rent roll is not named'
mutate "$REPLAY" 'if (zero !== undefined) {' 'if (false) {' \
                 'an untracked lease shown as $0 is not named'
mutate "$REPLAY" 'if (shown !== undefined) {' 'if (false) {' \
                 'an untracked lease showing a ledger figure is not named'
mutate "$REPLAY" '].filter(([, value]) => value !== null);' '].filter(() => false);' \
                 'the untracked-figure checks read no figure'
mutate "$REPLAY" 'return subtotal?.["tracked_leases"] === 0;' 'return false;' \
                 'an untracked-only subtotal is never checked for $0'
mutate "$REPLAY" 'if (roll !== null && !vacant) {' 'if (false) {' \
                 'a dropped vacant unit is not named'
mutate "$REPLAY" 'if (unit103.length === 1) {' 'if (false) {' \
                 'a merged move-out and move-in is not named'
mutate "$REPLAY" $'\t\t\tSEED_L1.voidedCharge,\n\t\t) ||' $'\t\t\tSEED_L1.voidedCharge,\n\t\t) && false ||' \
                 'a voided charge counted in Charged is not named'
mutate "$REPLAY" $'\t\t\t-SEED_L1.voidedCharge,\n\t\t)\n\t) {' $'\t\t\t-SEED_L1.voidedCharge,\n\t\t) && false\n\t) {' \
                 'a voided reversal counted in Charged is not named'
mutate "$REPLAY" $'l1PreviousExpected["month_balance"],\n\t\t\tSEED_L1.opening,\n\t\t) ||' \
                 $'l1PreviousExpected["month_balance"],\n\t\t\tSEED_L1.opening,\n\t\t) && false ||' \
                 'an opening line in Month balance is not named'
mutate "$REPLAY" $'l1PreviousExpected["charged"],\n\t\t\tSEED_L1.opening,\n\t\t) ||' \
                 $'l1PreviousExpected["charged"],\n\t\t\tSEED_L1.opening,\n\t\t) && false ||' \
                 'an opening line in Charged is not named'
mutate "$REPLAY" $'\t\t\t-SEED_L1.opening,\n\t\t)\n\t) {' $'\t\t\t-SEED_L1.opening,\n\t\t) && false\n\t) {' \
                 'an opening line missing from Earlier balance is not named'
mutate "$REPLAY" $'\t\t\tSEED_L2.receiptOnL1,\n\t\t) ||' $'\t\t\tSEED_L2.receiptOnL1,\n\t\t) && false ||' \
                 'a receipt counted on the lease it names is not named'
mutate "$REPLAY" $'\t\t\t-SEED_L2.receiptOnL1,\n\t\t)\n\t) {' $'\t\t\t-SEED_L2.receiptOnL1,\n\t\t) && false\n\t) {' \
                 'a receipt missing from the charge it pays is not named'
mutate "$REPLAY" 'if (l5Previous !== null && l5Previous["days_late"] !== null) {' 'if (false) {' \
                 'a past month'"'"'s days late counting a later charge is not named'
mutate "$REPLAY" 'if (l2Current !== null && l2Current["days_late"] !== null) {' 'if (false) {' \
                 'an undated charge counted late in the rent roll is not named (D-05)'
mutate "$REPLAY" 'EXPECTED_RENT_ROLL_L2_SUMMARY,' '{},' \
                 'the ledger summary the rent roll must agree with is not compared'
mutate "$REPLAY" 'charged: SEED_L2.monthRent + SEED_L2.undatedCharge,' 'charged: SEED_L2.monthRent,' \
                 'the rent roll expectation leaves the undated charge out of Charged'
mutate "$REPLAY" 'if (inRow !== undefined || inTotal !== undefined) {' 'if (inTotal !== undefined) {' \
                 'a lease rent_amount inside a row figure is not named'
mutate "$REPLAY" 'if (inRow !== undefined || inTotal !== undefined) {' 'if (inRow !== undefined) {' \
                 'a lease rent_amount inside a rent roll total is not named'
mutate "$REPLAY" 'expectedRentRollLateOn(today),' '{},' \
                 'the rent roll fixture'"'"'s late dates are not compared'
mutate "$REPLAY" 'today: ownerDay,' 'today,' \
                 'the rent roll expectation reads the UTC day as the owner'"'"'s day'
mutate "$REPLAY" 'expected.totals,' '{},' \
                 'the rent roll totals are not compared'
mutate "$REPLAY" 'if (properties.length !== expected.properties.length) {' 'if (false) {' \
                 'an extra rent roll property is not reported'
mutate "$REPLAY" 'if (rows.length !== property.rows.length) {' 'if (false) {' \
                 'an extra rent roll row is not reported'
mutate "$REPLAY" ': daysBetween(lateDate, ownerDay),' ': null,' \
                 'the rent roll expectation drops days late'
mutate "$REPLAY" 'if (rollMismatches.length > 0) {' 'if (false) {' \
                 'a rent roll mismatch passes'

mutate "$REPLAY" 'if (alertsText === "") {' 'if (false) {' \
                 'empty late-rent alerts output is not reported as a broken fixture'
mutate "$REPLAY" 'if (alertsParsed === null) {' 'if (false) {' \
                 'unparseable late-rent alerts output is compared anyway'
mutate "$REPLAY" $'if (typeof today !== "string" || shiftYmd(today, 0) === null) {\n\t\treturn {\n\t\t\tok: false,\n\t\t\tmessage: `the late-rent alerts' \
                 $'if (false) {\n\t\treturn {\n\t\t\tok: false,\n\t\t\tmessage: `the late-rent alerts' \
                 'a late-rent alerts fixture that printed no day is compared anyway'
mutate "$REPLAY" 'if (isPositiveCount(counts?.["count2"])) {' 'if (false) {' \
                 'a second queue run that alerted again is not named (ROLL-02)'
mutate "$REPLAY" 'if (copies > 1) {' 'if (false) {' \
                 'a duplicated in-app alert is not named'
mutate "$REPLAY" 'if (alerts !== null && Object.hasOwn(alerts, ref)) {' 'if (false) {' \
                 'an alerted charge the queue must skip is not named'
mutate "$REPLAY" $'\t\tref: "R3",\n\t\tdefect:' $'\t\tref: "none",\n\t\tdefect:' \
                 'an alerted late fee is not named (D-12)'
mutate "$REPLAY" $'\t\tref: "R4",\n\t\tdefect:' $'\t\tref: "none",\n\t\tdefect:' \
                 'an alerted reversed charge is not named'
mutate "$REPLAY" $'\t\tref: "R5",\n\t\tdefect:' $'\t\tref: "none",\n\t\tdefect:' \
                 'an alerted paid charge is not named'
mutate "$REPLAY" $'\t\tref: "R6",\n\t\tdefect:' $'\t\tref: "none",\n\t\tdefect:' \
                 'an alert before the grace period ended is not named'
mutate "$REPLAY" $'\t\tref: "R2",\n\t\tdefect:' $'\t\tref: "none",\n\t\tdefect:' \
                 'an alert outside the 3-day window is not named'
mutate "$REPLAY" $'\t\tref: "RD",\n\t\tdefect:' $'\t\tref: "none",\n\t\tdefect:' \
                 'an alerted draft lease is not named'
mutate "$REPLAY" '(!Object.hasOwn(alerts, "R8") ||' '(false ||' \
                 'a lapsed owner'"'"'s missing alert row is not named (D-25)'
mutate "$REPLAY" '!notifications.some((actual) => asJsonObject(actual)?.["lease"] === "LB"))' 'false)' \
                 'a lapsed owner'"'"'s missing notification is not named (D-25)'
mutate "$REPLAY" 'claimAll.includes("R7") ||' 'false ||' \
                 'a since-paid alert the claim returned is not named'
mutate "$REPLAY" '(Array.isArray(alertsParsed["expired"]) && !expired.includes("R7"))' 'false' \
                 'a since-paid alert the claim did not expire is not named'
mutate "$REPLAY" 'if (claimAll.includes("R9")) {' 'if (false) {' \
                 'a stale backlog alert the claim returned is not named (Pitfall 8)'
mutate "$REPLAY" 'if (claimAll.includes("R12")) {' 'if (false) {' \
                 'an out-of-window alert the claim returned is not named'
mutate "$REPLAY" 'if (claimScoped.some((ref) => ref !== "R10")) {' 'if (false) {' \
                 'a single-charge claim taking another alert is not named'
mutate "$REPLAY" 'if (notifications.length > 0 && noTab !== undefined) {' 'if (false) {' \
                 'a late-rent action URL without the ledger tab is not named'
mutate "$REPLAY" '.find((url) => typeof url !== "string" || !url.endsWith("?tab=ledger"));' \
                 '.find((url) => typeof url !== "string");' \
                 'the late-rent action URL check reads only its type'
mutate "$REPLAY" 'if (unpaidRent !== undefined) {' 'if (false) {' \
                 'a late-rent notification saying unpaid rent is not named'
mutate "$REPLAY" 'if (calledUnpaid !== undefined) {' 'if (false) {' \
                 'a late-rent notification calling a part-paid charge unpaid is not named'
mutate "$REPLAY" 'message.includes(" is unpaid")' 'message.includes(" is never written")' \
                 'the is-unpaid check reads no notification text'
mutate "$REPLAY" 'if (batch !== null && batch["r13_alerted"] !== true) {' 'if (false) {' \
                 'alerted charges filling the late-rent queue'"'"'s batch are not named'
mutate "$REPLAY" 'if (overflow !== null && overflow["queue_error"] !== "none") {' 'if (false) {' \
                 'an owner'"'"'s row stopping the global late-rent queue is not named'
mutate "$REPLAY" 'if (overflow !== null && overflow["claim_error"] !== "none") {' 'if (false) {' \
                 'an owner'"'"'s row stopping the global late-rent claim is not named'
mutate "$REPLAY" 'if (overflow !== null && overflow["grace_31_error"] !== "23514") {' 'if (false) {' \
                 'a lease grace past 30 days accepted is not named'
mutate "$REPLAY" 'if (overflow !== null && overflow["due_infinite_error"] !== "23514") {' 'if (false) {' \
                 'a rent line due -infinity accepted is not named'
mutate "$REPLAY" 'if (overflow !== null && overflow["ledger_start_294277_error"] !== "23514") {' 'if (false) {' \
                 'a ledger start past a four-digit year accepted is not named'
mutate "$REPLAY" 'if (labels.length > 0 && wrongLabel !== undefined) {' 'if (false) {' \
                 'a unit label differing from formatUnitName is not named'
mutate "$REPLAY" 'if (alertsParsed["owner_a_queue_error"] !== "42501") {' 'if (false) {' \
                 'an owner that can run the late-rent queue is not named'
mutate "$REPLAY" 'if (isPositiveCount(visible?.["foreign"])) {' 'if (false) {' \
                 'an owner reading another owner'"'"'s alert is not named'
mutate "$REPLAY" 'EXPECTED_RENT_LATE_ALERTS.counts,' '{},' \
                 'the late-rent queue counts are not compared'
mutate "$REPLAY" $'Object.entries(\n\t\tEXPECTED_RENT_LATE_ALERTS.alerts,\n\t)' 'Object.entries({})' \
                 'no late-rent alert row is compared'
mutate "$REPLAY" 'if (extraAlerts.length > 0) {' 'if (false) {' \
                 'an unexpected late-rent alert row passes'
mutate "$REPLAY" 'if (!notifications.some((actual) => sameJson(actual, notification))) {' 'if (false) {' \
                 'a missing or misworded late-rent notification passes'
mutate "$REPLAY" 'if (notifications.length !== expectedNotifications.length) {' 'if (false) {' \
                 'an extra late-rent notification passes'
mutate "$REPLAY" 'if (printedClaim.length !== EXPECTED_RENT_LATE_ALERTS.claimAll.length) {' 'if (false) {' \
                 'a late-rent claim of the wrong size passes'
mutate "$REPLAY" 'EXPECTED_RENT_LATE_ALERTS.claimAll.forEach(' '[].forEach(' \
                 'no late-rent claim row is compared'
mutate "$REPLAY" '["claim_scoped", EXPECTED_RENT_LATE_ALERTS.claimScoped],' '' \
                 'the single-charge claim'"'"'s rows are not compared'
mutate "$REPLAY" '["expired", EXPECTED_RENT_LATE_ALERTS.expired],' '' \
                 'the expired late-rent alerts are not compared'
mutate "$REPLAY" '["scoped_alerted", EXPECTED_RENT_LATE_ALERTS.scopedAlerted],' '' \
                 'the single-lease queue'"'"'s alerts are not compared'
mutate "$REPLAY" '["labels", EXPECTED_RENT_LATE_ALERTS.labels],' '' \
                 'the unit labels are not compared'
mutate "$REPLAY" '["overflow", EXPECTED_RENT_LATE_ALERTS.overflow],' '' \
                 'the overflow block'"'"'s queue, claim and grace outcomes are not compared'
mutate "$REPLAY" 'if (!sameJson(alertsParsed[key], expected)) {' 'if (false) {' \
                 'a wrong late-rent claim, expiry, scope or label list passes'
mutate "$REPLAY" 'EXPECTED_RENT_LATE_ALERTS.batch,' '{},' \
                 'the late-rent batch outcome is not compared'
mutate "$REPLAY" 'EXPECTED_RENT_LATE_ALERTS.ownerAVisible,' '{},' \
                 'owner A'"'"'s view of its own alerts is not compared'
mutate "$REPLAY" 'EXPECTED_RENT_LATE_ALERTS.errors,' '{},' \
                 'an owner'"'"'s insert and claim refusals are not compared'
mutate "$REPLAY" 'if (alertMismatches.length > 0) {' 'if (false) {' \
                 'a late-rent alerts mismatch passes'
mutate "$REPLAY" 'counts: { count1: 3, count2: 0, scoped: 1, global_after: 1 },' \
                 'counts: { count1: 2, count2: 0, scoped: 1, global_after: 1 },' \
                 'the late-rent expectation accepts a first run that missed an alert'
mutate "$REPLAY" $'Object.keys(object)\n\t\t\t\t.sort()\n' $'Object.keys(object)\n' \
                 'the late-rent comparison depends on key order'
mutate "$REPLAY" '${String(day)}, ${String(year)}' '${String(day).padStart(2, "0")}, ${String(year)}' \
                 'the late-rent expectation prints a due day with a leading zero'
mutate "$REPLAY" 'minimumFractionDigits: 2,' 'minimumFractionDigits: 0,' \
                 'the late-rent expectation prints whole dollars without cents'
mutate "$REPLAY" '${lease.unitLabel} has not been paid in full.`,' '${lease.unitLabel} is unpaid.`,' \
                 'the late-rent expectation accepts a text that calls the charge unpaid'
mutate "$REPLAY" 'action_url: `/leases/${lease.id}?tab=ledger`,' 'action_url: `/leases/${lease.id}`,' \
                 'the late-rent expectation drops the ledger tab'
mutate "$REPLAY" 'return Array.isArray(value) ? value : [];' 'return [];' \
                 'the late-rent verdict reads every printed list as empty'
mutate "$REPLAY" 'return String(object === null ? entry : object["ref"]);' 'return String(entry);' \
                 'the late-rent verdict reads no ref from a claimed row'

mutate "$REPLAY" $'if (rateText === "") {' $'if (false) {' \
                 $'empty collection-rate output is not reported as a broken fixture'
mutate "$REPLAY" $'if (rateParsed === null) {' $'if (false) {' \
                 $'unparseable collection-rate output is compared anyway'
mutate "$REPLAY" $'if (typeof rate === "number" && (rate > 100 || rate < 0)) {' $'if (false) {' \
                 $'a collection rate outside 0 to 100 is not named'
mutate "$REPLAY" $'\t\t\tcollected > scheduled\n\t\t) {' $'\t\t\tfalse\n\t\t) {' \
                 $'a collection rate collecting more than was due is not named'
mutate "$REPLAY" $'if (asJsonObject(rateParsed[call])?.["collected"] === received) {' $'if (false) {' \
                 $'the collection rate\'s received-date numerator is not named'
mutate "$REPLAY" $'row?.["collected"] === Math.max(totals.received, 0)' $'false' \
                 $'a collection rate counting an overpaid line in full is not named'
mutate "$REPLAY" $'if (row !== null && totals !== null && row[key] !== totals[key]) {' $'if (false) {' \
                 $'collection-rate lease counts that are not the roll\'s are not named'
mutate "$REPLAY" $'if (rateParsed[key] !== "42501") {' $'if (false) {' \
                 $'a collection rate answered to another owner or no user is not named'
mutate "$REPLAY" $'if (defects.length > 0) {' $'if (false) {' \
                 $'the collection rate\'s named defects pass'
mutate "$REPLAY" $'\t\t\trateOfRoll(totals),\n' $'\t\t\t{},\n' \
                 $'a collection rate is not compared with the roll it reads'
mutate "$REPLAY" $'Object.entries(EXPECTED_COLLECTION_ROLLS)' $'Object.entries({})' \
                 $'no roll total of the collection-rate fixture is compared'
mutate "$REPLAY" $'Object.entries(EXPECTED_COLLECTION_RATE)' $'Object.entries({})' \
                 $'no collection-rate call is compared'
mutate "$REPLAY" $'if (rateMismatches.length > 0) {' $'if (false) {' \
                 $'a collection-rate mismatch passes'
mutate "$REPLAY" $'return Math.max(0, Math.min(paid, amount));' $'return paid;' \
                 $'the expected roll counts an overpaid line in full'
mutate "$REPLAY" $'const collected = Math.min(totals.collected ?? 0, scheduled);' $'const collected = totals.collected ?? 0;' \
                 $'the expected collection rate leaves collected uncapped by what was due'
mutate "$REPLAY" $'const scheduled = Math.max(totals.charged ?? 0, 0);' $'const scheduled = totals.charged ?? 0;' \
                 $'the expected collection rate keeps a negative due'
mutate "$REPLAY" $'rate: scheduled > 0 ? Math.round((collected * 1000) / scheduled) / 10 : 0,' $'rate: scheduled > 0 ? Math.round((collected * 100) / scheduled) : 0,' \
                 $'the expected collection rate rounds to a whole percent'
mutate "$REPLAY" $'if (trendsText === "") {' $'if (false) {' \
                 $'empty revenue-trends output is not reported as a broken fixture'
mutate "$REPLAY" $'if (trendsParsed === null) {' $'if (false) {' \
                 $'unparseable revenue-trends output is compared anyway'
mutate "$REPLAY" $'if (typeof today !== "string" || shiftYmd(today, 0) === null) {\n\t\treturn {\n\t\t\tok: false,\n\t\t\tmessage: `the revenue-trends' $'if (false) {\n\t\treturn {\n\t\t\tok: false,\n\t\t\tmessage: `the revenue-trends' \
                 $'a revenue-trends fixture that printed no day is compared anyway'
mutate "$REPLAY" $'if (!Array.isArray(trendRows) || trendRows.length !== 12) {' $'if (!Array.isArray(trendRows)) {' \
                 $'a revenue-trends series of the wrong length is not reported'
mutate "$REPLAY" $'monthBefore - (expected[1]?.revenue ?? 0) >= earlyLease.rent' $'false' \
                 $'a lease counted in the month before it starts is not named'
mutate "$REPLAY" $'if (trendsParsed["guard_refuses_another_owner"] !== true) {' $'if (false) {' \
                 $'the revenue-trends guard result is ignored'
mutate "$REPLAY" $'{ ...row },\n\t\t\ttrendMismatches,' $'{},\n\t\t\ttrendMismatches,' \
                 $'no revenue-trends row is compared'
mutate "$REPLAY" $'if (JSON.stringify(printedMonths) !== JSON.stringify(sixMonths)) {' $'if (false) {' \
                 $'the Dashboard\'s months are not checked against the trends\' newest six'
mutate "$REPLAY" $'if (trend?.["revenue"] !== object?.["value"]) {' $'if (false) {' \
                 $'the trends are not compared with the Dashboard\'s 6-month series'
mutate "$REPLAY" $'if (trendMismatches.length > 0) {' $'if (false) {' \
                 $'a revenue-trends mismatch passes'
mutate "$REPLAY" $'const asOf = lastDay < today ? lastDay : today;' $'const asOf = lastDay;' \
                 $'the revenue model counts this month on its last day, not today'
mutate "$REPLAY" $'REVENUE_TRENDS_SEED.countedUnits.has(lease.unit) &&' $'' \
                 $'the revenue model counts a soft-deleted unit\'s lease'
mutate "$REPLAY" $'RUNNING_STATUSES.has(lease.status) &&\n\t\t\t\t\trevenueTrendsDay(today, lease.start) <= asOf &&' $'revenueTrendsDay(today, lease.start) <= asOf &&' \
                 $'the revenue model counts a draft lease'
mutate "$REPLAY" $'revenueTrendsDay(today, lease.start) <= asOf &&' $'' \
                 $'the revenue model counts a lease before it starts'
mutate "$REPLAY" $'(lease.end === null || revenueTrendsDay(today, lease.end) >= asOf),' $'true,' \
                 $'the revenue model counts a lease after it ends'
mutate "$REPLAY" $'(receipt) => revenueTrendsDay(today, receipt.on).slice(0, 7) === month,' $'() => true,' \
                 $'the revenue model lands every receipt on every month'
mutate "$REPLAY" $'? utcYmd(year, month + months, 0)' $'? utcYmd(year, month - 1 + months, 28)' \
                 $'the revenue model reads a seed\'s last day as the 28th'
mutate "$REPLAY" $'const month = monthStartYmd(today, -monthsAgo).slice(0, 7);' $'const month = monthStartYmd(today, 1 - monthsAgo).slice(0, 7);' \
                 $'the revenue model labels each month a month late'
mutate "$REPLAY" $'const lastDay = shiftYmd(monthStartYmd(today, 1 - monthsAgo), -1) ?? "";' $'const lastDay = monthStartYmd(today, -monthsAgo);' \
                 $'the revenue model measures each month on its first day'
mutate "$REPLAY" $'if (occupancyText === "") {' $'if (false) {' \
                 $'empty occupancy-trends output is not reported as a broken fixture'
mutate "$REPLAY" $'if (occupancyParsed === null) {' $'if (false) {' \
                 $'unparseable occupancy-trends output is compared anyway'
mutate "$REPLAY" $'\t\ttypeof occupancyToday !== "string" ||\n\t\tshiftYmd(occupancyToday, 0) === null\n' $'\t\ttypeof occupancyToday !== "string"\n' \
                 $'an occupancy-trends fixture that printed no calendar day is compared anyway'
mutate "$REPLAY" $'if (!Array.isArray(occupancyRows) || occupancyRows.length !== 12) {' $'if (!Array.isArray(occupancyRows)) {' \
                 $'an occupancy-trends series of the wrong length is not reported'
mutate "$REPLAY" $'\t\tunitsMonthBefore > (expected[1]?.occupied_units ?? 0) &&\n' $'\t\tfalse &&\n' \
                 $'a unit counted in the month before its lease starts is not named'
mutate "$REPLAY" $'\t\tunitsOldest === expected[11]?.occupied_units\n' $'\t\ttrue\n' \
                 $'a soft-deleted unit\'s lease in every month is named the month before'
mutate "$REPLAY" $'if (occupancyParsed["guard_refuses_another_owner"] !== true) {' $'if (false) {' \
                 $'the occupancy-trends guard result is ignored'
mutate "$REPLAY" $'{ ...row },\n\t\t\toccupancyMismatches,' $'{},\n\t\t\toccupancyMismatches,' \
                 $'no occupancy-trends row is compared'
mutate "$REPLAY" $'if (!Array.isArray(positions) || positions.length !== 11) {' $'if (!Array.isArray(positions)) {' \
                 $'a helper series of the wrong length is not reported'
mutate "$REPLAY" $'\t\t\t\tposition?.["months_ago"] !== monthsAgo ||\n' $'' \
                 $'a helper month is compared under another month\'s label'
mutate "$REPLAY" $'\t\t\t\thelperRate === undefined ||\n\t\t\t\thelperRate !== trendRate\n' $'\t\t\t\thelperRate !== trendRate\n' \
                 $'a helper month and a trends month that both lack a rate pass as equal'
mutate "$REPLAY" $'\t\t\t\thelperRate !== trendRate\n' $'\t\t\t\tfalse\n' \
                 $'a helper month that disagrees with the trends passes'
mutate "$REPLAY" $'if (tile !== thisMonth) {' $'if (false) {' \
                 $'the Dashboard tile is not compared with this month'
mutate "$REPLAY" $'if (!Array.isArray(days) || days.length !== 30) {' $'if (!Array.isArray(days)) {' \
                 $'a Dashboard daily series of the wrong length is not reported'
mutate "$REPLAY" $'if (typeof date !== "string" || shiftYmd(date, 0) === null) {' $'if (typeof date !== "string") {' \
                 $'a Dashboard day that is no calendar day is compared anyway'
mutate "$REPLAY" $'if (!isMonthEnd || date >= monthStartYmd(today, 0)) continue;' $'if (!isMonthEnd) continue;' \
                 $'this month\'s last day is compared with the stored occupancy'
mutate "$REPLAY" $'if (!isMonthEnd || date >= monthStartYmd(today, 0)) continue;' $'if (date >= monthStartYmd(today, 0)) continue;' \
                 $'every Dashboard day is compared, not only a month\'s last day'
mutate "$REPLAY" $'if (trend?.["occupancy_rate"] !== object?.["value"]) {' $'if (false) {' \
                 $'the trends are not compared with the Dashboard\'s daily occupancy'
mutate "$REPLAY" $'\t\t\tmonthEndsShown += 1;\n' $'' \
                 $'the month-end days compared are not counted'
mutate "$REPLAY" $'if (occupancyMismatches.length > 0) {' $'if (false) {' \
                 $'an occupancy-trends mismatch passes'
mutate "$REPLAY" $'\t\t\t\t\tOCCUPANCY_TRENDS_SEED.countedUnits.has(lease.unit) &&\n' $'' \
                 $'the occupancy-trends model counts a soft-deleted unit\'s lease'
mutate "$REPLAY" $'RUNNING_STATUSES.has(lease.status) &&\n\t\t\t\t\trevenueTrendsDay(today, lease.start) <= day &&' $'revenueTrendsDay(today, lease.start) <= day &&' \
                 $'the occupancy-trends model counts a draft lease'
mutate "$REPLAY" $'\t\t\t\t\trevenueTrendsDay(today, lease.start) <= day &&\n' $'' \
                 $'the occupancy-trends model counts a lease before it starts'
mutate "$REPLAY" $'(lease.end === null || revenueTrendsDay(today, lease.end) >= day),' $'true,' \
                 $'the occupancy-trends model counts a lease after it ends'
mutate "$REPLAY" $'? OCCUPANCY_TRENDS_SEED.storedOccupied.size' $'? occupancyTrendsOccupied(today, today)' \
                 $'the occupancy-trends model reads this month from the leases, not the stored occupancy'
mutate "$REPLAY" $'month: monthStartYmd(today, -monthsAgo).slice(0, 7),\n\t\t\toccupancy_rate: occupancyTrendsRate(occupied),' $'month: monthStartYmd(today, 1 - monthsAgo).slice(0, 7),\n\t\t\toccupancy_rate: occupancyTrendsRate(occupied),' \
                 $'the occupancy-trends model labels each month a month late'
mutate "$REPLAY" $'\treturn shiftYmd(monthStartYmd(today, 1 - monthsAgo), -1) ?? "";\n}' $'\treturn monthStartYmd(today, -monthsAgo);\n}' \
                 $'the occupancy-trends model counts each month on its first day'
mutate "$REPLAY" $'collected: rentRollTrackedCollected(rows),' $'' \
                 $'the rent roll expectation drops the totals\' Collected'
mutate "$REPLAY" $': tracked.reduce((sum, row) => sum + Number(row.collected), 0);' $': 0;' \
                 $'the rent roll expectation sums no row\'s Collected'
mutate "$REPLAY" $'\t\t...localDayExecute(true),\n\t\tservice_role: false,\n' $'\t\t...localDayExecute(true),\n' \
                 $'the local-day expectation lets service_role execute get_collection_rate'

section "platform-config assertions"
mutate "$PLATFORM" 'if (missing.length === 0 && unexpected.length === 0) {' 'if (true) {' \
                   'required-check drift always passes'
mutate "$PLATFORM" 'const unexpected = contexts.filter((name) => !expected.includes(name));' \
                   'const unexpected: string[] = [];' \
                   'an undocumented required check is ignored'
mutate "$PLATFORM" 'if (level !== documentedEnforcement) {' 'if (false) {' \
                   'enforcement-level drift is ignored'
mutate "$PLATFORM" 'if (force || deletion) {' 'if (false) {' \
                   'force-push and deletion being allowed is ignored'
mutate "$PLATFORM" 'if (typeof force !== "boolean" || typeof deletion !== "boolean") {' \
                   'if (false) {' \
                   'an unreadable protection response is treated as readable'
mutate "$PLATFORM" 'if (linked.length === 0) {' 'if (true) {' \
                   'a Supabase branch bound to a git branch is ignored'
mutate "$PLATFORM" 'if (branches.length === 0) {' 'if (false) {' \
                   'an empty Supabase branch list passes'
mutate "$PLATFORM" 'if (commitsExamined === 0) {' 'if (false) {' \
                   'examining zero commits passes'
mutate "$PLATFORM" 'if (options.truncated === true) {' 'if (false) {' \
                   'a truncated page is treated as complete'
mutate "$PLATFORM" 'if (Number.isNaN(floor)) {' 'if (false) {' \
                   'an unparseable window bound is not reported'
mutate "$PLATFORM" '(run) => run.conclusion !== null && run.conclusion !== "skipped",' \
                   '(run) => run.conclusion !== "skipped",' \
                   'an in-progress Supabase run counts as having acted'
mutate "$PLATFORM" 'return Number.isNaN(completed) ? true : completed >= floor;' \
                   'return true;' \
                   'the pre-fix era is no longer excluded'
mutate "$PLATFORM" 'if (fromSupabase.length === 0) {' 'if (false) {' \
                   'no Supabase run at all is reported as a pass'
mutate "$PLATFORM" '(pattern) => !Object.hasOwn(documented, pattern),' \
                   '(pattern) => !(pattern in documented),' \
                   'a prototype-keyed deploy rule is treated as documented'
mutate "$PLATFORM" 'if (enabled[pattern] !== value) {' 'if (false) {' \
                   'a wrong deploymentEnabled value is ignored'
mutate "$PLATFORM" 'if (extra.length > 0) {' 'if (false) {' \
                   'an extra deploymentEnabled pattern is ignored'
mutate "$PLATFORM" 'VERCEL_CONTEXT.test(status.context) && status.state === "success",' \
                   'VERCEL_CONTEXT.test(status.context),' \
                   'a failed production build counts as main deploying'
mutate "$PLATFORM" 'const previews = state.pullRequestHeads.filter(built);' \
                   'const previews = state.pullRequestHeads.filter(deployed).filter(() => false);' \
                   'preview deployments on PR heads are ignored'
mutate "$PLATFORM" 'if (newest === undefined) {' 'if (false) {' \
                   'examining zero main commits passes'
mutate "$PLATFORM" 'const newest = state.mainCommits[0];' \
                   'const newest = state.mainCommits[state.mainCommits.length - 1];' \
                   'the liveness half reads the LAST element, i.e. the oldest commit'
mutate "$PLATFORM" 'const newest = state.mainCommits[0];' \
                   'const newest = state.mainCommits[1] ?? state.mainCommits[0];' \
                   'the liveness half reads one commit past the tip'
mutate "$PLATFORM" 'if (!deployed(newest)) {' 'if (false) {' \
                   'a tip that never deployed is reported as deploying'
mutate "$PLATFORM" 'const settled = state.now.getTime() - landed > graceMs;' \
                   'const settled = false;' \
                   'the reporting grace never expires, so a stopped deploy only warns'
mutate "$PLATFORM" 'if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test(revokedAtRaw.trim())) {' 'if (false) {' \
                   'a zoneless window bound is accepted'
mutate "$PLATFORM" 'if (branch.protected !== true || branch.protection?.enabled !== true) {' \
                   'if (false) {' \
                   'an unprotected main passes'
mutate "$PLATFORM" 'if (!contexts) {' 'if (false) {' \
                   'protection requiring no checks at all passes'
mutate "$PLATFORM" 'if (inWindow.length === 0) {' 'if (false) {' \
                   'an all-stale Supabase window is reported as a pass'
mutate "$PLATFORM" 'if (pending.length === inWindow.length) {' 'if (false) {' \
                   'an all-pending Supabase window is reported as a pass'
mutate "$PLATFORM" 'if (typeof enabled === "boolean") {' 'if (false) {' \
                   'the blanket boolean deploymentEnabled form is accepted'

section "workflow contract"
mutate "$CONTRACT" 'if (left === null || right === null) return false;' \
                   'if (left === null || right === null) return true;' \
                   'two absent path lists compare equal'
mutate "$CONTRACT" 'if (trigger === null) problems.push(`${label} trigger is absent entirely`);' \
                   'if (false) problems.push(`${label} trigger is absent entirely`);' \
                   'an absent push trigger is not reported'
mutate "$CONTRACT" 'typeof job?.name === "string" ? job.name : key,' 'key,' \
                   'job names are read as keys, which branch protection does not match'
mutate "$CONTRACT" '.filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))' \
                   '.filter((file) => file.endsWith(".yml"))' \
                   '.yaml workflows are invisible'
mutate "$CONTRACT" 'if (Array.isArray(on)) {' 'if (false) {' \
                   'the list form of on: is not understood'
mutate "$CONTRACT" 'if (typeof on === "string") return { [on]: null };' \
                   'if (false) return {};' \
                   'the scalar form of on: is not understood'
mutate "$CONTRACT" 'if (workflows.length === 0) {' 'if (false) {' \
                   'an empty workflow directory passes'
mutate "$CONTRACT" 'if (sortedReal.join("\n") !== sortedCompanion.join("\n")) {' 'if (false) {' \
                   'the companion job-name equality is dropped'

section "the verdict layer: annotations, reporting, tallying, exit codes"
# NOT COVERED BY THE ROWS ABOVE, and review proved what that cost: deleting the
# %0A escaping passed lint, typecheck, the whole suite, a clean sweep and both
# gates, because a GREEN gate never calls an annotation helper. Changing
# `process.exit(1)` to 0 in the replay CLI made the gate report green on a
# 246-of-348 replay with the sweep still clean.
mutate "$RESULT" 'return `::error::${message.replaceAll("\n", "%0A")}`;' \
                 'return `::error::${message}`;' \
                 'the error annotation stops escaping newlines'
mutate "$RESULT" 'return `::warning::${message.replaceAll("\n", "%0A")}`;' \
                 'return `::warning::${message}`;' \
                 'the warning annotation stops escaping newlines'
mutate "$RESULT" 'if (!result.ok) {' 'if (false) {' \
                 'reportResult stops treating a failure as a failure'
mutate "$RESULT" 'if (result.unverified === true) {' 'if (false) {' \
                 'reportResult prints an unverified result as a pass'
mutate "$RESULT" 'checked: results.length - unverified,' 'checked: results.length,' \
                 'the tally counts an unverified result among the checked'
mutate "$RESULT" 'exitCode: failed === 0 ? 0 : 1,' 'exitCode: 0,' \
                 'the tally always implies exit 0'
mutate "$REPLAY_CLI" 'console.log(errorAnnotation(result.message));
		console.log(result.message);
		process.exit(1);' \
                     'console.log(errorAnnotation(result.message));
		console.log(result.message);
		process.exit(0);' \
                     'the replay CLI exits 0 on a failed assertion'
mutate "$REPLAY_CLI" 'process.exit(2);' 'process.exit(0);' \
                     'the replay CLI exits 0 on misuse'
mutate "$REPLAY_CLI" 'finish(assertBillingInsightsFromLedger(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "billing-insights" });' \
                     'the replay CLI ignores the billing-insights input'
mutate "$REPLAY_CLI" 'finish(assertPropertyPerformanceRentReceived(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "property-performance" });' \
                     'the replay CLI ignores the property-performance input'
mutate "$REPLAY_CLI" 'finish(assertOwnerFiguresComputed(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "owner-figures" });' \
                     'the replay CLI ignores the owner-figures input'
mutate "$REPLAY_CLI" 'finish(assertBlogBanlistGate(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "blog-banlist" });' \
                     'the replay CLI ignores the blog-banlist input'
mutate "$REPLAY_CLI" 'finish(assertLocalDayAndTrim(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "local-day-and-trim" });' \
                     'the replay CLI ignores the local-day-and-trim input'
mutate "$REPLAY_CLI" 'finish(assertExpenses(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "expenses" });' \
                     'the replay CLI ignores the expenses input'
mutate "$REPLAY_CLI" 'finish(assertRentRoll(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "rent-roll" });' \
                     'the replay CLI ignores the rent-roll input'
mutate "$REPLAY_CLI" 'finish(assertRentLateAlerts(readFileSync(0, "utf8")));' \
                     'finish({ ok: true, message: "rent-late-alerts" });' \
                     'the replay CLI ignores the rent-late-alerts input'
mutate "$REPLAY_CLI" $'finish(assertCollectionRate(readFileSync(0, "utf8")));' $'finish({ ok: true, message: "collection-rate" });' \
                     $'the replay CLI ignores the collection-rate input'
mutate "$REPLAY_CLI" $'finish(assertRevenueTrends(readFileSync(0, "utf8")));' $'finish({ ok: true, message: "revenue-trends" });' \
                     $'the replay CLI ignores the revenue-trends input'
mutate "$REPLAY_CLI" $'finish(assertOccupancyTrends(readFileSync(0, "utf8")));' $'finish({ ok: true, message: "occupancy-trends" });' \
                     $'the replay CLI ignores the occupancy-trends input'

if [ "$LIST" = 1 ]; then
  if [ "$ran" -eq 0 ]; then echo "shard $SHARD/$SHARDS holds none of the $row rows"; exit 1; fi
  exit 0
fi

section "restore check"
restore
restored=1
if git diff --quiet; then echo "tree restored byte-exact"; else restored=0; echo "TREE NOT RESTORED"; git diff --stat; fi
echo
echo "shard $SHARD/$SHARDS, rows $ran of $row"
echo "caught=$caught vacuous=$vacuous not-applied=$unapplied"
[ "$ran" -gt 0 ] && [ "$vacuous" -eq 0 ] && [ "$unapplied" -eq 0 ] && [ "$restored" -eq 1 ]
