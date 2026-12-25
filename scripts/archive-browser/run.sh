#!/usr/bin/env bash
# One disposable database per run. Execute from a dedicated Pika checkout.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
for file in .env .env.local .env.development .env.development.local; do
  if [[ -L "$file" || -s "$file" ]]; then
    echo "Use a clean worktree without Next.js environment files." >&2
    exit 1
  fi
done

# Avoid inherited credentials, feature gates and Supabase project overrides.
exec env -i HOME="$HOME" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" bash -eu <<'RUN'
set -o pipefail
project="pika-recovery-$(openssl rand -hex 10)"
stack=$(mktemp -d "$TMPDIR/pika-recovery.XXXXXXXX")
mkdir "$stack/supabase"
sed -e "s/^project_id = \"pika\"$/project_id = \"$project\"/" \
  -e 's/5432\([0-9]\)/5834\1/g' supabase/config.toml > "$stack/supabase/config.toml"
grep -Fxq "project_id = \"$project\"" "$stack/supabase/config.toml"
cp -R supabase/migrations "$stack/supabase/"
cleanup() {
  if ! grep -Fxq "project_id = \"$project\"" "$stack/supabase/config.toml" ||
     ! supabase stop --workdir "$stack" --no-backup >/dev/null; then
    echo "Check disposable stack $project at $stack" >&2
    exit 1
  fi
  rm -rf -- "$stack"
}
trap cleanup EXIT
supabase start --workdir "$stack" \
  -x analytics,edge-runtime,functions,imgproxy,inbucket,mailpit,meta,realtime,studio,vector >/dev/null
status=$(supabase status --workdir "$stack" -o json)
read_status() {
  node -e 'const value = JSON.parse(require("fs").readFileSync(0))[process.argv[1]]
    if (!value) process.exit(1)
    process.stdout.write(value)' "$1" <<< "$status"
}
NEXT_PUBLIC_SUPABASE_URL=$(read_status API_URL)
test "$NEXT_PUBLIC_SUPABASE_URL" = http://127.0.0.1:58341
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(read_status ANON_KEY)
SUPABASE_SECRET_KEY=$(read_status SERVICE_ROLE_KEY)
unset status
export NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY SUPABASE_SECRET_KEY
SESSION_SECRET=$(openssl rand -hex 32)
PIKA_APP_COMMIT=$(git rev-parse HEAD)
CLASSROOM_ARCHIVE_EXPORT_TEACHER_IDS=$(node -p 'crypto.randomUUID()')
export SESSION_SECRET PIKA_APP_COMMIT CLASSROOM_ARCHIVE_EXPORT_TEACHER_IDS
export NEXT_TELEMETRY_DISABLED=1
export CLASSROOM_ARCHIVE_RESTORE_TEACHER_IDS="$CLASSROOM_ARCHIVE_EXPORT_TEACHER_IDS"
export CLASSROOM_ARCHIVE_EXPORT_ENABLED=true CLASSROOM_ARCHIVE_RESTORE_ENABLED=true
export CLASSROOM_ARCHIVE_RESTORE_DATABASE_BUDGET_BYTES=2147483648
export CLASSROOM_ARCHIVE_RECOVERY_DRILL_ACK=I_UNDERSTAND_THIS_DELETES_LOCAL_FIXTURE_DATA
pnpm exec playwright test --config scripts/archive-browser/playwright.config.ts \
  --reporter=list --output "$PWD/test-results/$project"
RUN
