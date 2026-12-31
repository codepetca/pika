import { CLASSROOM_PUBLIC_AUTO_ADMISSION_REVIEWED_TABLES } from './classroom-public-auto-admission-reviewed-migration'
import { CLASSROOM_ADMISSION_REGISTRY_REVIEWED_TABLES } from './classroom-admission-registry-reviewed-migration'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { validateDisposableBillingReplayMigrations, validateLifecycleServicesReviewedMigrations } from './lifecycle-services-reviewed-migrations'
import { REPOLIGHT_REPORT_SERVICE_REVIEWED_TABLES } from './repolight-report-service-reviewed-migration'
import { ATTENDANCE_NAMED_SCHEDULES_REVIEWED_TABLES } from './attendance-named-schedules-reviewed-migration'

// Externally reviewed schema addition, never inferred from the fixture being checked.
const quotaMigration = '253_classroom_test_tier_caps.sql'
const quotaMigrationSha256 = '076bb9775a6959ecfc1012a652205968fda74b601daaad3ba6ef0e8f9975cc09'
const quotaTable = 'private.classroom_test_quota_settings'

export function classroomTestQuotaProofCatalog(
  canonicalTables: readonly string[],
  migrations: readonly { name: string; sql: string; sha256: string }[],
): readonly string[] {
  // Admit only the explicitly enumerated and sealed preservation tail.
  assert(migrations.length <= 301, 'Unreviewed quota proof catalog migration profile')
  assert(canonicalTables.length > 0 && canonicalTables.length <= 1024)
  assert(canonicalTables.every(name => /^(public|private|storage)\.[a-z_0-9]+$/.test(name)))
  assert.equal(new Set(canonicalTables).size, canonicalTables.length)
  const additions = migrations.filter(migration => migration.name === quotaMigration)
  assert.equal(additions.length, 1, 'Reviewed quota migration absent or duplicated')
  assert.equal(additions[0].sha256, quotaMigrationSha256)
  assert.equal(createHash('sha256').update(additions[0].sql).digest('hex'), quotaMigrationSha256)
  // A complete reviewed281 chain adds one private, normally empty capability
  // table. Include its whole fingerprint; never hide it from preservation checks.
  // A partial or self-hashed replacement cannot establish this source profile.
  const hasDecommission = migrations.length >= 281 || migrations.some(migration => migration.name.startsWith('281_'))
  const hasMembership = migrations.length >= 283 || migrations.some(migration => migration.name.startsWith('283_'))
  const hasMembershipAdoption = migrations.length >= 285 || migrations.some(migration => migration.name.startsWith('285_'))
  const hasLearnerMembership = migrations.length >= 286 || migrations.some(migration => migration.name.startsWith('286_'))
  const hasAuthoringImages = migrations.length >= 291 || migrations.some(migration => migration.name.startsWith('291_'))
  const hasHomeVisibility = migrations.length >= 292 || migrations.some(migration => migration.name.startsWith('292_'))
  const hasRepoLight = migrations.length >= 293 || migrations.some(migration => migration.name.startsWith('293_'))
  const hasAdmissionRegistry = migrations.length >= 294 || migrations.some(migration => migration.name.startsWith('294_'))
  const hasNamedSchedules = migrations.length >= 296 || migrations.some(migration => migration.name.startsWith('296_'))
  const hasPublicAutoAdmission = migrations.length >= 297 || migrations.some(migration => migration.name.startsWith('297_'))
  if (hasPublicAutoAdmission || hasDecommission || hasMembership || hasMembershipAdoption || hasLearnerMembership || hasAuthoringImages || hasHomeVisibility || hasRepoLight || hasAdmissionRegistry || hasNamedSchedules) validateLifecycleServicesReviewedMigrations(migrations)
  const hasManagedRepoLight = migrations.length >= 299
  const hasProvisionOutbox = migrations.length >= 300
  const expected = [...new Set([...canonicalTables, quotaTable,
    ...(hasManagedRepoLight ? ['private.repolight_managed_connections'] : []),
    ...(hasProvisionOutbox ? ['private.repolight_provision_control', 'private.repolight_provision_outbox',
      'private.stripe_billing_settings', 'public.account_plans', 'public.billing_account_access'] : []),
    ...(hasDecommission ? ['private.attendance_decommission_delete_capabilities'] : []),
    ...(hasMembership ? ['private.attendance_participant_associations', 'private.attendance_override_event_generations'] : []),
    ...(hasMembershipAdoption ? ['private.attendance_pointer_mutations'] : []),
    ...(hasLearnerMembership ? ['private.attendance_override_mutations'] : []),
    ...(hasAuthoringImages ? ['public.teacher_authoring_image_references'] : []),
    ...(hasHomeVisibility ? ['private.classroom_home_hidden_enrollments'] : []),
    ...(hasRepoLight ? REPOLIGHT_REPORT_SERVICE_REVIEWED_TABLES : []),
    ...(hasAdmissionRegistry ? CLASSROOM_ADMISSION_REGISTRY_REVIEWED_TABLES : []),
    ...(hasNamedSchedules ? ATTENDANCE_NAMED_SCHEDULES_REVIEWED_TABLES : []),
    ...(hasPublicAutoAdmission ? CLASSROOM_PUBLIC_AUTO_ADMISSION_REVIEWED_TABLES : [])])].sort()
  assert(expected.length <= 1024)
  return Object.freeze(expected)
}

