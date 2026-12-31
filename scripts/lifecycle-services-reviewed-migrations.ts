import { validateClassroomPublicAutoAdmissionReviewedMigration } from './classroom-public-auto-admission-reviewed-migration'
import { validateAttendanceNamedSchedulesReviewedMigration } from './attendance-named-schedules-reviewed-migration'
import { validateIndependentCalendarPostDatesReviewedMigration } from './independent-calendar-post-dates-reviewed-migration'
import { validateClassroomAdmissionRegistryReviewedMigration } from './classroom-admission-registry-reviewed-migration'
import { validateTeacherAuthoringImagesReviewedMigration } from './teacher-authoring-images-reviewed-migration'
/** Exact source-only271–301 extension. This does not grant migration, native
 * fixture, schema/catalog or activation authority. Historical seals stay owned
 * by their existing validators. */
import { validateAnnouncementPostDateReviewedMigration } from './announcement-post-date-reviewed-migration'
import { validateClassroomHomeVisibilityReviewedMigration } from './classroom-home-visibility-reviewed-migration'
import { validateRepoLightReportServiceReviewedMigration } from './repolight-report-service-reviewed-migration'
import { validateMaterialPostDateReviewedMigration } from './material-post-date-reviewed-migration'
import { validateMaterialReleaseSchedulingReviewedMigration } from './material-release-scheduling-reviewed-migration'
import { validateAttendanceMembershipAdoptionReviewedMigration } from './attendance-membership-adoption-reviewed-migration'
import { validateAttendanceLearnerMembershipReviewedMigration } from './attendance-learner-membership-reviewed-migration'
import { validatePalOwnerQueueStopReviewedMigration } from './pal-owner-queue-stop-reviewed-migration'
import { validateContextualRemovedMembershipCleanupReviewedMigration } from './contextual-removed-membership-cleanup-reviewed-migration'
import assert from 'node:assert/strict'
import disposableBillingReplayTail from './disposable-billing-replay-tail.json'
import disposableClassroomCutoffReplayTail from './disposable-classroom-cutoff-replay-tail.json'
import disposableAssignmentReleaseReplayTail from './disposable-assignment-release-replay-tail.json'
import disposableLiveTrialReplayTail from './disposable-live-trial-replay-tail.json'
import disposableLivePaymentReplayTail from './disposable-live-payment-replay-tail.json'
import { createHash } from 'node:crypto'
import { validateAssignmentListMigrationChain } from './contextual-assignment-list-proof-lifecycle'
import { validateDataApiGrantsReviewedMigration } from './data-api-grants-reviewed-migration'

export const LIFECYCLE_SERVICES_REVIEWED_MIGRATIONS = Object.freeze([
  Object.freeze({ name: '271_contextual_archive_recovery.sql', sha256: '1ba29a7b56dfd078030c7fabf0b5061ebf46823263167e7307cb742fb1bfd049' }),
  Object.freeze({ name: '272_contextual_pal_classroom_member.sql', sha256: '8892d255d26afe904e420ad1402a1a1cb48f8837e02eca45d108cbf7fb9a9ed7' }),
  Object.freeze({ name: '273_contextual_attendance_owner_policy_read.sql', sha256: '24a46677bac2ef13319fab6f1c81b77197140a514dffa413377d2c396ca25284' }),
  Object.freeze({ name: '274_contextual_attendance_owner_policy_write.sql', sha256: 'a906e4cb19c29cbc0e889577a87f1384fcb9b482f3d3bc6cf0336adcc011d0f9' }),
  Object.freeze({ name: '275_contextual_attendance_owner_session_read.sql', sha256: '49104640e82ee0d359ad56c88906773475d57d4738e0213b508004fd18ff5ed9' }),
  Object.freeze({ name: '276_contextual_attendance_owner_report_read.sql', sha256: '8ad17a6f3a100c8c581b574d81d735ded79a1ff5aae245660e8ae44d75244dbc' }),
  Object.freeze({ name: '277_contextual_classroom_owner_list_reorder.sql', sha256: '957b844652288ef84b66b5960d632a1c9a874602038962be481fa045418335b3' }),
  Object.freeze({ name: '278_contextual_classroom_authoring_guidance_read.sql', sha256: 'd315df11d4359751e52dfa0f4942546bb1677328dbfa43b86f11ca5c8f9b8c36' }),
  Object.freeze({ name: '279_contextual_classroom_guidance_preview.sql', sha256: '7542ae0d907691a0e46044790c73523dcff2782821c0a7370a86b4342a898bf3' }),
  Object.freeze({ name: '280_contextual_classroom_guidance_adoption.sql', sha256: '5786e1b83b3caed6a369f4a497aab5b296cdcee6fc918c12a7e031fcfce29555' }),
  Object.freeze({ name: '281_attendance_decommission_retained_generations.sql', sha256: '99dac4f2bc3324f92fbd30ba0bc75dc6458e5c699cdc07613f0d5aeb37ad302e' }),
  Object.freeze({ name: '283_attendance_current_membership_foundation.sql', sha256: 'a464c8285cbc08755fa03d6b33b08342310089226d6ea0517c82fcd0271012ab' }),
] as const)

