import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadAssignmentListReviewedMigrations } from '../../scripts/contextual-assignment-list-proof-platform'
import { validateTestMemberListReviewedMigrations } from '../../scripts/check-contextual-test-member-list-lifecycle'
import { validateTestOwnerReorderReviewedMigrations } from '../../scripts/check-contextual-test-owner-reorder-lifecycle'
import { classroomTestQuotaProofCatalog } from '../../scripts/classroom-test-quota-proof-catalog'
import { validateDisposableBillingReplayMigrations, validateLifecycleServicesReviewedMigrations } from '../../scripts/lifecycle-services-reviewed-migrations'

// Source admission only: this does not authorize migration or native proof execution.
describe('RepoLight 298–301 closed source profile', () => {
  const chain = loadAssignmentListReviewedMigrations(process.cwd()).slice(0, 301)
  const hash = (sql: string) => createHash('sha256').update(sql).digest('hex')

  it('accepts each exact extension and preserves the historical 297 profile', () => {
    expect(chain).toHaveLength(301)
    for (const count of [295, 296, 297, 298, 299, 300, 301]) {
      expect(() => validateLifecycleServicesReviewedMigrations(chain.slice(0, count))).not.toThrow()
    }
  })

  it.each([298, 299, 300, 301].flatMap(number => ['name', 'digest', 'bytes', 'self-hashed-bytes'].map(defect => ({ number, defect }))))(
    'rejects changed $number $defect', ({ number, defect }) => {
      const candidate = chain.map(m => ({ ...m }))
      const entry = candidate[number - 1]
      if (defect === 'name') entry.name = `${number}_unknown.sql`
      if (defect === 'digest') entry.sha256 = '0'.repeat(64)
      if (defect === 'bytes' || defect === 'self-hashed-bytes') entry.sql += '\n'
      if (defect === 'self-hashed-bytes') entry.sha256 = hash(entry.sql)
      expect(() => validateLifecycleServicesReviewedMigrations(candidate)).toThrow()
    },
  )

  it('fingerprints the exact new tables and the affected settings and account rows', () => {
    const before = classroomTestQuotaProofCatalog(['public.tests'], chain.slice(0, 297))
    const at298 = classroomTestQuotaProofCatalog(['public.tests'], chain.slice(0, 298))
    const at299 = classroomTestQuotaProofCatalog(['public.tests'], chain.slice(0, 299))
    const full = classroomTestQuotaProofCatalog(['public.tests'], chain)
    expect(at298).toEqual(before)
    expect(at299).toEqual([...before, 'private.repolight_managed_connections'].sort())
    for (const name of ['private.repolight_settings', 'private.repolight_managed_connections',
      'private.repolight_provision_control', 'private.repolight_provision_outbox',
      'private.stripe_billing_settings', 'public.account_plans', 'public.billing_account_access']) expect(full).toContain(name)
    const sql = 'select 1;'
    expect(() => classroomTestQuotaProofCatalog(['public.tests'], [...chain, {name:'302_unknown.sql',sql,sha256:hash(sql)}])).toThrow()
    for (const index of [297, 298, 299, 300]) {
      const changed = chain.map(entry => ({...entry})); changed[index].sql += '\n'; changed[index].sha256 = hash(changed[index].sql)
      expect(() => classroomTestQuotaProofCatalog(['public.tests'], changed)).toThrow()
    }
  })

  it('admits only complete sealed reorder and member-list tails', () => {
    expect(() => validateTestOwnerReorderReviewedMigrations(chain.slice(0, 297))).not.toThrow()
    expect(() => validateTestOwnerReorderReviewedMigrations(chain.slice(0, 298))).toThrow()
    expect(() => validateTestOwnerReorderReviewedMigrations(chain.slice(0, 299))).toThrow()
    expect(() => validateTestOwnerReorderReviewedMigrations(chain)).not.toThrow()
    for (const index of [297, 298, 299, 300]) {
      const changed = chain.map(entry => ({...entry})); changed[index].sql += '\n'; changed[index].sha256 = hash(changed[index].sql)
      expect(() => validateTestOwnerReorderReviewedMigrations(changed)).toThrow()
    }
    const sql = 'select 1;'
    expect(() => validateTestOwnerReorderReviewedMigrations([...chain, {name:'302_unknown.sql',sql,sha256:hash(sql)}])).toThrow()
    expect(() => validateTestMemberListReviewedMigrations(chain.slice(0, 298))).toThrow()
    expect(() => validateTestMemberListReviewedMigrations(chain.slice(0, 299))).toThrow()
    expect(() => validateTestMemberListReviewedMigrations(chain)).not.toThrow()
    for (const index of [297, 298, 299, 300]) {
      const changed = chain.map(entry => ({...entry})); changed[index].sql += '\n'; changed[index].sha256 = hash(changed[index].sql)
      expect(() => validateTestMemberListReviewedMigrations(changed)).toThrow()
    }
    expect(() => validateTestMemberListReviewedMigrations([...chain, {name:'302_unknown.sql',sql,sha256:hash(sql)}])).toThrow()
  })

  it('rejects missing, reordered and unknown tails', () => {
    expect(() => validateLifecycleServicesReviewedMigrations([...chain.slice(0, 297), chain[298]])).toThrow()
    expect(() => validateLifecycleServicesReviewedMigrations([...chain.slice(0, 297), chain[298], chain[297]])).toThrow()
    const sql = 'select 1;'
    expect(() => validateLifecycleServicesReviewedMigrations([...chain, { name: '302_unknown.sql', sql, sha256: hash(sql) }])).toThrow()
  })
})

