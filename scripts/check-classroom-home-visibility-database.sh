#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-check}"
[[ "$#" -le 1 && ( "$mode" == check || "$mode" == --generate-artifact-only ) ]] || exit 2
source_container=supabase_db_pika
source_id="$(docker inspect "$source_container" --format '{{.Id}}')"
[[ "$source_id" =~ ^[a-f0-9]{64}$ ]] || exit 1
[[ "$(docker inspect "$source_id" --format '{{ index .Config.Labels "com.supabase.cli.project" }}')" == pika ]] || exit 1
[[ "$(docker port "$source_id" 5432/tcp)" == *:54322 ]] || exit 1
source_image="$(docker inspect "$source_id" --format '{{.Config.Image}}')"
# Existing local stack: .044; CI's pinned Supabase CLI2.103.0: .132.
# Keep exact official registry/version references, then bind the running image ID.
case "$source_image" in
  public.ecr.aws/supabase/postgres:17.6.1.044|ghcr.io/supabase/postgres:17.6.1.044) ;;
  public.ecr.aws/supabase/postgres:17.6.1.132|ghcr.io/supabase/postgres:17.6.1.132) ;;
  *) echo 'Refusing an unrecognized source database image/version.' >&2; exit 1 ;;
esac
[[ "$(docker inspect "$source_id" --format '{{.State.Running}}')" == true ]] || exit 1
image="$(docker image inspect "$source_image" --format '{{.Id}}')"
[[ "$(docker inspect "$source_id" --format '{{.Image}}')" == "$image" ]] || exit 1
source_version="$(docker exec "$source_id" psql -U postgres -d postgres -Atqc 'select max(version) from supabase_migrations.schema_migrations')"
[[ "$source_version" =~ ^[0-9]{3}$ ]] || exit 1
# Sealed 298–368 retain the same
# Auth/Storage platform-source assumption (340 adds scan guards). The manifest below pins their bytes.
((10#$source_version >= 234 && 10#$source_version <= 368)) || exit 1
registry="${SUPABASE_INTERNAL_IMAGE_REGISTRY:-public.ecr.aws}"
[[ "$registry" == public.ecr.aws || "$registry" == ghcr.io ]] || exit 2
meta_image="$(docker image inspect "$registry/supabase/postgres-meta:v0.96.6" --format '{{.Id}}')"
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ && "$meta_image" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1

scratch="$(mktemp -d /tmp/pika-home-visibility.XXXXXX)"
token="${scratch##*.}"
name="pika-home-visibility-$$-$token"
meta_name="$name-meta"
owner="$$:$token"
clone_id=''
meta_id=''
source_preserved=false
source_schema() {
  docker exec "$source_id" pg_dump -U postgres -d postgres --schema-only --no-owner --no-privileges --schema=public --schema=private --schema=auth --schema=storage
}
normalize_schema() { sed '/^\\restrict /d; /^\\unrestrict /d' "$1"; }
verify_source() {
  [[ "$(docker inspect "$source_container" --format '{{.Id}}')" == "$source_id" ]] || return 1
  [[ "$(docker inspect "$source_id" --format '{{.Id}}')" == "$source_id" ]] || return 1
  [[ "$(docker inspect "$source_id" --format '{{.Image}}')" == "$image" ]] || return 1
  [[ "$(docker exec "$source_id" psql -U postgres -d postgres -Atqc 'select max(version) from supabase_migrations.schema_migrations')" == "$source_version" ]] || return 1
  source_schema > "$scratch/schema-after.sql" || return 1
  normalize_schema "$scratch/schema-after.sql" > "$scratch/schema-after-normalized.sql"
  cmp -s "$scratch/schema-normalized.sql" "$scratch/schema-after-normalized.sql" || return 1
  source_preserved=true
}
cleanup() {
  local status=$? resource expected
  trap - EXIT INT TERM
  if docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
    if [[ -f "$scratch/schema-normalized.sql" && "$source_preserved" != true ]]; then
      verify_source || { echo 'Canonical source preservation unresolved; inspect private evidence.' >&2; status=1; }
    fi
    for resource in "$meta_name" "$name"; do
      expected="$clone_id"; [[ "$resource" != "$meta_name" ]] || expected="$meta_id"
      if docker inspect "${expected:-$resource}" >/dev/null 2>&1; then
        [[ -n "$expected" && "$(docker inspect "$expected" --format '{{.Id}}')" == "$expected" ]] || { status=1; continue; }
        [[ "$(docker inspect "$expected" --format '{{ index .Config.Labels "pika.home-visibility.owner" }}')" == "$owner" ]] || { status=1; continue; }
        docker rm -fv "$expected" >/dev/null || status=1
        if docker inspect "$expected" >/dev/null 2>&1; then status=1; fi
      fi
    done
  else
    echo "Docker unavailable; owned clone cleanup unresolved: $name" >&2
    status=1
  fi
  echo "Private home visibility proof evidence: $scratch"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Seal the exact dirty-tree SQL inventory, rather than asserting a reviewed SHA.
# This validates contiguous replay through 297, 300, 301, 303, 304, 307, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367 or 368 and binds all migration and proof bytes.
manifest() {
  node - "$root" <<'NODE'
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const root = process.argv[2]
const paths = readdirSync(join(root, 'supabase/migrations')).filter(name => name.endsWith('.sql')).sort()
assert([297, 300, 301, 303, 304, 307, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368].includes(paths.length), 'Expected replay through migration 297, 300, 301, 303, 304, 307, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367 or 368')
paths.forEach((name, index) => assert.equal(name.match(/^(\d{3})_/u)?.[1], String(index + 1).padStart(3, '0'), 'Migration inventory must be contiguous and unique'))
// Preserve the reviewed293 pin and require the exact admission294/calendar295/attendance296 tails.
const reviewed293 = '293_repolight_report_service.sql'
assert.equal(paths[292], reviewed293, 'Unreviewed migration 293 filename')
assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', reviewed293))).digest('hex'), 'b03d4dccd88ecbbf06d103b57c0cee97fccd6b07f13dfc2b0a4ed438fd68d052', 'Unreviewed migration 293 source')
assert.equal(paths[293], '294_classroom_experience_admission_registry.sql', 'Unreviewed migration 294 filename')
assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', paths[293]))).digest('hex'), '908ac8f3765426eb2ab93258206c1f2c10b0fa8299d118821414a1f4ebeaf197', 'Unreviewed migration 294 source')
assert.equal(paths[294], '295_independent_calendar_post_dates.sql', 'Unreviewed migration 295 filename')
assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', paths[294]))).digest('hex'), '7b4d0853057c7876f4f45bdeaf568e8a62425ff53391fef7ada62bf63ce482d3', 'Unreviewed migration 295 source')
assert.equal(paths[295], '296_attendance_named_schedules.sql', 'Unreviewed migration 296 filename')
assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', paths[295]))).digest('hex'), '4a640c6bd6f1217314387b2122861f286986cd4c07e6a7f1be9b149388e5c917', 'Unreviewed migration 296 source')
assert.equal(paths[296], '297_classroom_public_auto_admission.sql', 'Unreviewed migration 297 filename')
assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', paths[296]))).digest('hex'), 'e7ee574ff2cb2d97deec109b4bbea49a564a892a3db8a7748db21a92745a5be1', 'Unreviewed migration 297 source')
if (paths.length >= 300) {
  for (const [index, name, digest] of [
    [297, '298_repolight_analysis_access.sql', '63d94e7f301180ff0524e0c0f0214899bb3e048ea303af0b88ede647344cf492'],
    [298, '299_repolight_managed_registry.sql', '8710a091f0d32447074d84b945175a764cba1e0a3f364deb1b845d9d2661788b'],
    [299, '300_repolight_provision_outbox.sql', '47a20f34e9fd03e6b9d8a0e07960c7eb9e199e02ccc09839bd17ac81b98baacf'],
  ]) {
    assert.equal(paths[index], name, `Unreviewed migration ${index + 1} filename`)
    assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), digest, `Unreviewed migration ${index + 1} source`)
  }
}
if (paths.length >= 301) {
  const name = '301_repolight_universal_tier_benefit.sql'
  assert.equal(paths[300], name, 'Unreviewed migration 301 filename')
  assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), '871db1a388284f8a4178f7d36385b7db267c26b0b936bdd25a78f85ac24956e3', 'Unreviewed migration 301 source')
}
const billingTailPath = 'scripts/disposable-billing-replay-tail.json'
if (paths.length > 301) {
  const billingTailBytes = readFileSync(join(root, billingTailPath))
  assert.equal(createHash('sha256').update(billingTailBytes).digest('hex'), '7ce540eb8478fcefab4ca4e5c30fc03101335a614405e398faa556d9d06212c1', 'Unreviewed billing replay seal')
  const billingTail = JSON.parse(billingTailBytes.toString('utf8'))
  assert.equal(billingTail.length, 6, 'Expected complete billing replay tail')
  for (const [offset, { name, sha256 }] of billingTail.slice(0, paths.length - 301).entries()) {
    const index = 301 + offset
    assert.equal(paths[index], name, `Unreviewed migration ${index + 1} filename`)
    assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), sha256, `Unreviewed migration ${index + 1} source`)
  }
}
const cutoffTailPath = 'scripts/disposable-classroom-cutoff-replay-tail.json'
if (paths.length >= 310) {
  const bytes = readFileSync(join(root, cutoffTailPath))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '2c1283ba0827c979aa3f2eb833c857c7fa7c8b72a37d93f84c6d804b7dacab57', 'Unreviewed classroom cutoff replay seal')
  const tail = JSON.parse(bytes.toString('utf8'))
  assert.equal(tail.length, 3)
  for (const [offset, { name, sha256 }] of tail.entries()) {
    assert.equal(paths[307 + offset], name, 'Unreviewed classroom cutoff filename')
    assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), sha256, 'Unreviewed classroom cutoff source')
  }
}
const releaseTailPath = 'scripts/disposable-assignment-release-replay-tail.json'
if (paths.length >= 311) {
  const bytes = readFileSync(join(root, releaseTailPath))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '5fe36236dcb2a93bd149035b988a3a56de1ac010fc79697f5ba5b353f921d7ab', 'Unreviewed assignment release replay seal')
  const tail = JSON.parse(bytes.toString('utf8'))
  assert.equal(tail.length, 2)
  for (const [offset, { name, sha256 }] of tail.slice(0, paths.length - 310).entries()) {
    assert.equal(paths[310 + offset], name, 'Unreviewed assignment release filename')
    assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), sha256, 'Unreviewed assignment release source')
  }
}
const trialTailPath = 'scripts/disposable-live-trial-replay-tail.json'
if (paths.length >= 313) {
  const bytes = readFileSync(join(root, trialTailPath))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'bb5a238fe788fe2118c807d1b324b804ac98a66266ee3cb612c372d2bd60a067', 'Unreviewed live trial replay seal')
  const tail = JSON.parse(bytes.toString('utf8'))
  assert.equal(tail.length, 1)
  const { name, sha256 } = tail[0]
  assert.equal(paths[312], name, 'Unreviewed live trial filename')
  assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), sha256, 'Unreviewed live trial source')
}
const paymentTailPath = 'scripts/disposable-live-payment-replay-tail.json'
if (paths.length >= 314) {
  const bytes = readFileSync(join(root, paymentTailPath))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '9aa6e55d7069be22d67e13a692001b41b18c46bef2d62d28588c614de9939e88', 'Unreviewed live payment replay seal')
  const tail = JSON.parse(bytes.toString('utf8'))
  assert.equal(tail.length, 16)
  for (const [offset, { name, sha256 }] of tail.slice(0, paths.length - 313).entries()) {
    assert.equal(paths[313 + offset], name, 'Unreviewed live payment filename')
    assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), sha256, 'Unreviewed live payment source')
  }
}
if (paths.length >= 330) {
  const name = '330_classroom_admission_account_deletion.sql'
  assert.equal(paths[329], name, 'Unreviewed migration 330 filename')
  assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), 'c378912340219641e12f0a1e534718a33b524657a5bbfe9da30fb87e7398d078', 'Unreviewed migration 330 source')
}
if (paths.length >= 331) {
  const name = '331_student_notification_counts.sql'
  assert.equal(paths[330], name, 'Unreviewed migration 331 filename')
  assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), '1833943c0254d7eb51b94b900bf1498525ce37eb3103c77148bab0d6ccaa0f1b', 'Unreviewed migration 331 source')
}
if (paths.length >= 332) {
  const name = '332_allow_started_test_title_corrections.sql'
  assert.equal(paths[331], name, 'Unreviewed migration 332 filename')
  assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), '75e74edf380dd1a7c308159ca3a12571731433ecd8fa924c2a549771cc01ed13', 'Unreviewed migration 332 source')
}
for (const [index, name, digest] of [
  [332, '333_contextual_test_member_session_read.sql', '954100a80e95af4f5e85817d4e76895c769affd6eeccdeb1c0a786cf8a4af484'],
  [333, '334_contextual_test_self_mutation.sql', 'aabbf346902c933a1e0de7393b2a4a4ca28c248917fbb51f4c5cb8947c425c92'],
  [334, '335_contextual_test_save_with_history.sql', 'fa06eb91ff0118d5e9363b00d18eedfb036dfcb332e97febd6d89edb7a63ce62'],
  [335, '336_workos_email_code_backoff.sql', 'ae156bab70e2e5b716a023a72811ff7ed52ba35f42d7ac7e120570ea64457ef0'],
  [336, '337_teacher_survey_classwork_summary.sql', 'fa76ad63fe9c10b66e6def351dba058d55e4066451644e5153679fe9082d98e7'],
  [337, '338_repolight_late_comment_drafts.sql', 'e1f1899bb1c59150308bb64135157c05c75d15b5fce2a5ea75be26d7814eb314'],
    [338, '339_paper_test_forms.sql', 'e7e4b086c1a85ceebc8ea5a482e91fb302672a4aa7fdd59d461c7ab88d85a00d'],
    [339, '340_paper_scan_intake.sql', 'c1ae6a6807b8f7306700f5b590c4d226441d58ab1961602de50334dcafb59a39'],
    [340, '341_paper_test_submissions.sql', 'fffd935c2d4bab005368fe2ec32f3a379f9584d90d1050cba01ae2e3a2f5951f'],
    [341, '342_paper_test_submission_scan.sql', 'd1efe115204cbcefac46d8f36eb56c2330db5bc4e579665c6f66569f0ad4eed4'],
    [342, '343_paper_test_unsubmit_guard.sql', '9e1e7a39633e5fbcc09919d00e9ad080b9a579fe2b3626c6492fdf638e8f7476'],
    [343, '344_paper_scan_page_index.sql', '8d4071f4b35c387768c6dc716db40c30effef4c369ba5403d27e89b61e36c113'],
    [344, '345_paper_scan_departed_student.sql', '7d308bc24e22c5a8e07c4294c4e8b0043dd6db6dae22dc75a0c8d6d33ec94200'],
    [345, '346_paper_test_review.sql', '8af3370df2c13d70934c595a97234353cf941f1bfa7352f7f076de8d0cae0c4b'],
    [346, '347_teacher_assignment_list_summary.sql', 'eb07bb61ea63bd713afed2e9652fbad71817974fff3d837931f7ece4469d1c5d'],
    [347, '348_paper_test_grid.sql', 'cf8e65f0e9a32190a953505ea1dd4fbdf6fe0f34918a749cee1344370ae4046c'],
    [348, '349_paper_writing_review.sql', '38b150d81fb938fa36ddd34d8a9188138a8b30eaea55f3f25a02a37fa4ee32cb'],
    [349, '350_student_test_list_summary.sql', '20d5e8b5ffb198d095a726e9e63bc95da71b3ba503789f0e33c1d3aa7630e562'],
    [350, '351_teacher_test_list_summary.sql', '542902f269c1c8f098818bb3937e3e163970dda4cbca4ca6f6bf97fba44ed9f7'],
    [351, '352_printed_paper_grading.sql', '094920c18118186ecc42fcfad0935845b128e3bd8d986621914bd6a5ddbd8293'],
    [352, '353_session_admission.sql', '9ef09f49b39da54be9730a14df0b09a2ed126346ad4cd5a962aa737e5af0e2ed'],
    [353, '354_paper_grading_drafts.sql', 'b0de8b68274bb5daa368a26b002a3001f75b347d245a4c05ed0221d336c29dce'],
    [354, '355_student_recovery.sql', '9c8c3c179b0f0153a3c65eaf6fe4429fabd543f93c669ed9ae3213ecaad1bed6'],
    [355, '356_classwork_authoring_drafts.sql', '5682183768e21357640e2ca29e75539c0588274531c38dbcad57b49503961834'],
    [356, '357_student_assignment_list_reads.sql', '15a1cbdb0f5839f2d5e72f539b3011386bc93a8883af231279d1a08cc13a3d66'],
    [357, '358_teacher_assignment_list_progress.sql', 'a139a17cba7451ec3a44c4e43fe50db04ef183657d3e45febe46b542421655e6'],
    [358, '359_calendar_moves.sql', 'f84999429efa26161c74107634046e6f6b0bb83d752cb7c8667da01ea5aef723'],
    [359, '360_teacher_today_timetables.sql', '3789a6b5fc023d13c7fa2ea5b4a3fa5e152484192274cf88b76e74875ae783fe'],
    [360, '361_teacher_today_lesson.sql', 'b769ed9efd45f33ff7e39f95493982c15734d96936ebaa2aee37e91c7043b1e1'],
    [361, '362_teacher_week_lesson.sql', '2668da74e4bc7456d86cb11c6c463214d1403a980152d458dd6d69b6c915b2c5'],
    [362, '363_teacher_follow_up.sql', '6b95ff425154bd987960aee8db561e5f4f0cda1ef4f33538ee237ab87a7a8f3b'],
    [363, '364_lesson_revision_guard.sql', 'b4088571d44354d1757e539dd0a87df18a478b7181700282949c29553d8a755d'],
    [364, '365_paper_usage_windows.sql', '3efcfc7d9549a867948cf57da67fb2c9719a4b7f507f40f769680f2c3e0da837'],
    [365, '366_reviewed_assignment_return.sql', 'd50ae98dbd215abdff26006c362085f081ee90c7a091d6318bee0a4253159f35'],
    [366, '367_shared_assignment_edits.sql', '456f529c111f9cfeed3f23b5c436845b93979b2ac0c2b2aca5dfaecce7fdf6c5'],
    [367, '368_nightly_summary_claims.sql', '63924bcc902601d32e368f0fdc5680b0138bd408524d8565bbdf129e53871e5a'],
]) {
  if (paths.length <= index) continue
  assert.equal(paths[index], name, `Unreviewed migration ${index + 1} filename`)
  assert.equal(createHash('sha256').update(readFileSync(join(root, 'supabase/migrations', name))).digest('hex'), digest, `Unreviewed migration ${index + 1} source`)
}
for (const path of [...paths.map(name => `supabase/migrations/${name}`), billingTailPath, cutoffTailPath, releaseTailPath, trialTailPath, ...(paths.length >= 314 ? [paymentTailPath] : []), 'scripts/check-classroom-home-visibility-database.sql', 'scripts/check-classroom-home-recovery-database.sql', 'scripts/check-classroom-home-visibility-contention.mjs', 'scripts/check-classroom-admission-registry-database.sql', 'scripts/check-classroom-admission-registry-contention.mjs', 'scripts/check-classroom-public-auto-admission.sql', 'scripts/check-classroom-public-auto-admission-native-catalog.sql', ...(paths.length >= 330 ? ['scripts/check-classroom-admission-account-deletion.sql'] : []), ...(paths.length >= 340 ? ['scripts/check-paper-scan-intake.sql'] : []), ...(paths.length >= 342 ? ['scripts/check-paper-test-submissions.sql'] : []), ...(paths.length >= 343 ? ['scripts/check-paper-test-unsubmit.sql'] : []), ...(paths.length >= 344 ? ['scripts/check-paper-scan-page-index.sql'] : []), ...(paths.length >= 345 ? ['scripts/check-paper-scan-departed-student.sql'] : []), ...(paths.length >= 347 ? ['scripts/check-teacher-assignment-list-summary.sql'] : []), ...(paths.length >= 350 ? ['scripts/check-student-test-list-summary.sql'] : []), ...(paths.length >= 351 ? ['scripts/check-teacher-test-list-summary.sql'] : []), ...(paths.length >= 357 ? ['scripts/check-student-assignment-list-reads.sql'] : []), ...(paths.length >= 358 ? ['scripts/check-teacher-assignment-list-progress.sql'] : []), ...(paths.length >= 359 ? ['scripts/check-calendar-moves.sql'] : []), ...(paths.length >= 360 ? ['scripts/check-teacher-today-timetables.sql'] : []), ...(paths.length >= 361 ? ['scripts/check-teacher-today-lesson.sql'] : []), ...(paths.length >= 362 ? ['scripts/check-teacher-week-lesson.sql'] : []), ...(paths.length >= 363 ? ['scripts/check-teacher-follow-up.sql'] : []), ...(paths.length >= 364 ? ['scripts/check-lesson-revision-guard.sql'] : []), ...(paths.length >= 365 ? ['scripts/check-paper-usage-windows.sql'] : []), ...(paths.length >= 366 ? ['scripts/check-reviewed-assignment-return-database.sql'] : []), ...(paths.length >= 367 ? ['scripts/check-shared-assignment-edits.sql'] : []), ...(paths.length >= 368 ? ['scripts/check-nightly-summary-guard.sql'] : []), 'scripts/check-classroom-home-visibility-database.sh', 'src/lib/server/classroom-admission-manifest.ts']) {
  console.log(`${createHash('sha256').update(readFileSync(join(root, path))).digest('hex')}  ${path}`)
}
NODE
}
manifest > "$scratch/source-manifest.sha256"
printf 'source_id=%s\nsource_version=%s\ndatabase_image=%s\nmetadata_image=%s\n' "$source_id" "$source_version" "$image" "$meta_image" > "$scratch/identity.txt"
source_schema > "$scratch/schema.sql"
normalize_schema "$scratch/schema.sql" > "$scratch/schema-normalized.sql"
clone_id="$(docker create --pull=never --name "$name" --label "pika.home-visibility.owner=$owner" --network none --memory=2g --cpus=2 --pids-limit=256 -e POSTGRES_PASSWORD=disposable-home-visibility --entrypoint docker-entrypoint.sh "$image" postgres -c listen_addresses='*' -c shared_preload_libraries=pg_cron,pg_net -c cron.launch_active_jobs=off -c statement_timeout=120000 -c lock_timeout=10000)"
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
# Discard all application definitions from the schema-only source. Only platform
# Auth/Storage bootstrap survives; every application migration is replayed below.
printf 'drop schema public cascade; drop schema private cascade; create schema public; grant usage on schema public to anon, authenticated, service_role; alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role; alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role; alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;' | sql > "$scratch/application-reset.log" 2>&1
for path in "$root"/supabase/migrations/*.sql; do
  printf '\\echo Replay %s\n' "${path##*/}" >> "$scratch/replay.sql"
  cat "$path" >> "$scratch/replay.sql"
  printf '\n' >> "$scratch/replay.sql"