/** Owned disposable replays use the full sealed source. The billing tail
 * adds private tables. Fingerprint each only after its complete tail.
 */
export function disposableClassroomTestQuotaProofCatalog(
  canonicalTables: readonly string[],
  migrations: Parameters<typeof classroomTestQuotaProofCatalog>[1],
): readonly string[] {
  if (migrations.length <= 301) return classroomTestQuotaProofCatalog(canonicalTables, migrations)
  validateDisposableBillingReplayMigrations(migrations)
  const base = classroomTestQuotaProofCatalog(canonicalTables, migrations.slice(0, 301))
  return Object.freeze([...new Set([...base,
    ...(migrations.length >= 307 ? ['private.billing_scheduled_plan_changes'] : []),
    ...(migrations.length >= 310 ? ['private.billing_classroom_restrictions'] : []),
    ...(migrations.length >= 312 ? ['private.billing_assignment_release_intents'] : []),
    ...(migrations.length >= 313 ? ['private.billing_live_trial_sources'] : []),
    ...(migrations.length >= 314 ? ['private.billing_live_payment_target'] : []),
    ...(migrations.length >= 325 ? ['private.billing_live_scheduled_cancellations'] : []),
    ...(migrations.length >= 327 ? ['private.billing_live_email_notices'] : []),
    ...(migrations.length >= 328 ? ['private.billing_live_full_refunds'] : []),
    ...(migrations.length >= 339 ? ['private.paper_test_forms'] : []),
    ...(migrations.length >= 340 ? ['private.paper_scan_batches'] : []),
    ...(migrations.length >= 341 ? ['private.test_paper_submissions'] : []),
    ...(migrations.length >= 346 ? ['private.paper_test_review_settings'] : []),
    ...(migrations.length >= 349 ? ['private.paper_writing_drafts'] : []),
    ...(migrations.length >= 355 ? ['private.student_recovery_mutations'] : []),
    ...(migrations.length >= 356 ? ['private.classwork_authoring_drafts'] : []),
    ...(migrations.length >= 360 ? ['public.teacher_today_timetables'] : []),
    ...(migrations.length >= 363 ? ['public.teacher_follow_up_contacts', 'public.teacher_follow_up_drafts', 'public.teacher_follow_up_test_access'] : []),
    ...(migrations.length >= 365 ? ['private.paper_usage_windows'] : []),
    ...(migrations.length >= 368 ? ['private.nightly_summary_claims'] : []),
  ])].sort())
}
