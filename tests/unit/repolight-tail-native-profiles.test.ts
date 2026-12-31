import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import * as platform from '../../scripts/contextual-assignment-list-proof-platform'
import { newAssignmentListProofFixture } from '../../scripts/contextual-assignment-list-proof-fixture'
import { classroomTestQuotaProofCatalog, disposableClassroomTestQuotaProofCatalog } from '../../scripts/classroom-test-quota-proof-catalog'
import { classroomHotLifecycleNativePlan } from '../../scripts/contextual-classroom-hot-lifecycle-native-contracts'
import { testMemberListReviewedIsolatedCatalog, validateTestMemberListReviewedMigrations } from '../../scripts/check-contextual-test-member-list-lifecycle'
import { TEST_MEMBER_LIST_CANONICAL_TABLES_248 } from '../../scripts/contextual-test-member-list-proof-fixture'
import { createOfflineTestLearnerRepository } from '../helpers/test-learner-native-repository'
import { historicalReviewed332 } from '../helpers/historical-reviewed-332'

const repository = process.cwd()
const actual = platform.loadAssignmentListReviewedMigrations(repository)
const current = historicalReviewed332(actual)
const chain = current.slice(0, 301)
const hash = (sql: string) => createHash('sha256').update(sql).digest('hex')
const original = newAssignmentListProofFixture(new Date('2026-10-07T03:00:00Z'))