done
manifest > "$scratch/replay-manifest.sha256"
cmp -s "$scratch/source-manifest.sha256" "$scratch/replay-manifest.sha256" || { echo 'Source changed before replay.' >&2; exit 1; }
if ! sql < "$scratch/replay.sql" > "$scratch/replay.log" 2>&1; then tail -25 "$scratch/replay.log" >&2; exit 1; fi
echo 'PASS isolated replay of the sealed migration inventory.'
if [[ -f "$root/supabase/migrations/340_paper_scan_intake.sql" ]]; then
  if ! sql < "$root/scripts/check-paper-scan-intake.sql" > "$scratch/paper-scan-intake.log" 2>&1; then tail -25 "$scratch/paper-scan-intake.log" >&2; exit 1; fi
  echo 'PASS rollback-only paper scan intake, expiry and same-file reimport contracts.'
fi
if [[ -f "$root/supabase/migrations/342_paper_test_submission_scan.sql" ]]; then
  if ! sql < "$root/scripts/check-paper-test-submissions.sql" > "$scratch/paper-test-submissions.log" 2>&1; then tail -25 "$scratch/paper-test-submissions.log" >&2; exit 1; fi
  echo 'PASS rollback-only paper submission, retry and private scan delivery contracts.'
fi
if [[ -f "$root/supabase/migrations/343_paper_test_unsubmit_guard.sql" ]]; then
  if ! sql < "$root/scripts/check-paper-test-unsubmit.sql" > "$scratch/paper-test-unsubmit.log" 2>&1; then tail -25 "$scratch/paper-test-unsubmit.log" >&2; exit 1; fi
  echo 'PASS rollback-only paper and mixed selection Unsubmit guard.'