export function validateLifecycleServicesReviewedMigrations(migrations: readonly { name: string; sql: string; sha256: string }[]) {
  validateAssignmentListMigrationChain(migrations)
  if (migrations.length >= 271) assert([271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301].includes(migrations.length), 'Unreviewed lifecycle services migration profile')
  for (const seal of LIFECYCLE_SERVICES_REVIEWED_MIGRATIONS) {
    // Data API282 has its own validator; attendance283 follows that exact slot.
    const number = Number(seal.name.slice(0, 3))
    if (migrations.length < number) continue
    const migration = migrations[number - 1]
    assert.equal(migration.name, seal.name)
    assert.equal(migration.sha256, seal.sha256)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), seal.sha256)
  }
  if (migrations.length >= 282) validateDataApiGrantsReviewedMigration(migrations[281])
  if (migrations.length >= 284) validateMaterialReleaseSchedulingReviewedMigration(migrations[283])
  if (migrations.length >= 285) validateAttendanceMembershipAdoptionReviewedMigration(migrations[284])
  if (migrations.length >= 286) validateAttendanceLearnerMembershipReviewedMigration(migrations[285])
  if (migrations.length >= 287) validatePalOwnerQueueStopReviewedMigration(migrations[286])
  if (migrations.length >= 288) validateContextualRemovedMembershipCleanupReviewedMigration(migrations[287])
  if (migrations.length >= 289) validateMaterialPostDateReviewedMigration(migrations[288])
  if (migrations.length >= 290) validateAnnouncementPostDateReviewedMigration(migrations[289])
  if (migrations.length >= 291) validateTeacherAuthoringImagesReviewedMigration(migrations[290])
  if (migrations.length >= 292) validateClassroomHomeVisibilityReviewedMigration(migrations[291])
  if (migrations.length >= 293) validateRepoLightReportServiceReviewedMigration(migrations[292])
  if (migrations.length >= 294) validateClassroomAdmissionRegistryReviewedMigration(migrations[293])
  if (migrations.length >= 295) validateIndependentCalendarPostDatesReviewedMigration(migrations[294])
  if (migrations.length >= 296) validateAttendanceNamedSchedulesReviewedMigration(migrations[295])
  if (migrations.length >= 297) validateClassroomPublicAutoAdmissionReviewedMigration(migrations[296])
  for (const [index, name, digest] of [
    [297, '298_repolight_analysis_access.sql', '63d94e7f301180ff0524e0c0f0214899bb3e048ea303af0b88ede647344cf492'],
    [298, '299_repolight_managed_registry.sql', '8710a091f0d32447074d84b945175a764cba1e0a3f364deb1b845d9d2661788b'],
    [299, '300_repolight_provision_outbox.sql', '47a20f34e9fd03e6b9d8a0e07960c7eb9e199e02ccc09839bd17ac81b98baacf'],
    [300, '301_repolight_universal_tier_benefit.sql', '871db1a388284f8a4178f7d36385b7db267c26b0b936bdd25a78f85ac24956e3'],
  ] as const) {
    if (migrations.length <= index) continue
    const migration = migrations[index]
    assert.equal(migration.name, name)
    assert.equal(migration.sha256, digest)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), digest)
  }
}

/** Application-routine changes admitted only by the disposable database runners.
 * The historical lifecycle and native proof validators remain closed at 301.
 */