describe('sealed 300 native source profiles (offline only)', () => {
  it('adds the complete target catalog from each exact reviewed canonical prefix', () => {
    const target = classroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, chain)
    for (const count of [294, 295, 296, 297, 298, 299, 300, 301]) {
      const source = classroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, chain.slice(0, count))
      expect(testMemberListReviewedIsolatedCatalog(source, chain)).toEqual(target)
    }
    const missing = target.filter(table => table !== 'private.repolight_provision_control')
    expect(() => testMemberListReviewedIsolatedCatalog(missing, chain)).toThrow()
    expect(() => validateTestMemberListReviewedMigrations(chain)).not.toThrow()
  })

  it('constructs hot lifecycle with a dormant setup guard and whole-schema witness', () => {
    const loader = vi.spyOn(platform, 'loadAssignmentListReviewedMigrations').mockReturnValue(chain)
    try {
      const plan = classroomHotLifecycleNativePlan(original, 'a'.repeat(40), repository)
      expect(plan.migrations).toHaveLength(301)
      expect(plan.nativeVerified).toBe(false)
      for (const value of ['not managed_provisioning_enabled', 'private.repolight_provision_control',
        'epoch=1', 'private.repolight_provision_outbox', 'private.repolight_managed_connections']) expect(plan.setup).toContain(value)
      expect(plan.snapshot).toContain("n.nspname in ('public','private','storage')")
      expect(plan.snapshot).toContain('pg_get_functiondef(p.oid)')
      expect(plan.snapshot).toContain('pg_get_triggerdef(trigger_row.oid)')
    } finally { loader.mockRestore() }
  })

  it('keeps the complete billing replay tail out of the historical native plan and catalog', () => {
    expect(() => classroomHotLifecycleNativePlan(original, 'a'.repeat(40), repository)).toThrow()
    expect(() => classroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current)).toThrow()
    expect(actual.length).toBeGreaterThan(332)
    expect(() => validateTestMemberListReviewedMigrations(actual)).not.toThrow()
    expect(testMemberListReviewedIsolatedCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, actual)).toEqual([...testMemberListReviewedIsolatedCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current), 'private.paper_test_forms', 'private.paper_scan_batches', 'private.test_paper_submissions', 'private.paper_test_review_settings', 'private.paper_writing_drafts', 'private.student_recovery_mutations', 'private.classwork_authoring_drafts', 'public.teacher_today_timetables', 'public.teacher_follow_up_contacts', 'public.teacher_follow_up_drafts', 'public.teacher_follow_up_test_access', 'private.paper_usage_windows', 'private.nightly_summary_claims'].sort())
    expect(() => createOfflineTestLearnerRepository(repository)).toThrow()
  })

  it('checks exact reviewed member-list tails and the paper table fingerprints', () => {
    expect(actual).toHaveLength(368)
    const expected = testMemberListReviewedIsolatedCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current)
    for (const count of [333, 334, 335, 336, 337, 338]) {
      const inventory = actual.slice(0, count)
      expect(() => validateTestMemberListReviewedMigrations(inventory)).not.toThrow()
      expect(testMemberListReviewedIsolatedCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, inventory)).toEqual(expected)
    }
    const previousCatalog = [...expected, 'private.paper_test_forms', 'private.paper_scan_batches', 'private.test_paper_submissions', 'private.paper_test_review_settings', 'private.paper_writing_drafts'].sort()
    const recoveryCatalog = [...previousCatalog, 'private.student_recovery_mutations'].sort()
    const at359 = [...recoveryCatalog, 'private.classwork_authoring_drafts'].sort()
    const at364 = [...at359, 'public.teacher_today_timetables', 'public.teacher_follow_up_contacts', 'public.teacher_follow_up_drafts', 'public.teacher_follow_up_test_access'].sort()
    const at367 = [...at364, 'private.paper_usage_windows'].sort()
    const currentCatalog = [...at367, 'private.nightly_summary_claims'].sort()
    expect(testMemberListReviewedIsolatedCatalog(at367, actual.slice(0, 367))).toEqual(at367)
    expect(testMemberListReviewedIsolatedCatalog(at367, actual)).toEqual(currentCatalog)
    expect(() => testMemberListReviewedIsolatedCatalog(currentCatalog, actual.slice(0, 367))).toThrow()
    expect(testMemberListReviewedIsolatedCatalog(at364, actual.slice(0, 364))).toEqual(at364)
    expect(testMemberListReviewedIsolatedCatalog(at364, actual)).toEqual(currentCatalog)
    expect(() => testMemberListReviewedIsolatedCatalog(currentCatalog, actual.slice(0, 364))).toThrow()
    expect(testMemberListReviewedIsolatedCatalog(previousCatalog, actual.slice(0, 355))).toEqual(recoveryCatalog)
    for (const count of [356, 357, 358, 359]) {
      expect(testMemberListReviewedIsolatedCatalog(recoveryCatalog, actual.slice(0, count))).toEqual(at359)
      expect(testMemberListReviewedIsolatedCatalog(at359, actual.slice(0, count))).toEqual(at359)
      expect(() => testMemberListReviewedIsolatedCatalog(currentCatalog, actual.slice(0, count))).toThrow()
    }
    expect(testMemberListReviewedIsolatedCatalog(recoveryCatalog, actual)).toEqual(currentCatalog)
    expect(testMemberListReviewedIsolatedCatalog(at359, actual.slice(0, 360))).toEqual([...at359, 'public.teacher_today_timetables'].sort())
    expect(testMemberListReviewedIsolatedCatalog(at359, actual)).toEqual(currentCatalog)
    expect(() => testMemberListReviewedIsolatedCatalog(recoveryCatalog, actual.slice(0, 354))).toThrow()
    expect(() => testMemberListReviewedIsolatedCatalog(at359, actual.slice(0, 355))).toThrow()
    expect(() => testMemberListReviewedIsolatedCatalog(currentCatalog, actual.slice(0, 355))).toThrow()
    expect(testMemberListReviewedIsolatedCatalog(previousCatalog, actual.slice(0, 354))).toEqual(previousCatalog)
    expect(testMemberListReviewedIsolatedCatalog(previousCatalog, actual)).toEqual(currentCatalog)
    expect(testMemberListReviewedIsolatedCatalog(currentCatalog, actual)).toEqual(currentCatalog)
    expect(() => testMemberListReviewedIsolatedCatalog(at359, actual.slice(0, 354))).toThrow()
    expect(() => testMemberListReviewedIsolatedCatalog(currentCatalog, actual.slice(0, 354))).toThrow()
    const scanCatalog = disposableClassroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, actual.slice(0, 340))
    expect(testMemberListReviewedIsolatedCatalog(scanCatalog, actual)).toEqual(currentCatalog)
    for (const index of [332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364]) {
      const changed = actual.map(migration => ({ ...migration }))
      changed[index].sql += '\n'
      changed[index].sha256 = hash(changed[index].sql)
      expect(() => validateTestMemberListReviewedMigrations(changed)).toThrow()
      expect(() => testMemberListReviewedIsolatedCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, changed)).toThrow()
    }
    const future = [...actual, { name: '369_unknown.sql', sql: 'select 1;', sha256: hash('select 1;') }]
    expect(() => validateTestMemberListReviewedMigrations(future)).toThrow()
    expect(() => testMemberListReviewedIsolatedCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, future)).toThrow()
  }, 30_000)

  it('admits the sealed billing suffix for member-list disposable replay and fingerprints its new table', () => {
    expect(() => validateTestMemberListReviewedMigrations(current)).not.toThrow()
    expect(() => validateTestMemberListReviewedMigrations(current.slice(0, 303))).not.toThrow()
    const catalog301 = classroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, chain)
    expect(testMemberListReviewedIsolatedCatalog(catalog301, current)).toEqual([...catalog301, 'private.billing_scheduled_plan_changes', 'private.billing_classroom_restrictions', 'private.billing_assignment_release_intents', 'private.billing_live_trial_sources', 'private.billing_live_payment_target', 'private.billing_live_scheduled_cancellations', 'private.billing_live_email_notices', 'private.billing_live_full_refunds'].sort())
    expect(testMemberListReviewedIsolatedCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current)).toEqual([...catalog301, 'private.billing_scheduled_plan_changes', 'private.billing_classroom_restrictions', 'private.billing_assignment_release_intents', 'private.billing_live_trial_sources', 'private.billing_live_payment_target', 'private.billing_live_scheduled_cancellations', 'private.billing_live_email_notices', 'private.billing_live_full_refunds'].sort())
    const catalog307 = disposableClassroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current.slice(0, 307))
    expect(catalog307).toEqual([...catalog301, 'private.billing_scheduled_plan_changes'].sort())
    expect(testMemberListReviewedIsolatedCatalog(catalog307, current)).toEqual([...catalog307, 'private.billing_classroom_restrictions', 'private.billing_assignment_release_intents', 'private.billing_live_trial_sources', 'private.billing_live_payment_target', 'private.billing_live_scheduled_cancellations', 'private.billing_live_email_notices', 'private.billing_live_full_refunds'].sort())
    for (const count of [310, 311]) {
      const prefix = disposableClassroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current.slice(0, count))
      expect(prefix).toContain('private.billing_classroom_restrictions')
      expect(prefix).not.toContain('private.billing_assignment_release_intents')
      expect(testMemberListReviewedIsolatedCatalog(prefix, current)).toContain('private.billing_assignment_release_intents')
    }
    const catalog312 = disposableClassroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current.slice(0, 312))
    expect(catalog312).not.toContain('private.billing_live_trial_sources')
    expect(testMemberListReviewedIsolatedCatalog(catalog312, current)).toEqual([...catalog312, 'private.billing_live_trial_sources', 'private.billing_live_payment_target', 'private.billing_live_scheduled_cancellations', 'private.billing_live_email_notices', 'private.billing_live_full_refunds'].sort())
    const beforeCancellation = disposableClassroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current.slice(0, 324))
    const cancellationCatalog = [...beforeCancellation, 'private.billing_live_scheduled_cancellations'].sort()
    expect(beforeCancellation).not.toContain('private.billing_live_scheduled_cancellations')
    expect(testMemberListReviewedIsolatedCatalog(beforeCancellation, current.slice(0, 325))).toEqual(cancellationCatalog)
    expect(testMemberListReviewedIsolatedCatalog(cancellationCatalog, current.slice(0, 325))).toEqual(cancellationCatalog)
    expect(() => testMemberListReviewedIsolatedCatalog(cancellationCatalog, current.slice(0, 324))).toThrow()
    const beforeEmail = disposableClassroomTestQuotaProofCatalog(TEST_MEMBER_LIST_CANONICAL_TABLES_248, current.slice(0, 326))
    const emailCatalog = [...beforeEmail, 'private.billing_live_email_notices'].sort()
    expect(beforeEmail).toEqual(cancellationCatalog)
    expect(testMemberListReviewedIsolatedCatalog(beforeEmail, current.slice(0, 327))).toEqual(emailCatalog)
    expect(testMemberListReviewedIsolatedCatalog(emailCatalog, current.slice(0, 327))).toEqual(emailCatalog)
    expect(() => testMemberListReviewedIsolatedCatalog(emailCatalog, current.slice(0, 326))).toThrow()
    const refundCatalog = [...emailCatalog, 'private.billing_live_full_refunds'].sort()
    expect(testMemberListReviewedIsolatedCatalog(emailCatalog, current)).toEqual(refundCatalog)
    expect(testMemberListReviewedIsolatedCatalog(refundCatalog, current)).toEqual(refundCatalog)
    expect(() => testMemberListReviewedIsolatedCatalog(refundCatalog, current.slice(0, 327))).toThrow()
    for (const count of [308, 309]) {
      expect(() => testMemberListReviewedIsolatedCatalog(catalog307, current.slice(0, count))).toThrow()
    }
    expect(() => testMemberListReviewedIsolatedCatalog([...catalog307, 'private.unreviewed'], current)).toThrow()
    const changed307 = current.map(row => ({ ...row }))
    changed307[306].sql += '\n-- changed source'
    changed307[306].sha256 = hash(changed307[306].sql)
    expect(() => testMemberListReviewedIsolatedCatalog(catalog307, changed307)).toThrow()
    const changed = current.map(row => ({ ...row }))
    changed[303].sql += '\n'
    changed[303].sha256 = hash(changed[303].sql)
    for (const inventory of [changed, current.slice(0, 302)]) {
      expect(() => validateTestMemberListReviewedMigrations(inventory)).toThrow()
      expect(() => testMemberListReviewedIsolatedCatalog(catalog301, inventory)).toThrow()
    }
  }, 30_000)

  it('copies only the historical learner prefix after validating the explicit reviewed332 fixture', () => {
    const loader = vi.spyOn(platform, 'loadAssignmentListReviewedMigrations').mockReturnValue(current)
    const offline = createOfflineTestLearnerRepository(repository, 258)
    try {
      const names = readdirSync(`${offline.repository}/supabase/migrations`).sort()
      expect(names).toHaveLength(258)
      expect(names.at(-1)).toBe('258_student_test_session_status_projection.sql')
    } finally { offline.dispose(); loader.mockRestore() }
    expect(existsSync(offline.repository)).toBe(false)
  })

  it.each([297, 298, 299, 300])('rejects self-hashed changed tail at index %i before prefix copying or hot plan', index => {
    const changed = chain.map(row => ({...row})); changed[index].sql += '\n'; changed[index].sha256 = hash(changed[index].sql)
    const loader = vi.spyOn(platform, 'loadAssignmentListReviewedMigrations').mockReturnValue(changed)
    try {
      expect(() => createOfflineTestLearnerRepository(repository)).toThrow()
      expect(() => classroomHotLifecycleNativePlan(original, 'a'.repeat(40), repository)).toThrow()
      expect(() => validateTestMemberListReviewedMigrations(changed)).toThrow()
    } finally { loader.mockRestore() }
  })

  it('rejects partial and unknown source tails', () => {
    for (const inventory of [chain.slice(0, 298), chain.slice(0, 299), [...chain, {name:'302_unknown.sql',sql:'select 1;',sha256:hash('select 1;')}],
      [...current, {name:'308_unknown.sql',sql:'select 1;',sha256:hash('select 1;')}]]) {
      const loader = vi.spyOn(platform, 'loadAssignmentListReviewedMigrations').mockReturnValue(inventory)
      try {
        expect(() => createOfflineTestLearnerRepository(repository)).toThrow()
        expect(() => classroomHotLifecycleNativePlan(original, 'a'.repeat(40), repository)).toThrow()
        expect(() => validateTestMemberListReviewedMigrations(inventory)).toThrow()
      } finally { loader.mockRestore() }
    }
  })
})