fi
if [[ -f "$root/supabase/migrations/344_paper_scan_page_index.sql" ]]; then
  if ! sql < "$root/scripts/check-paper-scan-page-index.sql" > "$scratch/paper-scan-page-index.log" 2>&1; then tail -25 "$scratch/paper-scan-page-index.log" >&2; exit 1; fi
  echo 'PASS rollback-only paper scan page index contract.'
fi
if [[ -f "$root/supabase/migrations/345_paper_scan_departed_student.sql" ]]; then
  if ! sql < "$root/scripts/check-paper-scan-departed-student.sql" > "$scratch/paper-scan-departed-student.log" 2>&1; then tail -25 "$scratch/paper-scan-departed-student.log" >&2; exit 1; fi
  echo 'PASS rollback-only paper scan roster change and historical decision contract.'
fi
if [[ -f "$root/supabase/migrations/347_teacher_assignment_list_summary.sql" ]]; then
  if ! sql < "$root/scripts/check-teacher-assignment-list-summary.sql" > "$scratch/teacher-assignment-list-summary.log" 2>&1; then tail -25 "$scratch/teacher-assignment-list-summary.log" >&2; exit 1; fi
  echo 'PASS rollback-only owner assignment list summary contract.'
fi
if [[ -f "$root/supabase/migrations/350_student_test_list_summary.sql" ]]; then
  if ! sql < "$root/scripts/check-student-test-list-summary.sql" > "$scratch/student-test-list-summary.log" 2>&1; then tail -25 "$scratch/student-test-list-summary.log" >&2; exit 1; fi
  echo 'PASS rollback-only student Test list summary contract.'
