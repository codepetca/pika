#!/usr/bin/env bash
set -euo pipefail
umask 077

resolve_repolight_access_meta_image() {
  local registry="${SUPABASE_INTERNAL_IMAGE_REGISTRY:-public.ecr.aws}" image
  case "$registry" in
    public.ecr.aws|ghcr.io) ;;
    *) echo 'Refusing unreviewed metadata image registry.' >&2; return 2 ;;
  esac
  # Supabase CI caches the GHCR alias; local CLI defaults to ECR. Use the same
  # pinned version already present, resolve it once, and never pull a fallback.
  image="$(docker image inspect "$registry/supabase/postgres-meta:v0.96.6" --format '{{.Id}}')" || return $?
  [[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]] || { echo 'Refusing malformed metadata image identity.' >&2; return 2; }
  printf '%s\n' "$image"
}

# The shared stack is a schema-only source. Replay and rollback fixtures run in
# a private, offline, owned clone; no hosted or shared migration application.
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-check}"
[[ "$#" -le 1 && ( "$mode" == check || "$mode" == --write-types ) ]] || exit 2
source_container=supabase_db_pika
[[ "$(docker inspect "$source_container" --format '{{ index .Config.Labels "com.supabase.cli.project" }}')" == pika ]] || exit 1
[[ "$(docker port "$source_container" 5432/tcp)" == *:54322 ]] || exit 1
source_id="$(docker inspect "$source_container" --format '{{.Id}}')"
source_version="$(docker exec "$source_container" psql -U postgres -d postgres -Atqc 'select max(version) from supabase_migrations.schema_migrations')"
[[ "$source_version" =~ ^[0-9]{3}$ ]] || exit 1
# Only reviewed source profiles may supply platform Auth/Storage definitions.
# Source extensions 296–368 are sealed below; 340 adds scan-specific Storage guards.
# No application ACLs or singleton data survive the full application replay.
((10#$source_version >= 234 && 10#$source_version <= 368)) || exit 1
pnpm --dir "$root" exec tsx -e "import assert from 'node:assert/strict'; import { loadAssignmentListReviewedMigrations } from './scripts/contextual-assignment-list-proof-platform'; import { validateDisposableBillingReplayMigrations } from './scripts/lifecycle-services-reviewed-migrations'; const migrations=loadAssignmentListReviewedMigrations(process.cwd()); assert([301,303,304,307,310,311,312,313,314,315,316,317,318,319,320,321,322,323,324,325,326,327,328,329,330,331,332,333,334,335,336,337,338,339,340,341,342,343,344,345,346,347,348,349,350,351,352,353,354,355,356,357,358,359,360,361,362,363,364,365,366,367,368].includes(migrations.length),'RepoLight access proof target must end at 301, 303, 304, 307, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367 or 368'); validateDisposableBillingReplayMigrations(migrations);"
meta_image="$(resolve_repolight_access_meta_image)"

scratch="$(mktemp -d /tmp/pika-repolight-analysis-access.XXXXXX)"
token="${scratch##*.}"
name="pika-repolight-analysis-access-$$-$token"
meta_name="$name-meta"
image="$(docker inspect "$source_container" --format '{{.Image}}')"
clone_id=''
meta_id=''
source_preserved=false
normalize_schema() { sed '/^\\restrict /d; /^\\unrestrict /d' "$1"; }
source_schema() { docker exec "$source_id" pg_dump -U postgres -d postgres --schema-only --no-owner --no-privileges --schema=public --schema=private --schema=auth --schema=storage; }
verify_source() {
  [[ "$(docker inspect "$source_container" --format '{{.Id}}')" == "$source_id" ]] || return 1
  [[ "$(docker inspect "$source_id" --format '{{.Image}}')" == "$image" ]] || return 1
  [[ "$(docker exec "$source_id" psql -U postgres -d postgres -Atqc 'select max(version) from supabase_migrations.schema_migrations')" == "$source_version" ]] || return 1
  source_schema > "$scratch/schema-after.sql" || return 1
  normalize_schema "$scratch/schema-after.sql" > "$scratch/schema-after-normalized.sql"
  cmp -s "$scratch/schema-normalized.sql" "$scratch/schema-after-normalized.sql" || return 1
  source_preserved=true
}
cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if ! docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    echo "Docker unavailable; RepoLight access clone cleanup unresolved: $name" >&2
    exit 1
  fi
  if [[ -f "$scratch/schema-normalized.sql" && "$source_preserved" != true ]]; then
    verify_source || { echo 'Canonical source preservation unresolved; inspect private evidence.' >&2; status=1; }
  fi
  for resource in "$meta_name" "$name"; do
    local expected="$clone_id" target
    [[ "$resource" != "$meta_name" ]] || expected="$meta_id"
    target="${expected:-$resource}"
    if docker inspect "$target" >/dev/null 2>&1; then
      [[ "$(docker inspect "$target" --format '{{ index .Config.Labels "pika.repolight-analysis-access.owner" }}')" == "$$:$token" ]] || { status=1; continue; }
      [[ -n "$expected" && "$(docker inspect "$target" --format '{{.Id}}')" == "$expected" ]] || { status=1; continue; }
      docker rm -fv "$expected" >/dev/null || status=1
      if docker inspect "$expected" >/dev/null 2>&1; then status=1; fi
    fi
  done
  docker info --format '{{.ServerVersion}}' >/dev/null 2>&1 || status=1
  # Keep schema/replay/behavior evidence on success and failure, never secrets.
  echo "Private RepoLight access proof evidence: $scratch"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
echo "Private RepoLight access proof evidence: $scratch"
source_schema > "$scratch/schema.sql"
normalize_schema "$scratch/schema.sql" > "$scratch/schema-normalized.sql"
clone_id="$(docker create --pull=never --name "$name" --label "pika.repolight-analysis-access.owner=$$:$token" --label "pika.home-visibility.owner=$$:$token" --network none --memory=2g --cpus=2 --pids-limit=256 -e POSTGRES_PASSWORD=disposable-material-check --entrypoint docker-entrypoint.sh "$image" postgres -c listen_addresses='*' -c shared_preload_libraries=pg_cron,pg_net -c cron.launch_active_jobs=off -c statement_timeout=120000 -c lock_timeout=10000)"
docker start "$clone_id" >/dev/null
ready=false
for i in {1..60}; do
  if docker exec "$clone_id" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then ready=true; break; fi
  sleep 1
done
[[ "$ready" == true ]] || exit 1
docker exec "$clone_id" psql -U supabase_admin -d postgres -Xq -v ON_ERROR_STOP=1 -c 'alter role postgres superuser' > "$scratch/bootstrap.log" 2>&1
sql() { docker exec -i "$clone_id" psql -U postgres -d postgres -Xq -v ON_ERROR_STOP=1; }
printf 'drop schema if exists public cascade; drop schema if exists private cascade; drop schema if exists auth cascade; drop schema if exists storage cascade;' | sql > "$scratch/reset.log" 2>&1
sql < "$scratch/schema.sql" > "$scratch/restore.log" 2>&1
# Match the existing Data API replay harness: retain only platform Auth/Storage
# schema, then replay ALL application migrations. A schema-only application
# snapshot omits historical singleton seeds and cannot be a runtime fixture.
printf 'drop schema public cascade; drop schema private cascade; create schema public; grant usage on schema public to anon, authenticated, service_role; alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role; alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role; alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;' | sql > "$scratch/application-reset.log" 2>&1
# One owned psql session avoids hundreds of Docker daemon round trips. Exact
# source seals were checked above; per-file markers retain failure attribution.
cat > "$scratch/replay.sql" <<'SQL'
create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key);
SQL
for path in "$root"/supabase/migrations/*.sql; do
  file="${path##*/}"; number="${file%%_*}"
  [[ "$number" =~ ^[0-9]{3}$ ]] || exit 1
  printf '\\echo Replay %s\n' "$file" >> "$scratch/replay.sql"
  cat "$path" >> "$scratch/replay.sql"
  printf '\n' >> "$scratch/replay.sql"
  printf "insert into supabase_migrations.schema_migrations(version) values ('%s');\n" "$number" >> "$scratch/replay.sql"
