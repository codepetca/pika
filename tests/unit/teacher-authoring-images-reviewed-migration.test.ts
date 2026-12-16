import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadAssignmentListReviewedMigrations } from '../../scripts/contextual-assignment-list-proof-platform'
import { validateLifecycleServicesReviewedMigrations } from '../../scripts/lifecycle-services-reviewed-migrations'
import { TEACHER_AUTHORING_IMAGES_REVIEWED_MIGRATION, validateTeacherAuthoringImagesReviewedMigration } from '../../scripts/teacher-authoring-images-reviewed-migration'
import { teacherAuthoringImageTriggerRowsSql, teacherAuthoringImagesCatalogSql, TEACHER_AUTHORING_IMAGE_TRIGGER_PAIRS,
  TEACHER_AUTHORING_IMAGE_ROUTINE_MD5, CLASSWORK_AUTHORING_IMAGE_SYNC_MD5 } from '../../scripts/teacher-authoring-images-proof-catalog'
import { classroomTestQuotaProofCatalog } from '../../scripts/classroom-test-quota-proof-catalog'

const sql = readFileSync(`supabase/migrations/${TEACHER_AUTHORING_IMAGES_REVIEWED_MIGRATION.name}`, 'utf8')
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

// Offline source checks only. No adapter, SQL engine, SDK or native runner is invoked.
describe('additive291 source and exact catalog admission', () => {
  it('binds final source bytes and every new routine body independently', () => {
    const migration = { name: TEACHER_AUTHORING_IMAGES_REVIEWED_MIGRATION.name, sql, sha256: sha256(sql) }
    expect(() => validateTeacherAuthoringImagesReviewedMigration(migration)).not.toThrow()
    for (const [name, digest] of Object.entries(TEACHER_AUTHORING_IMAGE_ROUTINE_MD5)) {
      const body = sql.match(new RegExp(`(?:create or replace|create) function public\\.${name}\\([\\s\\S]*?as \\$\\$([\\s\\S]*?)\\$\\$;`))?.[1]
      expect(body).toBeDefined()
      expect(createHash('md5').update(body!).digest('hex')).toBe(digest)
    }
  })

  it('binds the Classwork extension to the exact replacement source and a complete catalog', () => {
    const extension = readFileSync('supabase/migrations/355_classwork_authoring_drafts.sql', 'utf8')
    const body = extension.match(/create or replace function public\.sync_teacher_authoring_image_references\(\)[\s\S]*?as \$\$([\s\S]*?)\$\$;/)?.[1]
    expect(body).toBeDefined()
    expect(createHash('md5').update(body!).digest('hex')).toBe(CLASSWORK_AUTHORING_IMAGE_SYNC_MD5)
    expect(createHash('md5').update(body! + ' ').digest('hex')).not.toBe(CLASSWORK_AUTHORING_IMAGE_SYNC_MD5)
    const guards = teacherAuthoringImagesCatalogSql(process.cwd())
    expect(guards).toContain("case when pg_catalog.to_regclass('private.classwork_authoring_drafts') is null then")
    expect(guards).toContain(TEACHER_AUTHORING_IMAGE_ROUTINE_MD5.sync_teacher_authoring_image_references)
    expect(guards).toContain(CLASSWORK_AUTHORING_IMAGE_SYNC_MD5)
    expect(guards).toContain("''test_ai_grading_run_items'',''classwork_authoring_drafts'']'")
    expect(guards).toContain('Partial Classwork authoring image catalog differs')
    expect(guards).toContain('Classwork authoring image capability differs')
    expect(guards).toContain("t.tgname='classwork_authoring_drafts_image_references'")
    expect(guards).toContain("t.tgtype=29 and t.tgenabled='O' and not t.tgdeferrable")
    expect(guards).toContain("a.grantee<>c.relowner")
  })

  it('keeps historical source prefixes and rejects unknown297 and unknown298 tails', () => {
    const migrations = loadAssignmentListReviewedMigrations(process.cwd()).slice(0, 297)
    expect(migrations).toHaveLength(297)
    for (const count of [281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295]) {
      expect(() => validateLifecycleServicesReviewedMigrations(migrations.slice(0, count))).not.toThrow()
    }
    expect(() => validateLifecycleServicesReviewedMigrations(migrations)).not.toThrow()
    expect(() => validateLifecycleServicesReviewedMigrations([...migrations.slice(0,296), { name: '297_unknown.sql', sql: 'select 1;', sha256: sha256('select 1;') }])).toThrow()
    expect(() => validateLifecycleServicesReviewedMigrations([...migrations, { name: '298_unknown.sql', sql: 'select 1;', sha256: sha256('select 1;') }])).toThrow()
    const changed = migrations.map((entry) => ({ ...entry }))
    changed[290].sql += '\n'
    changed[290].sha256 = sha256(changed[290].sql)
    expect(() => classroomTestQuotaProofCatalog(['public.tests'], changed)).toThrow()
  })

  it('adds only named291 triggers when the ledger exists and preserves empty historical admission', () => {
    expect(TEACHER_AUTHORING_IMAGE_TRIGGER_PAIRS).toHaveLength(7)
    const rows = teacherAuthoringImageTriggerRowsSql(['tests', 'assessment_drafts'], true)
    expect(rows).toContain("'tests'::text,'tests_authoring_image_references'::text,'public'::text,'sync_teacher_authoring_image_references'::text,29")
    expect(rows).toContain("'assessment_drafts'::text,'assessment_drafts_authoring_image_references'::text")
    expect(rows.match(/where pg_catalog.to_regclass\('public.teacher_authoring_image_references'\) is not null/g)).toHaveLength(2)
    const guards = teacherAuthoringImagesCatalogSql(process.cwd())
    for (const token of ['Partial authoring291 catalog differs', 'Authoring291 reference ledger capability differs',
      'Authoring291 trigger routine capability differs', 'Authoring291 liveness routine differs',
      "t.tgtype<>29", "t.tgattr::text<>''", 't.tgqual is not null', 't.tgnargs<>0',
      't.tgdeferrable and t.tginitdeferred', "a.privilege_type<>'SELECT'", 'pg_catalog.md5(authoring_proc.prosrc)',
      "array['search_path=\"\"']::text[]", "'removed_teacher_authoring_image_cleanup'"]) expect(guards).toContain(token)
  })

  it('pins scan-aware storage liveness and its service-only execution to the reviewed schema', () => {
    const scanSql = readFileSync('supabase/migrations/340_paper_scan_intake.sql', 'utf8')
    const body = scanSql.match(/create or replace function public\.managed_storage_object_is_referenced\([\s\S]*?as \$\$([\s\S]*?)\$\$;/)?.[1]
    expect(body).toBeDefined()
    const digest = createHash('md5').update(body!).digest('hex')
    const current = teacherAuthoringImagesCatalogSql(process.cwd())
    expect(current).toContain(digest)
    expect(current).toContain('prosecdef is distinct from true')
    expect(current).toContain("has_function_privilege('service_role',authoring_proc.oid,'EXECUTE')")
    expect(current).toContain("acl.grantee<>'service_role'::regrole or acl.is_grantable")
    const historical = teacherAuthoringImagesCatalogSql('tests/fixtures')
    expect(historical).toContain(TEACHER_AUTHORING_IMAGE_ROUTINE_MD5.managed_storage_object_is_referenced)
    expect(historical).toContain('prosecdef is distinct from false')
    expect(historical).not.toContain(digest)
  })

  it.each(['owner-create', 'publication', 'pristine-discard', 'reorder'])('extends %s without filtering historical trigger closures', (owner) => {
    const source = readFileSync(`scripts/contextual-test-${owner}-db-contracts.ts`, 'utf8')
    expect(source).toContain('teacherAuthoringImagesCatalogSql(repository)')
    expect(source).toContain('teacherAuthoringImageTriggerRowsSql(')
    expect(source).toContain('except (')
    expect(source).toContain('not t.tgisinternal')
    expect(source).not.toMatch(/tgname\s*(?:<>|not in).*authoring/i)
  })
})
