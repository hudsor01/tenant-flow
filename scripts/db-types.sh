#!/usr/bin/env bash
# Regenerate src/types/supabase.ts from the live Supabase project.
#
# Atomic by design: writes to a tempfile, validates non-empty, then mv's.
# A bare `supabase gen types ... > src/types/supabase.ts` redirect (the
# previous form) would clobber the existing file with an empty result on
# any CLI failure (e.g. transient `Unauthorized`, missing `supabase
# login`, or no network).
#
# If the CLI fails: the tempfile is removed, src/types/supabase.ts is
# untouched, and the error message points to the MCP fallback.

set -euo pipefail

readonly PROJECT_ID="bshjmbshupiibfiewpxb"
readonly DEST="src/types/supabase.ts"

# Tempfile lives next to the destination on the same filesystem so the
# final `mv` is atomic. macOS BSD `mktemp -t` has a different prefix
# semantics than GNU `mktemp -t`, and on macOS the system appends a
# random suffix AFTER the template, breaking the `.ts` extension —
# avoid `-t` entirely and pass an explicit template path.
tmp=$(mktemp "$(dirname "$DEST")/.supabase-types.XXXXXX.tmp")
err=$(mktemp "$(dirname "$DEST")/.supabase-types.XXXXXX.err")
trap 'rm -f "$tmp" "$err"' EXIT

# stdout -> types tmpfile, stderr -> its own file. Keeping them separate
# stops a CLI warning (which still exits 0) from contaminating the
# generated types file.
# `--schema public`: the app reads only `public`. Supabase CLI 3.x also emits
# `graphql_public` by default, which the types file has never carried.
if ! supabase gen types typescript --remote="$PROJECT_ID" --schema public >"$tmp" 2>"$err"; then
  echo "db:types: supabase CLI failed. Output:" >&2
  cat "$err" >&2
  echo "" >&2
  echo "If the failure is 'Unauthorized', run \`supabase login\` or" >&2
  echo "regenerate via the Supabase MCP \`generate_typescript_types\`" >&2
  echo "tool. \`$DEST\` was NOT modified." >&2
  exit 1
fi

# Supabase CLI 3.x names its target on stderr ("Target: project tenant-flow
# (<ref>) · production"): information, not a warning, so it is dropped. Any
# other stderr output is still fatal rather than shipping a possibly-
# contaminated types file.
grep -v '^Target: project ' "$err" >"$err.rest" || true
mv "$err.rest" "$err"
if [ -s "$err" ]; then
  echo "db:types: supabase CLI exited 0 but emitted a warning:" >&2
  cat "$err" >&2
  echo "" >&2
  echo "Refusing to ship a possibly-contaminated file. \`$DEST\` was NOT" >&2
  echo "modified." >&2
  exit 1
fi

if [ ! -s "$tmp" ]; then
  echo "db:types: CLI exited 0 but produced an empty file. \`$DEST\`" >&2
  echo "was NOT modified." >&2
  exit 1
fi

mv "$tmp" "$DEST"
# The CLI's output is not the repo's format (tabs, semicolons); format it so a
# regeneration diffs only where the schema changed.
bunx biome format --write "$DEST" >/dev/null
# Leave the EXIT trap armed so it removes "$err" (empty on success, and — unlike
# the ".tmp" sibling — not covered by .gitignore, so it would otherwise surface
# in `git status`). "$tmp" was just mv'd to "$DEST", so the trap's `rm -f "$tmp"`
# is a harmless no-op.
echo "db:types: regenerated $DEST"