fi
if [[ -f "$root/supabase/migrations/351_teacher_test_list_summary.sql" ]]; then
  if ! sql < "$root/scripts/check-teacher-test-list-summary.sql" > "$scratch/teacher-test-list-summary.log" 2>&1; then tail -25 "$scratch/teacher-test-list-summary.log" >&2; exit 1; fi
  echo 'PASS rollback-only teacher Test list summary contract.'
fi
if [[ -f "$root/supabase/migrations/358_teacher_assignment_list_progress.sql" ]]; then
  if ! sql < "$root/scripts/check-teacher-assignment-list-progress.sql" > "$scratch/teacher-assignment-list-progress.log" 2>&1; then tail -25 "$scratch/teacher-assignment-list-progress.log" >&2; exit 1; fi
  echo 'PASS rollback-only teacher assignment progress contract.'
fi
if [[ -f "$root/supabase/migrations/359_calendar_moves.sql" ]]; then
  if ! sql < "$root/scripts/check-calendar-moves.sql" > "$scratch/calendar-moves.log" 2>&1; then tail -25 "$scratch/calendar-moves.log" >&2; exit 1; fi
  echo 'PASS rollback-only Calendar moves contract.'
fi
if [[ -f "$root/supabase/migrations/360_teacher_today_timetables.sql" ]]; then
  if ! sql < "$root/scripts/check-teacher-today-timetables.sql" > "$scratch/teacher-today-timetables.log" 2>&1; then tail -25 "$scratch/teacher-today-timetables.log" >&2; exit 1; fi
  echo 'PASS rollback-only teacher Today timetable contract.'