export function validateDisposableBillingReplayMigrations(migrations: Parameters<typeof validateLifecycleServicesReviewedMigrations>[0]) {
  validateLifecycleServicesReviewedMigrations(migrations.slice(0, 301))
  if (migrations.length <= 301) return

  assert([303, 304, 307, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368].includes(migrations.length), 'Expected a complete reviewed disposable replay through migration 368')
  assert.equal(createHash('sha256').update(JSON.stringify(disposableBillingReplayTail)).digest('hex'),
    '34300b3689fb206fba1ec60296d184c32024cdf2466e690ad9c4b0fb2821b80d', 'Unreviewed billing replay seal')
  assert.equal(disposableBillingReplayTail.length, 6)
  for (const [offset, { name, sha256 }] of disposableBillingReplayTail.slice(0, Math.min(migrations.length - 301, 6)).entries()) {
    const migration = migrations[301 + offset]
    assert.equal(migration.name, name)
    assert.equal(migration.sha256, sha256)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
  }
  if (migrations.length >= 310) {
    assert.equal(createHash('sha256').update(JSON.stringify(disposableClassroomCutoffReplayTail)).digest('hex'),
      '88085cc556ede00ad3cd9b295e2f0242428a3ec85189d08b736681648abcee44', 'Unreviewed classroom cutoff replay seal')
    assert.equal(disposableClassroomCutoffReplayTail.length, 3)
    for (const [offset, { name, sha256 }] of disposableClassroomCutoffReplayTail.entries()) {
      const migration = migrations[307 + offset]
      assert.equal(migration.name, name)
      assert.equal(migration.sha256, sha256)
      assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
    }
  }
  if (migrations.length >= 311) {
    assert.equal(createHash('sha256').update(JSON.stringify(disposableAssignmentReleaseReplayTail)).digest('hex'),
      '3380e8783aecbde7362d33cc5c481b616cfa91c2cce6f975781df931a4245a85', 'Unreviewed assignment release replay seal')
    assert.equal(disposableAssignmentReleaseReplayTail.length, 2)
    for (const [offset, { name, sha256 }] of disposableAssignmentReleaseReplayTail.slice(0, migrations.length - 310).entries()) {
      const migration = migrations[310 + offset]
      assert.equal(migration.name, name)
      assert.equal(migration.sha256, sha256)
      assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
    }
  }
  if (migrations.length >= 313) {
    assert.equal(createHash('sha256').update(JSON.stringify(disposableLiveTrialReplayTail)).digest('hex'),
      '1350073dac51c21c697dfa4e3cdf2c2fd833d4396c71944aaca9c2e112a1ce54', 'Unreviewed live trial replay seal')
    assert.equal(disposableLiveTrialReplayTail.length, 1)
    const { name, sha256 } = disposableLiveTrialReplayTail[0]
    const migration = migrations[312]
    assert.equal(migration.name, name)
    assert.equal(migration.sha256, sha256)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
  }
  if (migrations.length >= 314) {
    assert.equal(createHash('sha256').update(JSON.stringify(disposableLivePaymentReplayTail)).digest('hex'),
      'd6d113005e40b2989fa6b7296a6fefc89cdbd05cdc4f7a995ff43af91ca843ee', 'Unreviewed live payment replay seal')
    assert.equal(disposableLivePaymentReplayTail.length, 16)
    for (const [offset, { name, sha256 }] of disposableLivePaymentReplayTail.slice(0, migrations.length - 313).entries()) {
      const migration = migrations[313 + offset]
      assert.equal(migration.name, name)
      assert.equal(migration.sha256, sha256)
      assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
    }
  }
  if (migrations.length >= 330) {
    const migration = migrations[329]
    const sha256 = 'c378912340219641e12f0a1e534718a33b524657a5bbfe9da30fb87e7398d078'
    assert.equal(migration.name, '330_classroom_admission_account_deletion.sql')
    assert.equal(migration.sha256, sha256)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
  }
  if (migrations.length >= 331) {
    const migration = migrations[330]
    const sha256 = '1833943c0254d7eb51b94b900bf1498525ce37eb3103c77148bab0d6ccaa0f1b'
    assert.equal(migration.name, '331_student_notification_counts.sql')
    assert.equal(migration.sha256, sha256)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
  }

  if (migrations.length >= 332) {
    const migration = migrations[331]
    const sha256 = '75e74edf380dd1a7c308159ca3a12571731433ecd8fa924c2a549771cc01ed13'
    assert.equal(migration.name, '332_allow_started_test_title_corrections.sql')
    assert.equal(migration.sha256, sha256)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
  }
  // Seal every reviewed suffix migration before disposable replay.
  for (const [index, name, sha256] of [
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
    [367, '368_nightly_summary_claims.sql', 'bcba0ea516d7c90aa59680a5384b904fab15070e59a88a8edb72de883c77d9ee'],
  ] as const) {
    if (migrations.length <= index) continue
    const migration = migrations[index]
    assert.equal(migration.name, name)
    assert.equal(migration.sha256, sha256)
    assert.equal(createHash('sha256').update(migration.sql).digest('hex'), sha256)
  }
}