describe('Billing and Test 302–368 disposable replay source profile', () => {
  const chain = loadAssignmentListReviewedMigrations(process.cwd())
  const hash = (sql: string) => createHash('sha256').update(sql).digest('hex')

  it('accepts the exact complete billing suffix for disposable replay only', () => {
    expect(chain).toHaveLength(368)
    expect(chain[359]).toMatchObject({ name: '360_teacher_today_timetables.sql', sha256: '3789a6b5fc023d13c7fa2ea5b4a3fa5e152484192274cf88b76e74875ae783fe' })
    expect(chain[360]).toMatchObject({ name: '361_teacher_today_lesson.sql', sha256: 'b769ed9efd45f33ff7e39f95493982c15734d96936ebaa2aee37e91c7043b1e1' })
    expect(chain[361]).toMatchObject({ name: '362_teacher_week_lesson.sql', sha256: '2668da74e4bc7456d86cb11c6c463214d1403a980152d458dd6d69b6c915b2c5' })
    expect(chain[362]).toMatchObject({ name: '363_teacher_follow_up.sql', sha256: '6b95ff425154bd987960aee8db561e5f4f0cda1ef4f33538ee237ab87a7a8f3b' })
    expect(chain[363]).toMatchObject({ name: '364_lesson_revision_guard.sql', sha256: 'b4088571d44354d1757e539dd0a87df18a478b7181700282949c29553d8a755d' })
    expect(chain[364]).toMatchObject({ name: '365_paper_usage_windows.sql', sha256: '3efcfc7d9549a867948cf57da67fb2c9719a4b7f507f40f769680f2c3e0da837' })
    expect(chain[365]).toMatchObject({ name: '366_reviewed_assignment_return.sql', sha256: 'd50ae98dbd215abdff26006c362085f081ee90c7a091d6318bee0a4253159f35' })
    expect(chain[366]).toMatchObject({ name: '367_shared_assignment_edits.sql', sha256: '456f529c111f9cfeed3f23b5c436845b93979b2ac0c2b2aca5dfaecce7fdf6c5' })
    expect(chain[367]).toMatchObject({ name: '368_nightly_summary_claims.sql', sha256: '63924bcc902601d32e368f0fdc5680b0138bd408524d8565bbdf129e53871e5a' })
    expect(() => validateDisposableBillingReplayMigrations(chain)).not.toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.slice(0, 301))).not.toThrow()
    for (const count of [303, 304, 307, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368]) {
      expect(() => validateDisposableBillingReplayMigrations(chain.slice(0, count))).not.toThrow()
    }
    expect(() => validateLifecycleServicesReviewedMigrations(chain)).toThrow()
  })

  it.each([302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368])('rejects self-hashed changes to migration %i', version => {
    const changed = chain.map(migration => ({ ...migration }))
    changed[version - 1].sql += '\n-- source substitution'
    changed[version - 1].sha256 = hash(changed[version - 1].sql)
    expect(() => validateDisposableBillingReplayMigrations(changed)).toThrow()
  })

  it.each([305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368])('rejects renamed migration %i', version => {
    const changed = chain.map(migration => ({ ...migration }))
    changed[version - 1].name = `${version}_unreviewed.sql`
    expect(() => validateDisposableBillingReplayMigrations(changed)).toThrow()
  })

  it('rejects a missing 360, 361, 362, 363, 364, 365, 366 or 367 within the 368 inventory', () => {
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 359))).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 360))).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 361))).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 362))).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 363))).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 364))).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 365))).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(chain.filter((_, index) => index !== 366))).toThrow()
  })

  it('rejects a partial suffix and a contiguous unknown successor', () => {
    for (const count of [302, 305, 306, 308, 309]) expect(() => validateDisposableBillingReplayMigrations(chain.slice(0, count))).toThrow()
    const sql = 'select 1;'
    expect(() => validateDisposableBillingReplayMigrations([...chain, { name: '369_unknown.sql', sql, sha256: hash(sql) }])).toThrow()
    expect(() => validateDisposableBillingReplayMigrations(loadAssignmentListReviewedMigrations(process.cwd()))).not.toThrow()
  })
})