fi
if [[ -f "$root/supabase/migrations/361_teacher_today_lesson.sql" ]]; then
  if ! sql < "$root/scripts/check-teacher-today-lesson.sql" > "$scratch/teacher-today-lesson.log" 2>&1; then tail -25 "$scratch/teacher-today-lesson.log" >&2; exit 1; fi
  echo 'PASS rollback-only teacher Today lesson contract.'
fi
if [[ -f "$root/supabase/migrations/362_teacher_week_lesson.sql" ]]; then
  if ! sql < "$root/scripts/check-teacher-week-lesson.sql" > "$scratch/teacher-week-lesson.log" 2>&1; then tail -25 "$scratch/teacher-week-lesson.log" >&2; exit 1; fi
  echo 'PASS rollback-only teacher Week lesson contract.'
fi
if [[ -f "$root/supabase/migrations/363_teacher_follow_up.sql" ]]; then
  if ! sql < "$root/scripts/check-teacher-follow-up.sql" > "$scratch/teacher-follow-up.log" 2>&1; then tail -25 "$scratch/teacher-follow-up.log" >&2; exit 1; fi
  echo 'PASS rollback-only teacher Follow up contract.'
fi
if [[ -f "$root/supabase/migrations/364_lesson_revision_guard.sql" ]]; then
  if ! sql < "$root/scripts/check-lesson-revision-guard.sql" > "$scratch/lesson-revision-guard.log" 2>&1; then tail -25 "$scratch/lesson-revision-guard.log" >&2; exit 1; fi
  echo 'PASS rollback-only shared lesson revision contract.'