done
if ! sql < "$scratch/replay.sql" > "$scratch/replay.log" 2>&1; then
  tail -25 "$scratch/replay.log" >&2
  exit 1
fi
replay_version="$number"
echo "PASS sealed replay through migration $replay_version."
for proof in check-repolight-database.sql check-repolight-analysis-access-database.sql check-subscription-prorated-upgrades-database.sql check-repolight-provision-combined.sql; do
  if ! sql < "$root/scripts/$proof" > "$scratch/$proof.log" 2>&1; then
    tail -25 "$scratch/$proof.log" >&2
    exit 1
  fi
done
echo 'PASS rollback-only RepoLight compatibility and access contracts.'
if ((10#$replay_version >= 303)); then
  if ! sql < "$root/scripts/check-billing-renewal-pending-database.sql" > "$scratch/billing-renewal-pending.log" 2>&1; then
    tail -25 "$scratch/billing-renewal-pending.log" >&2
    exit 1
  fi
  echo 'PASS rollback-only billing renewal contracts.'
fi
if ((10#$replay_version >= 304)); then
  if ! sql < "$root/scripts/check-billing-expiry-conflicts-database.sql" > "$scratch/billing-expiry-conflicts.log" 2>&1; then
    tail -25 "$scratch/billing-expiry-conflicts.log" >&2
    exit 1
  fi
  echo 'PASS rollback-only billing expiry conflict contracts.'
fi
if ((10#$replay_version >= 307)); then
  if ! sql < "$root/scripts/check-billing-scheduled-plan-change-admission-database.sql" > "$scratch/billing-scheduled-plan-change-admission.log" 2>&1; then
    tail -25 "$scratch/billing-scheduled-plan-change-admission.log" >&2
    exit 1
  fi
  echo 'PASS rollback-only scheduled plan change admission contracts.'
fi
if ((10#$replay_version >= 310)); then
  for proof in check-billing-classroom-test-start-cutoff.sql check-billing-classroom-capacity-restrictions.sql check-billing-assignment-publication-cutoff.sql; do
    if ! sql < "$root/scripts/$proof" > "$scratch/$proof.log" 2>&1; then
      tail -25 "$scratch/$proof.log" >&2
      exit 1
    fi
  done
fi
if ((10#$replay_version >= 311)); then
  sql < "$root/scripts/check-billing-live-target.sql" > "$scratch/billing-live-target.log" 2>&1 || { tail -25 "$scratch/billing-live-target.log" >&2; exit 1; }
fi
if ((10#$replay_version >= 312)); then
  sql < "$root/scripts/check-billing-assignment-release-intents.sql" > "$scratch/billing-assignment-release-intents.log" 2>&1 || { tail -25 "$scratch/billing-assignment-release-intents.log" >&2; exit 1; }
fi
if ((10#$replay_version >= 313)); then
  sql < "$root/scripts/check-billing-live-trial-lifecycle.sql" > "$scratch/billing-live-trial-lifecycle.log" 2>&1 || { tail -25 "$scratch/billing-live-trial-lifecycle.log" >&2; exit 1; }
fi
if ((10#$replay_version >= 314)); then
  sql < "$root/scripts/check-billing-live-payment-scope.sql" > "$scratch/billing-live-payment-scope.log" 2>&1 || { tail -25 "$scratch/billing-live-payment-scope.log" >&2; exit 1; }
  echo 'PASS live payment scope and receipt persistence.'
fi
if ((10#$replay_version >= 315)); then
  sql < "$root/scripts/check-billing-live-checkout-catalog.sql" > "$scratch/billing-live-checkout-catalog.log" 2>&1 || { tail -25 "$scratch/billing-live-checkout-catalog.log" >&2; exit 1; }
  echo 'PASS live Pro and Max catalog.'
fi
if ((10#$replay_version >= 316)); then
  sql < "$root/scripts/check-billing-live-checkout.sql" > "$scratch/billing-live-checkout.log" 2>&1 || { tail -25 "$scratch/billing-live-checkout.log" >&2; exit 1; }
  echo 'PASS scoped live checkout persistence.'
fi
if ((10#$replay_version >= 317)); then
  sql < "$root/scripts/check-billing-live-reconciliation-claims.sql" > "$scratch/billing-live-reconciliation-claims.log" 2>&1 || { tail -25 "$scratch/billing-live-reconciliation-claims.log" >&2; exit 1; }
  echo 'PASS scoped live reconciliation claims.'
fi
if ((10#$replay_version >= 318)); then
  sql < "$root/scripts/check-billing-live-paid-lifecycle.sql" > "$scratch/billing-live-paid-lifecycle.log" 2>&1 || { tail -25 "$scratch/billing-live-paid-lifecycle.log" >&2; exit 1; }
  echo 'PASS scoped live paid lifecycle and available paid access proofs.'
fi
if ((10#$replay_version >= 320)); then
  sql < "$root/scripts/check-billing-live-renewal-closeout.sql" > "$scratch/billing-live-renewal-closeout.log" 2>&1 || { tail -25 "$scratch/billing-live-renewal-closeout.log" >&2; exit 1; }
  echo 'PASS live unpaid renewal closeout.'
fi
if ((10#$replay_version >= 321)); then
  sql < "$root/scripts/check-billing-live-checkout-admission.sql" > "$scratch/billing-live-checkout-admission.log" 2>&1 || { tail -25 "$scratch/billing-live-checkout-admission.log" >&2; exit 1; }
  echo 'PASS live checkout admission and legacy assignment fences.'
fi
if ((10#$replay_version >= 322)); then
  sql < "$root/scripts/check-billing-live-scheduled-installation.sql" > "$scratch/billing-live-scheduled-installation.log" 2>&1 || { tail -25 "$scratch/billing-live-scheduled-installation.log" >&2; exit 1; }
  echo 'PASS scoped live scheduled installation and write gates.'
fi
if ((10#$replay_version >= 323)); then
  sql < "$root/scripts/check-billing-live-scheduled-settlement.sql" > "$scratch/billing-live-scheduled-settlement.log" 2>&1 || { tail -25 "$scratch/billing-live-scheduled-settlement.log" >&2; exit 1; }
  echo 'PASS scheduled Max grace, Pro settlement and Checkout provenance.'
fi
if ((10#$replay_version >= 324)); then
  sql < "$root/scripts/check-billing-live-scheduled-renewal-closeout.sql" > "$scratch/billing-live-scheduled-renewal-closeout.log" 2>&1 || { tail -25 "$scratch/billing-live-scheduled-renewal-closeout.log" >&2; exit 1; }
  echo 'PASS live scheduled unpaid closeout and payment-won arbitration.'
fi
if ((10#$replay_version >= 325)); then
  sql < "$root/scripts/check-billing-live-scheduled-cancellation.sql" > "$scratch/billing-live-scheduled-cancellation.log" 2>&1 || { tail -25 "$scratch/billing-live-scheduled-cancellation.log" >&2; exit 1; }
  echo 'PASS live scheduled cancellation, undo and exact paid cutoff.'
fi
if ((10#$replay_version >= 326)); then
  sql < "$root/scripts/check-billing-live-stripe-exclusive-tax.sql" > "$scratch/billing-live-stripe-exclusive-tax.log" 2>&1 || { tail -25 "$scratch/billing-live-stripe-exclusive-tax.log" >&2; exit 1; }
  echo 'PASS immutable live Stripe exclusive-tax custody.'
fi
if ((10#$replay_version >= 327)); then
  sql < "$root/scripts/check-billing-live-email-notices.sql" > "$scratch/billing-live-email-notices.log" 2>&1 || { tail -25 "$scratch/billing-live-email-notices.log" >&2; exit 1; }
  echo 'PASS scoped live email notice queue and send fences.'
fi
if ((10#$replay_version >= 328)); then
  sql < "$root/scripts/check-billing-live-full-refund.sql" > "$scratch/billing-live-full-refund.log" 2>&1 || { tail -25 "$scratch/billing-live-full-refund.log" >&2; exit 1; }
  echo 'PASS full refund cutoff, replay and retained-work contracts.'
fi
if ((10#$replay_version >= 356)); then
  if ! sql < "$root/scripts/check-classwork-authoring-drafts-database.sql" > "$scratch/classwork-authoring-drafts.log" 2>&1; then
    tail -25 "$scratch/classwork-authoring-drafts.log" >&2
    exit 1
  fi
  echo 'PASS rollback-only Classwork authoring draft contracts.'
fi
# The multi-session fixture commits in the owned clone, so run it after
# rollback proofs that verify the default-off state.
if ((10#$replay_version >= 310)); then
  node "$root/scripts/check-billing-classroom-cutoff-contention.mjs" "$clone_id" "$$:$token" > "$scratch/classroom-cutoff-contention.log" 2>&1 || { tail -30 "$scratch/classroom-cutoff-contention.log" >&2; exit 1; }
  echo 'PASS classroom cutoff rollback and contention contracts.'
fi
node "$root/scripts/check-repolight-analysis-access-contention.mjs" "$clone_id" "$$:$token" > "$scratch/contention.log" 2>&1 || { tail -30 "$scratch/contention.log" >&2; exit 1; }
echo 'PASS two-session plan and exact-expiry contention.'
node "$root/scripts/check-repolight-provision-contention.mjs" "$clone_id" "$$:$token" > "$scratch/provision-contention.log" 2>&1 || { tail -30 "$scratch/provision-contention.log" >&2; exit 1; }
echo 'PASS provisioning epoch and cutoff contention.'
meta_id="$(docker create --pull=never --name "$meta_name" --label "pika.repolight-analysis-access.owner=$$:$token" --network "container:$clone_id" --memory=512m --cpus=1 --pids-limit=128 -e PG_META_DB_HOST=127.0.0.1 -e PG_META_DB_PASSWORD=disposable-material-check -e PG_META_GENERATE_TYPES=typescript -e PG_META_GENERATE_TYPES_INCLUDED_SCHEMAS=public -e PG_META_GENERATE_TYPES_DETECT_ONE_TO_ONE_RELATIONSHIPS=true "$meta_image")"
docker start -a "$meta_id" > "$scratch/generated.ts" 2> "$scratch/meta.log"
[[ "$(docker inspect "$meta_id" --format '{{.State.ExitCode}}')" == 0 ]] || exit 1
(( $(wc -c < "$scratch/generated.ts") <= 8388608 )) || exit 1
grep -Fq 'get_repolight_analysis_access_v1:' "$scratch/generated.ts"
awk '/^[[:space:]]*$/ { blank_lines += 1; next } { while (blank_lines > 0) { print ""; blank_lines -= 1 }; print }' "$scratch/generated.ts" > "$scratch/normalized.ts"
verify_source || { echo 'Baseline must remain unchanged' >&2; exit 1; }
if [[ "$mode" == --write-types ]]; then cp "$scratch/normalized.ts" "$root/src/types/database.generated.ts"; fi
cmp -s "$scratch/normalized.ts" "$root/src/types/database.generated.ts" || { echo 'Generated types differ from the replay schema' >&2; exit 1; }
echo 'PASS isolated replay, rollback behavior, generated-type equality and unchanged shared schema.'