fi
if [[ -f "$root/supabase/migrations/365_paper_usage_windows.sql" ]]; then
  if ! sql < "$root/scripts/check-paper-usage-windows.sql" > "$scratch/paper-usage-windows.log" 2>&1; then tail -25 "$scratch/paper-usage-windows.log" >&2; exit 1; fi
  echo 'PASS rollback-only paper usage windows contract.'
fi
if [[ -f "$root/supabase/migrations/366_reviewed_assignment_return.sql" ]]; then
  if ! sql < "$root/scripts/check-reviewed-assignment-return-database.sql" > "$scratch/reviewed-assignment-return-database.log" 2>&1; then tail -25 "$scratch/reviewed-assignment-return-database.log" >&2; exit 1; fi
  echo 'PASS rollback-only reviewed assignment return contract.'
fi
if [[ -f "$root/supabase/migrations/367_shared_assignment_edits.sql" ]]; then
  if ! sql < "$root/scripts/check-shared-assignment-edits.sql" > "$scratch/shared-assignment-edits.log" 2>&1; then tail -25 "$scratch/shared-assignment-edits.log" >&2; exit 1; fi
  echo 'PASS rollback-only shared assignment edits contract.'
fi
if [[ -f "$root/supabase/migrations/368_nightly_summary_claims.sql" ]]; then
  if ! sql < "$root/scripts/check-nightly-summary-guard.sql" > "$scratch/nightly-summary-guard.log" 2>&1; then tail -25 "$scratch/nightly-summary-guard.log" >&2; exit 1; fi
  echo 'PASS rollback-only nightly summary guard contract.'
fi
if [[ -f "$root/supabase/migrations/357_student_assignment_list_reads.sql" ]]; then
  if ! sql < "$root/scripts/check-student-assignment-list-reads.sql" > "$scratch/student-assignment-list-reads.log" 2>&1; then tail -25 "$scratch/student-assignment-list-reads.log" >&2; exit 1; fi
  echo 'PASS rollback-only student assignment list read contracts.'
fi
if [[ -f "$root/supabase/migrations/330_classroom_admission_account_deletion.sql" ]]; then
  if ! sql < "$root/scripts/check-classroom-admission-account-deletion.sql" > "$scratch/admission-account-deletion.log" 2>&1; then tail -25 "$scratch/admission-account-deletion.log" >&2; exit 1; fi
  echo 'PASS rollback-only classroom admission account deletion contracts.'
fi
# Native 297 coverage uses the real users table. Adapt only fixture identities;
# the isolated synthetic contract remains unchanged and is sealed in manifest.
if ! sql < "$root/scripts/check-classroom-public-auto-admission-native-catalog.sql" > "$scratch/auto-catalog.log" 2>&1; then tail -25 "$scratch/auto-catalog.log" >&2; exit 1; fi
node - "$root/scripts/check-classroom-public-auto-admission.sql" > "$scratch/auto-native.sql" <<'NODE'
const fs=require('node:fs'); let s=fs.readFileSync(process.argv[2],'utf8')
const a='insert into public.users(id,email_verified_at)',b="  case when n = 74 then null else now() end"
if (!s.includes(a) || !s.includes(b) || s.split(a).length!==2 || s.split(b).length!==2) process.exit(1)
s=s.replace(a,'insert into public.users(id,email,role,email_verified_at)').replace(b,"  'pika-auto-' || n || '@example.invalid', 'student', case when n = 74 then null else now() end")
process.stdout.write(s)
NODE
if ! sql < "$scratch/auto-native.sql" > "$scratch/auto-native.log" 2>&1; then tail -25 "$scratch/auto-native.log" >&2; exit 1; fi
echo 'PASS native 297 catalog, ACL, RLS and rollback-only admission contracts.'

if ! sql < "$root/scripts/check-classroom-home-visibility-database.sql" > "$scratch/behavior.log" 2>&1; then tail -25 "$scratch/behavior.log" >&2; exit 1; fi
echo 'PASS rollback-only home visibility contracts.'
if ! sql < "$root/scripts/check-classroom-home-recovery-database.sql" > "$scratch/recovery.log" 2>&1; then tail -25 "$scratch/recovery.log" >&2; exit 1; fi
node - "$scratch/recovery.log" <<'NODE'
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const output = readFileSync(process.argv[2])
assert(output.length <= 1024, 'Recovery verdict exceeded its bound')
assert.equal(output.toString('utf8').trim(), 'ok\n{"version":1,"scope":"classroom-home-recovery-v1","outcome":"passed","stage":"rolled-back","nativeVerified":false}')
NODE
echo 'PASS rollback-only classroom creation freeze and capability recovery contracts.'
if ! node "$root/scripts/check-classroom-home-visibility-contention.mjs" --container-id "$clone_id" --owner "$owner" > "$scratch/contention.log" 2>&1; then tail -25 "$scratch/contention.log" >&2; exit 1; fi
echo 'PASS actual two-session visibility membership/owner/archive contention.'
docker exec "$clone_id" pg_dump -U postgres -d postgres --no-owner --schema=public --schema=private > "$scratch/admission-before.sql"
normalize_schema "$scratch/admission-before.sql" > "$scratch/admission-before-normalized.sql"
if ! sql < "$root/scripts/check-classroom-admission-registry-database.sql" > "$scratch/admission.log" 2>&1; then tail -25 "$scratch/admission.log" >&2; exit 1; fi
echo 'PASS rollback-only classroom admission registry contracts.'
if ! node --import tsx "$root/scripts/check-classroom-admission-registry-contention.mjs" --container-id "$clone_id" --owner "$owner" > "$scratch/admission-contention.log" 2>&1; then tail -25 "$scratch/admission-contention.log" >&2; exit 1; fi
echo 'PASS actual two-session admission stop/batch/duplicate/reconciliation; fixture graph restored.'
docker exec "$clone_id" pg_dump -U postgres -d postgres --no-owner --schema=public --schema=private > "$scratch/admission-after.sql"
normalize_schema "$scratch/admission-after.sql" > "$scratch/admission-after-normalized.sql"
cmp -s "$scratch/admission-before-normalized.sql" "$scratch/admission-after-normalized.sql" || { echo 'Admission proofs changed the preproof clone graph/schema.' >&2; exit 1; }
meta_id="$(docker create --pull=never --name "$meta_name" --label "pika.home-visibility.owner=$owner" --network "container:$clone_id" --memory=512m --cpus=1 --pids-limit=128 -e PG_META_DB_HOST=127.0.0.1 -e PG_META_DB_PASSWORD=disposable-home-visibility -e PG_META_GENERATE_TYPES=typescript -e PG_META_GENERATE_TYPES_INCLUDED_SCHEMAS=public -e PG_META_GENERATE_TYPES_DETECT_ONE_TO_ONE_RELATIONSHIPS=true "$meta_image")"
docker start -a "$meta_id" > "$scratch/generated.ts" 2> "$scratch/meta.log"
[[ "$(docker inspect "$meta_id" --format '{{.State.ExitCode}}')" == 0 ]] || exit 1
(( $(wc -c < "$scratch/generated.ts") <= 8388608 )) || exit 1
for rpc in read_classroom_home_visibility_v1: set_classroom_home_visibility_v1: read_classroom_experience_admission_v2: commit_classroom_experience_admission_batch_v2: read_classroom_experience_admission_operation_v2: ensure_verified_classroom_admission_v1: set_classroom_auto_admission_enabled_v1: read_verified_classroom_auto_admission_eligibility_v1:; do grep -Fq "$rpc" "$scratch/generated.ts"; done
awk '/^[[:space:]]*$/ { blank_lines += 1; next } { while (blank_lines > 0) { print ""; blank_lines -= 1 }; print }' "$scratch/generated.ts" > "$scratch/normalized.ts"
manifest > "$scratch/final-manifest.sha256"
cmp -s "$scratch/source-manifest.sha256" "$scratch/final-manifest.sha256" || { echo 'Source changed during proof.' >&2; exit 1; }
verify_source || { echo 'Canonical source schema/version changed.' >&2; exit 1; }
echo 'PASS canonical source ID/version/schema preserved; exact migration/proof manifest unchanged.'
if [[ "$mode" == --generate-artifact-only ]]; then
  echo "Generated types artifact: $scratch/normalized.ts"
else
  cmp -s "$scratch/normalized.ts" "$root/src/types/database.generated.ts" || { echo 'Generated types differ from the replay schema.' >&2; exit 1; }
  echo 'PASS generated types match isolated replay.'
fi
