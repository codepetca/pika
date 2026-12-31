import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REPOLIGHT_REPORT_SERVICE_REVIEWED_MIGRATION } from '../../scripts/repolight-report-service-reviewed-migration'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const runner = readFileSync('scripts/check-classroom-home-visibility-database.sh', 'utf8')
const contention = readFileSync('scripts/check-classroom-home-visibility-contention.mjs', 'utf8')
const admissionContention = readFileSync('scripts/check-classroom-admission-registry-contention.mjs', 'utf8')
const recovery = readFileSync('scripts/check-classroom-home-recovery-database.sql', 'utf8')

function runManifest(repository = process.cwd()) {
  const code = runner.match(/manifest\(\) \{\n  node - "\$root" <<'NODE'\n([\s\S]*?)\nNODE\n\}/)?.[1]
  expect(code, 'exercise the exact embedded manifest before any Docker activity').toBeDefined()
  return spawnSync(process.execPath, ['-', repository], { input: code, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } })
}

describe('isolated home visibility proof runner source contracts', () => {
  it.each([
    ['public.ecr.aws/supabase/postgres:17.6.1.044', true],
    ['ghcr.io/supabase/postgres:17.6.1.044', true],
    ['public.ecr.aws/supabase/postgres:17.6.1.132', true],
    ['ghcr.io/supabase/postgres:17.6.1.132', true],
    ['ghcr.io/supabase/postgres:17.6.1.133', false],
    ['ghcr.io/supabase/postgres:17.6.1.132-extra', false],
    ['ghcr.io/supabase/postgres:latest', false],
    ['docker.io/supabase/postgres:17.6.1.132', false],
    ['unreviewed.example/supabase/postgres:17.6.1.132', false],
    ['ghcr.io/other/postgres:17.6.1.132', false],
    ['', false],
  ] as const)('executes the actual pinned source-image guard for %j', (sourceImage, accepted) => {
    const guard = runner.match(/^case "\$source_image" in\n[\s\S]*?^esac$/m)?.[0]
    expect(guard).toBeDefined()
    const result = spawnSync('/bin/bash', ['-c', `set -euo pipefail\n${guard}`], {
      encoding: 'utf8', env: { ...process.env, BASH_ENV: '', source_image: sourceImage },
    })
    expect(result.status === 0).toBe(accepted)
  })

  it.each([['233', false], ['234', true], ['292', true], ['293', true], ['294', true], ['295', true], ['296', true], ['297', true], ['298', true], ['299', true], ['300', true], ['301', true], ['302', true], ['303', true], ['304', true], ['305', true], ['306', true], ['307', true], ['308', true], ['309', true], ['310', true], ['311', true], ['312', true], ['313', true], ['314', true], ['315', true], ['316', true], ['317', true], ['318', true], ['319', true], ['320', true], ['321', true], ['322', true], ['323', true], ['324', true], ['325', true], ['326', true], ['327', true], ['328', true], ['329', true], ['330', true], ['331', true], ['332', true], ['333', true], ['334', true], ['335', true], ['336', true], ['337', true], ['338', true], ['339', true], ['340', true], ['341', true], ['342', true], ['343', true], ['344', true], ['345', true], ['346', true], ['347', true], ['348', true], ['349', true], ['350', true], ['351', true], ['352', true], ['353', true], ['354', true], ['355', true], ['356', true], ['357', true], ['358', true], ['359', true], ['360', true], ['361', true], ['362', true], ['363', true], ['364', true], ['365', true], ['366', true], ['367', true], ['368', true], ['369', false], ['0293', false], ['293+0', false]] as const)('executes the closed source-version guard for %s', (version, accepted) => {
    const start = runner.indexOf('[[ "$source_version" =~')
    const end = runner.indexOf('registry=', start)
    expect(start).toBeGreaterThan(-1); expect(end).toBeGreaterThan(start)
    const result = spawnSync('/bin/bash', ['-c', `set -euo pipefail\n${runner.slice(start, end)}`], { encoding: 'utf8', env: { ...process.env, BASH_ENV: '', source_version: version } })
    expect(result.status === 0).toBe(accepted)
  })

  it('executes the complete current 368 manifest and seals the exact reviewed extension', () => {
    const result = runManifest()
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim().split('\n')).toHaveLength(403)
    expect(result.stdout).toContain(`${REPOLIGHT_REPORT_SERVICE_REVIEWED_MIGRATION.sha256}  supabase/migrations/${REPOLIGHT_REPORT_SERVICE_REVIEWED_MIGRATION.name}`)
    expect(result.stdout).toContain('3789a6b5fc023d13c7fa2ea5b4a3fa5e152484192274cf88b76e74875ae783fe  supabase/migrations/360_teacher_today_timetables.sql')
    expect(result.stdout).toContain('b769ed9efd45f33ff7e39f95493982c15734d96936ebaa2aee37e91c7043b1e1  supabase/migrations/361_teacher_today_lesson.sql')
    expect(result.stdout).toContain('2668da74e4bc7456d86cb11c6c463214d1403a980152d458dd6d69b6c915b2c5  supabase/migrations/362_teacher_week_lesson.sql')
    expect(result.stdout).toContain('6b95ff425154bd987960aee8db561e5f4f0cda1ef4f33538ee237ab87a7a8f3b  supabase/migrations/363_teacher_follow_up.sql')
    expect(result.stdout).toContain('b4088571d44354d1757e539dd0a87df18a478b7181700282949c29553d8a755d  supabase/migrations/364_lesson_revision_guard.sql')
    expect(result.stdout).toContain('3efcfc7d9549a867948cf57da67fb2c9719a4b7f507f40f769680f2c3e0da837  supabase/migrations/365_paper_usage_windows.sql')
    expect(result.stdout).toContain('d50ae98dbd215abdff26006c362085f081ee90c7a091d6318bee0a4253159f35  supabase/migrations/366_reviewed_assignment_return.sql')
    expect(result.stdout).toContain('456f529c111f9cfeed3f23b5c436845b93979b2ac0c2b2aca5dfaecce7fdf6c5  supabase/migrations/367_shared_assignment_edits.sql')
    expect(result.stdout).toContain('63924bcc902601d32e368f0fdc5680b0138bd408524d8565bbdf129e53871e5a  supabase/migrations/368_nightly_summary_claims.sql')
  })

  it.each(['tampered293', 'renamed293', 'renamed294', 'renamed295', 'tampered296', 'renamed296', 'missing296', 'tampered297', 'renamed297', 'missing297', 'tampered298', 'renamed298', 'tampered299', 'renamed299', 'tampered300', 'tampered301', 'renamed301', 'tampered302', 'tampered303', 'tampered304', 'renamed302', 'renamed303', 'renamed304', 'missing302', 'partial302', 'tampered305', 'tampered306', 'tampered307', 'renamed305', 'renamed306', 'renamed307', 'partial305', 'partial306', 'partial308', 'partial309', 'tampered308', 'tampered309', 'tampered310', 'renamed310', 'unknown333', 'unknown338', 'historical332', 'historical333', 'historical334', 'tampered333', 'renamed333', 'missing333', 'tampered334', 'renamed334', 'missing334', 'tampered335', 'renamed335', 'missing335', 'tampered336', 'renamed336', 'tampered337', 'renamed337', 'tampered338', 'renamed338', 'tampered339', 'renamed339', 'tampered340', 'renamed340', 'tampered341', 'renamed341', 'tampered342', 'renamed342', 'tampered343', 'renamed343', 'tampered344', 'renamed344', 'tampered345', 'renamed345', 'tampered346', 'renamed346', 'tampered347', 'renamed347', 'tampered348', 'renamed348', 'tampered349', 'renamed349', 'tampered350', 'renamed350', 'tampered351', 'renamed351', 'tampered352', 'renamed352', 'tampered353', 'renamed353', 'tampered354', 'renamed354', 'tampered355', 'renamed355', 'tampered356', 'renamed356', 'tampered357', 'renamed357', 'tampered358', 'renamed358', 'tampered359', 'renamed359', 'missing359', 'tampered360', 'renamed360', 'missing360', 'tampered361', 'renamed361', 'missing361', 'tampered362', 'renamed362', 'tampered363', 'renamed363', 'missing362', 'tampered364', 'renamed364', 'tampered365', 'renamed365', 'tampered366', 'renamed366', 'missing364', 'missing363', 'historical363', 'historical362', 'historical361', 'historical360', 'historical359', 'historical339', 'historical340', 'historical341', 'historical342', 'historical343', 'historical344', 'historical345', 'historical346', 'historical347', 'historical348', 'historical349', 'historical350', 'historical351', 'historical352', 'historical353', 'historical354', 'historical355', 'historical356', 'historical357', 'historical358', 'unknown369', 'historical337', 'tampered332', 'renamed332', 'historical331', 'tampered331', 'renamed331', 'historical330', 'tampered330', 'renamed330', 'historical329', 'tampered329', 'renamed329', 'tampered328', 'renamed328', 'historical327', 'tampered327', 'renamed327', 'historical326', 'tampered326', 'renamed326', 'tampered325', 'renamed325', 'tampered324', 'renamed324', 'tampered323', 'renamed323', 'tampered322', 'renamed322', 'tampered321', 'renamed321', 'tampered320', 'renamed320', 'historical320', 'historical319', 'tampered319', 'renamed319', 'tampered318', 'renamed318', 'tampered317', 'renamed317', 'historical318', 'historical317', 'historical316', 'tampered316', 'renamed316', 'tampered315', 'renamed315', 'historical315', 'historical314', 'tampered314', 'renamed314', 'tamperedPaymentSeal', 'historical313', 'tampered313', 'renamed313', 'tamperedTrialSeal', 'historical312', 'tampered311', 'tampered312', 'renamed311', 'renamed312', 'missing311', 'tamperedReleaseSeal', 'historical310', 'historical311', 'tamperedCutoffSeal', 'unknown308', 'historical303', 'historical301', 'historical300', 'missing300', 'partial298', 'partial299', 'historical297', 'unknown301', 'historicalDirtyTree', 'tampered294', 'tampered295', 'tamperedAdmissionProof', 'tamperedBuilder', 'tamperedBillingSeal'] as const)('executes manifest compatibility rules for %s', defect => {
    const repository = mkdtempSync(join(tmpdir(), 'pika-home-reviewed-profile-'))
    try {
      mkdirSync(join(repository, 'supabase')); mkdirSync(join(repository, 'scripts'))
      const migrations = join(repository, 'supabase/migrations')
      cpSync('supabase/migrations', migrations, { recursive: true })
      for (const proof of ['disposable-billing-replay-tail.json', 'disposable-classroom-cutoff-replay-tail.json', 'disposable-assignment-release-replay-tail.json', 'disposable-live-trial-replay-tail.json', 'disposable-live-payment-replay-tail.json', 'check-classroom-home-visibility-database.sql', 'check-classroom-home-recovery-database.sql', 'check-classroom-home-visibility-contention.mjs', 'check-classroom-admission-registry-database.sql', 'check-classroom-admission-registry-contention.mjs', 'check-classroom-public-auto-admission.sql', 'check-classroom-public-auto-admission-native-catalog.sql', 'check-classroom-admission-account-deletion.sql', 'check-paper-scan-intake.sql', 'check-paper-test-submissions.sql', 'check-paper-test-unsubmit.sql', 'check-paper-scan-page-index.sql', 'check-paper-scan-departed-student.sql', 'check-teacher-assignment-list-summary.sql', 'check-student-test-list-summary.sql', 'check-teacher-test-list-summary.sql', 'check-student-assignment-list-reads.sql', 'check-teacher-assignment-list-progress.sql', 'check-calendar-moves.sql', 'check-teacher-today-timetables.sql', 'check-teacher-today-lesson.sql', 'check-teacher-week-lesson.sql', 'check-teacher-follow-up.sql', 'check-lesson-revision-guard.sql', 'check-paper-usage-windows.sql', 'check-reviewed-assignment-return-database.sql', 'check-shared-assignment-edits.sql', 'check-nightly-summary-guard.sql', 'check-classroom-home-visibility-database.sh']) cpSync(join('scripts', proof), join(repository, 'scripts', proof))
      mkdirSync(join(repository, 'src/lib/server'), { recursive: true })
      cpSync('src/lib/server/classroom-admission-manifest.ts', join(repository, 'src/lib/server/classroom-admission-manifest.ts'))
      const before = runManifest(repository)
      const reviewed = join(migrations, REPOLIGHT_REPORT_SERVICE_REVIEWED_MIGRATION.name)
      if (defect === 'tampered293') appendFileSync(reviewed, '\n-- unreviewed source substitution\n')
      if (defect === 'renamed293') renameSync(reviewed, join(migrations, '293_unreviewed.sql'))
      if (defect === 'renamed294') renameSync(join(migrations, '294_classroom_experience_admission_registry.sql'), join(migrations, '294_unreviewed.sql'))
      if (defect === 'renamed295') renameSync(join(migrations, '295_independent_calendar_post_dates.sql'), join(migrations, '295_unreviewed.sql'))
      if (defect === 'tampered296') appendFileSync(join(migrations, '296_attendance_named_schedules.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed296') renameSync(join(migrations, '296_attendance_named_schedules.sql'), join(migrations, '296_unreviewed.sql'))
      if (defect === 'missing296') rmSync(join(migrations, '296_attendance_named_schedules.sql'))
      if (defect === 'tampered297') appendFileSync(join(migrations, '297_classroom_public_auto_admission.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed297') renameSync(join(migrations, '297_classroom_public_auto_admission.sql'), join(migrations, '297_unreviewed.sql'))
      if (defect === 'missing297') rmSync(join(migrations, '297_classroom_public_auto_admission.sql'))
      if (defect === 'tampered298') appendFileSync(join(migrations, '298_repolight_analysis_access.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed298') renameSync(join(migrations, '298_repolight_analysis_access.sql'), join(migrations, '298_unreviewed.sql'))
      if (defect === 'tampered299') appendFileSync(join(migrations, '299_repolight_managed_registry.sql'), '\n-- unreviewed\n')
      if (defect === 'tampered300') appendFileSync(join(migrations, '300_repolight_provision_outbox.sql'), '\n-- unreviewed\n')
      if (defect === 'tampered301') appendFileSync(join(migrations, '301_repolight_universal_tier_benefit.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed301') renameSync(join(migrations, '301_repolight_universal_tier_benefit.sql'), join(migrations, '301_unreviewed.sql'))
      if (/^(?:tampered|renamed|missing)(?:30[23456789]|31[0-9]|32[0-9]|33[0-9]|34[0-9]|35[0-9]|36[0123456])$/.test(defect)) {
        const version = defect.slice(-3)
        const file = readdirSync(migrations).find(name => name.startsWith(`${version}_`))!
        if (defect.startsWith('tampered')) appendFileSync(join(migrations, file), '\n-- unreviewed billing bytes\n')
        if (defect.startsWith('renamed')) renameSync(join(migrations, file), join(migrations, `${version}_unreviewed.sql`))
        if (defect.startsWith('missing')) rmSync(join(migrations, file))
      }
      if (defect === 'unknown369') writeFileSync(join(migrations, '369_unreviewed.sql'), 'select 1;\n')
      if (defect === 'unknown338') writeFileSync(join(migrations, '338_unreviewed.sql'), 'select 1;\n')
      if (defect === 'unknown333') writeFileSync(join(migrations, '333_unreviewed.sql'), 'select 1;\n')
      if (defect === 'tamperedPaymentSeal') appendFileSync(join(repository, 'scripts/disposable-live-payment-replay-tail.json'), ' ')
      if (defect === 'tamperedTrialSeal') appendFileSync(join(repository, 'scripts/disposable-live-trial-replay-tail.json'), ' ')
      if (defect === 'tamperedReleaseSeal') appendFileSync(join(repository, 'scripts/disposable-assignment-release-replay-tail.json'), ' ')
      if (defect === 'tamperedCutoffSeal') appendFileSync(join(repository, 'scripts/disposable-classroom-cutoff-replay-tail.json'), ' ')
      if (defect === 'unknown308') writeFileSync(join(migrations, '308_unreviewed.sql'), 'select 1;\n')
      if (/^(?:historical|partial)\d{3}$/.test(defect)) {
        const keep = Number(defect.slice(-3))
        for (const name of readdirSync(migrations)) if (Number(name.slice(0, 3)) > keep) rmSync(join(migrations, name))
      }
      if (defect === 'renamed299') renameSync(join(migrations, '299_repolight_managed_registry.sql'), join(migrations, '299_unreviewed.sql'))
      if (defect === 'missing300') rmSync(join(migrations, '300_repolight_provision_outbox.sql'))
      if (defect === 'unknown301') writeFileSync(join(migrations, '301_unreviewed.sql'), 'select 1;\n')
      if (defect === 'tampered295') appendFileSync(join(migrations, '295_independent_calendar_post_dates.sql'), '\n-- unreviewed calendar bytes\n')
      if (defect === 'tampered294') appendFileSync(join(migrations, '294_classroom_experience_admission_registry.sql'), '\n-- actual dirty-tree migration bytes\n')
      if (defect === 'tamperedAdmissionProof') appendFileSync(join(repository, 'scripts/check-classroom-admission-registry-contention.mjs'), '\n// actual dirty-tree proof bytes\n')
      if (defect === 'tamperedBillingSeal') appendFileSync(join(repository, 'scripts/disposable-billing-replay-tail.json'), ' ')
      if (defect === 'tamperedBuilder') appendFileSync(join(repository, 'src/lib/server/classroom-admission-manifest.ts'), '\n// actual dirty-tree builder bytes\n')
      if (defect === 'historicalDirtyTree') appendFileSync(join(migrations, readdirSync(migrations).find(name => name.startsWith('001_'))!), '\n-- historical dirty-tree manifest remains supported\n')
      const result = runManifest(repository)
      // Complete historical prefixes remain valid.
      if (['historical363', 'historical362', 'historical361', 'historical339', 'historical340', 'historical341', 'historical342', 'historical343', 'historical344', 'historical345', 'historical346', 'historical347', 'historical348', 'historical349', 'historical350', 'historical351', 'historical352', 'historical353', 'historical354', 'historical355', 'historical356', 'historical357', 'historical358', 'historical359', 'historical360', 'historical337', 'historical332', 'historical333', 'historical334', 'historical331', 'historical330', 'historical329', 'historical327', 'historical326', 'historical320', 'historical319', 'historical318', 'historical317', 'historical316', 'historical315', 'historical314', 'historical313', 'historical297', 'historical300', 'historical301', 'historical303', 'historical310', 'historical311', 'historical312', 'historicalDirtyTree', 'tamperedAdmissionProof', 'tamperedBuilder'].includes(defect)) {
        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).not.toBe(before.stdout)
      }
      else { expect(result.status).not.toBe(0); expect(result.stderr).toContain('AssertionError') }
    } finally { rmSync(repository, { recursive: true, force: true }) }
  })

  it('runs the sealed owner assignment summary proof with migration 347', () => {
    expect(runner).toContain(`...(paths.length >= 347 ? ['scripts/check-teacher-assignment-list-summary.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/347_teacher_assignment_list_summary.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-assignment-list-summary.sql"')
  })

  it('runs the sealed student Test list summary proof with migration 350', () => {
    expect(runner).toContain(`...(paths.length >= 350 ? ['scripts/check-student-test-list-summary.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/350_student_test_list_summary.sql" ]]; then\n  if ! sql < "$root/scripts/check-student-test-list-summary.sql"')
  })

  it('runs the sealed teacher Test list summary proof with migration 351', () => {
    expect(runner).toContain(`...(paths.length >= 351 ? ['scripts/check-teacher-test-list-summary.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/351_teacher_test_list_summary.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-test-list-summary.sql"')
  })

  it('runs the sealed teacher assignment progress proof with migration 358', () => {
    expect(runner).toContain(`...(paths.length >= 358 ? ['scripts/check-teacher-assignment-list-progress.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/358_teacher_assignment_list_progress.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-assignment-list-progress.sql"')
  })

  it('runs the sealed Calendar moves proof with migration 359', () => {
    expect(runner).toContain(`...(paths.length >= 359 ? ['scripts/check-calendar-moves.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/359_calendar_moves.sql" ]]; then\n  if ! sql < "$root/scripts/check-calendar-moves.sql"')
  })

  it('includes the paper usage contract only for the reviewed 365 profile', () => {
    expect(runner).toContain(`...(paths.length >= 365 ? ['scripts/check-paper-usage-windows.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/365_paper_usage_windows.sql" ]]; then\n  if ! sql < "$root/scripts/check-paper-usage-windows.sql"')
  })

  it('includes the shared assignment edits contract only for the reviewed 367 profile', () => {
    expect(runner).toContain(`...(paths.length >= 367 ? ['scripts/check-shared-assignment-edits.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/367_shared_assignment_edits.sql" ]]; then\n  if ! sql < "$root/scripts/check-shared-assignment-edits.sql"')
  })

  it('includes the nightly summary guard contract only for the reviewed 368 profile', () => {
    expect(runner).toContain(`...(paths.length >= 368 ? ['scripts/check-nightly-summary-guard.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/368_nightly_summary_claims.sql" ]]; then\n  if ! sql < "$root/scripts/check-nightly-summary-guard.sql"')
  })

  it('seals the rollback-only Follow up checks only with migration 363', () => {
    expect(runner).toContain(`...(paths.length >= 363 ? ['scripts/check-teacher-follow-up.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/363_teacher_follow_up.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-follow-up.sql"')
  })

  it('seals the rollback-only lesson revision checks only with migration 364', () => {
    expect(runner).toContain(`...(paths.length >= 364 ? ['scripts/check-lesson-revision-guard.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/364_lesson_revision_guard.sql" ]]; then\n  if ! sql < "$root/scripts/check-lesson-revision-guard.sql"')
  })

  it('runs the sealed teacher Today timetables proof with migration 360 after Calendar moves', () => {
    const calendar = `...(paths.length >= 359 ? ['scripts/check-calendar-moves.sql'] : [])`
    const today = `...(paths.length >= 360 ? ['scripts/check-teacher-today-timetables.sql'] : [])`
    expect(runner).toContain(today)
    expect(runner.indexOf(today)).toBeGreaterThan(runner.indexOf(calendar))
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/360_teacher_today_timetables.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-today-timetables.sql"')
  })

  it('runs the sealed teacher Today lesson proof with migration 361 after timetables', () => {
    const timetable = `...(paths.length >= 360 ? ['scripts/check-teacher-today-timetables.sql'] : [])`
    const lesson = `...(paths.length >= 361 ? ['scripts/check-teacher-today-lesson.sql'] : [])`
    expect(runner).toContain(lesson)
    expect(runner.indexOf(lesson)).toBeGreaterThan(runner.indexOf(timetable))
    const timetableSql = 'if [[ -f "$root/supabase/migrations/360_teacher_today_timetables.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-today-timetables.sql"'
    const lessonSql = 'if [[ -f "$root/supabase/migrations/361_teacher_today_lesson.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-today-lesson.sql"'
    expect(runner).toContain(lessonSql)
    expect(runner.indexOf(lessonSql)).toBeGreaterThan(runner.indexOf(timetableSql))
  })

  it('seals the teacher week lesson proof after the Today lesson proof', () => {
    const today = `...(paths.length >= 361 ? ['scripts/check-teacher-today-lesson.sql'] : [])`
    const week = `...(paths.length >= 362 ? ['scripts/check-teacher-week-lesson.sql'] : [])`
    expect(runner).toContain(week)
    expect(runner.indexOf(week)).toBeGreaterThan(runner.indexOf(today))
    const todaySql = 'if [[ -f "$root/supabase/migrations/361_teacher_today_lesson.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-today-lesson.sql"'
    const weekSql = 'if [[ -f "$root/supabase/migrations/362_teacher_week_lesson.sql" ]]; then\n  if ! sql < "$root/scripts/check-teacher-week-lesson.sql"'
    expect(runner).toContain(weekSql)
    expect(runner.indexOf(weekSql)).toBeGreaterThan(runner.indexOf(todaySql))
  })

  it('runs the sealed student assignment list proof with migration 357', () => {
    expect(runner).toContain(`...(paths.length >= 357 ? ['scripts/check-student-assignment-list-reads.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/357_student_assignment_list_reads.sql" ]]; then\n  if ! sql < "$root/scripts/check-student-assignment-list-reads.sql"')
  })

  it('invokes the sealed paper scan rollback contract only for replay340 and later', () => {
    expect(runner).toContain(`...(paths.length >= 340 ? ['scripts/check-paper-scan-intake.sql'] : [])`)
    expect(runner).toContain(`...(paths.length >= 342 ? ['scripts/check-paper-test-submissions.sql'] : [])`)
    expect(runner).toContain(`...(paths.length >= 343 ? ['scripts/check-paper-test-unsubmit.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/343_paper_test_unsubmit_guard.sql" ]]; then\n  if ! sql < "$root/scripts/check-paper-test-unsubmit.sql"')
    expect(runner).toContain(`...(paths.length >= 344 ? ['scripts/check-paper-scan-page-index.sql'] : [])`)
    expect(runner).toContain(`...(paths.length >= 345 ? ['scripts/check-paper-scan-departed-student.sql'] : [])`)
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/345_paper_scan_departed_student.sql" ]]; then\n  if ! sql < "$root/scripts/check-paper-scan-departed-student.sql"')
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/344_paper_scan_page_index.sql" ]]; then\n  if ! sql < "$root/scripts/check-paper-scan-page-index.sql"')
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/342_paper_test_submission_scan.sql" ]]; then\n  if ! sql < "$root/scripts/check-paper-test-submissions.sql"')
    expect(runner).toContain('if [[ -f "$root/supabase/migrations/340_paper_scan_intake.sql" ]]; then\n  if ! sql < "$root/scripts/check-paper-scan-intake.sql"')
  })

  it('binds the source extension to application-only migration bytes', () => {
    for (const file of readdirSync('supabase/migrations').filter(name => /^(298|299|30[0-9]|31[0-9]|32[0-9]|33[0-8])_/.test(name))) {
      const sql = readFileSync(join('supabase/migrations', file), 'utf8')
      expect(sql).not.toMatch(/\b(?:auth|storage)\s*\./i)
      expect(sql).not.toMatch(/\b(?:create|alter|drop)\s+schema\s+(?:auth|storage)\b/i)
    }
  })

  it.each([true, false])('retains exact cached-versus-running image identity checks: match=%s', matches => {
    const guard = runner.split('\n').find(line => line.startsWith('[[ "$(docker inspect "$source_id" --format \'{{.Image}}\')"'))
    expect(guard).toBeDefined()
    const result = spawnSync('/bin/bash', ['-c', `set -euo pipefail
docker() { printf '%s\\n' "$FIXTURE_RUNNING_IMAGE"; }
${guard}`], {
      encoding: 'utf8', env: { ...process.env, BASH_ENV: '', source_id: 'synthetic-source',
        image: `sha256:${'a'.repeat(64)}`, FIXTURE_RUNNING_IMAGE: `sha256:${(matches ? 'a' : 'b').repeat(64)}` },
    })
    expect(result.status === 0).toBe(matches)
  })

  it('resolves and freezes the exact project source with installed images, without pulling or shared migration writes', () => {
    for (const token of ['source_container=supabase_db_pika', 'source_id="$(docker inspect "$source_container" --format', '"$source_id" =~ ^[a-f0-9]{64}$', 'com.supabase.cli.project', 'docker port "$source_id" 5432/tcp', '*:54322', 'public.ecr.aws/supabase/postgres:17.6.1.044|ghcr.io/supabase/postgres:17.6.1.044', 'postgres-meta:v0.96.6', '--pull=never', '--network none', '--schema-only --no-owner --no-privileges', '--schema=public --schema=private --schema=auth --schema=storage']) {
      expect(runner).toContain(token)
    }
    expect(runner).not.toMatch(/source_id=[a-f0-9]{64}/)
    expect(runner).not.toMatch(/docker (?:pull|restart|stop)|supabase (?:db|migration)|pg_dump[^\n]*--data-only/)
    expect(runner).toContain('drop schema public cascade; drop schema private cascade; create schema public;')
  })

  it('validates a contiguous reviewed inventory and seals SQL/proof bytes before and after execution', () => {
    for (const token of ["assert([297, 300, 301, 303, 304, 307, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368].includes(paths.length)", "String(index + 1).padStart(3, '0')", "createHash('sha256')", 'source-manifest.sha256', 'replay-manifest.sha256', 'final-manifest.sha256', 'check-classroom-home-visibility-database.sql', 'check-classroom-home-recovery-database.sql', 'check-classroom-home-visibility-contention.mjs']) {
      expect(runner).toContain(token)
    }
    expect(runner).not.toContain('validateLifecycleServicesReviewedMigrations')
  })

  it('runs recovery contracts only through the same owned offline clone and retained evidence', () => {
    expect(runner).toContain('sql < "$root/scripts/check-classroom-home-recovery-database.sql" > "$scratch/recovery.log" 2>&1')
    expect(runner.indexOf("echo 'PASS isolated replay of the sealed migration inventory.'")).toBeLessThan(runner.indexOf('sql < "$root/scripts/check-classroom-home-recovery-database.sql"'))
    expect(runner.indexOf('sql < "$root/scripts/check-classroom-home-recovery-database.sql"')).toBeLessThan(runner.lastIndexOf('verify_source ||'))
    expect(runner).not.toMatch(/recovery.*(?:source_id|supabase_db_pika).*psql/)
  })

  it.each([
    ['ok\n{"version":1,"scope":"classroom-home-recovery-v1","outcome":"passed","stage":"rolled-back","nativeVerified":false}\n', true],
    ['', false],
    ['ok\n{}', false],
    ['ok\n{"version":1,"scope":"classroom-home-recovery-v1","outcome":"passed","stage":"rolled-back","nativeVerified":true}', false],
    ['WARNING unexpected\nok\n{}', false],
    ['x'.repeat(1025), false],
  ])('executes the closed recovery verdict parser: case %# accepted=%s', (output, accepted) => {
    const parser = runner.match(/node - "\$scratch\/recovery.log" <<'NODE'\n([\s\S]*?)\nNODE/)?.[1]
    expect(parser).toBeDefined()
    const execute = () => runInNewContext(parser!, {
      require: (name: string) => {
        if (name === 'node:assert/strict') return assert
        if (name === 'node:fs') return { readFileSync: () => Buffer.from(output) }
        throw new Error('Unexpected verdict parser dependency')
      }, process: { argv: ['node', '-', 'inert-fixture'] },
    })
    if (accepted) expect(execute).not.toThrow()
    else expect(execute).toThrow()
  })

  it('retains explicit real-role failure/restoration and complete graph rollback assertions', () => {
    // Source contracts only. Native execution, not these string checks, proves
    // PostgreSQL semantics and complete rollback behavior.
    for (const token of ["n.nspname in ('public','private')", "c.relkind in ('r','p')", 'pg_get_functiondef',
      'p.proacl::text', 'create_classroom_atomic_v1', 'set_effective_feature_entitlement_v1',
      'classroom_creation_entitlement_disabled', 'permission denied for function get_classroom_creation_access_v1',
      'revoke execute on function public.get_classroom_creation_access_v1(uuid,timestamptz) from service_role;',
      'grant execute on function public.get_classroom_creation_access_v1(uuid,timestamptz) to service_role;',
      'read_classroom_home_visibility_v1', 'Recovery fixture rollback did not restore original graph/catalog']) {
      expect(recovery).toContain(token)
    }
    expect(recovery).not.toMatch(/^commit\s*;/im)
    expect(recovery.indexOf('rollback;')).toBeLessThan(recovery.indexOf('do $rolled_back$'))
    expect(recovery).toContain('Recovery submitted-work sentinel')
  })

  it('seeds submitted work as the current assignment_docs JSONB document, not legacy plain text', () => {
    const content = recovery.match(/insert into public\.assignment_docs[\s\S]*?values\s*\n\s*\('[^']+','[^']+','[^']+','((?:''|[^'])*)'(?:\s*::jsonb)?,true,/)?.[1]
    expect(content).toBeDefined()
    expect(JSON.parse(content!.replaceAll("''", "'"))).toEqual({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Recovery submitted-work sentinel' }] },
    ] })
  })

  it('preserves source schemas/version/image and removes only owned exact clone identities on success and failure', () => {
    for (const token of ['verify_source', 'schema-after-normalized.sql', 'source_version', 'source_preserved', 'pika.home-visibility.owner', 'docker rm -fv "$expected"', 'trap cleanup EXIT', 'Private home visibility proof evidence:']) {
      expect(runner).toContain(token)
    }
    expect(runner).toContain('[[ -n "$expected"')
    expect(runner).toContain('Canonical source preservation unresolved')
  })

  it('compares generated types by default and only emits a private artifact in explicit generation mode', () => {
    for (const token of ['--generate-artifact-only', 'Generated types artifact: $scratch/normalized.ts', 'cmp -s "$scratch/normalized.ts" "$root/src/types/database.generated.ts"', 'read_classroom_home_visibility_v1:', 'set_classroom_home_visibility_v1:']) {
      expect(runner).toContain(token)
    }
    expect(runner).not.toMatch(/(?:cp|mv|tee).*database\.generated\.ts|>\s*"\$root\/src\/types\/database\.generated\.ts"/)
  })

  it('observes actual independent-session lock waits for removal/rejoin, ownership and archive mutations', () => {
    for (const token of ["'remove-rejoin'", "'owner'", "'archive'", "wait_event_type='Lock'", 'observed', 'Mutation crossed visibility transaction', 'No actual lock wait', "set lock_timeout='2s'", '30000', "assert.equal(target.HostConfig.NetworkMode, 'none')", "assert.equal(target.Config.Labels?.['pika.home-visibility.owner'], owner)"]) {
      expect(contention).toContain(token)
    }
  })

  it('runs admission rollback and committed contention on the same sealed clone before genuine metadata generation', () => {
    const fixture = 'sql < "$root/scripts/check-classroom-admission-registry-database.sql"'
    const contention = 'node --import tsx "$root/scripts/check-classroom-admission-registry-contention.mjs" --container-id "$clone_id" --owner "$owner"'
    expect(runner).toContain(fixture)
    expect(runner).toContain(contention)
    expect(runner.indexOf(fixture)).toBeLessThan(runner.indexOf(contention))
    expect(runner.indexOf(contention)).toBeLessThan(runner.indexOf('docker start -a "$meta_id"'))
    for (const token of ['admission-before-normalized.sql', 'admission-after-normalized.sql',
      'src/lib/server/classroom-admission-manifest.ts', 'scripts/check-classroom-home-visibility-database.sh',
      'read_classroom_experience_admission_v2:', 'commit_classroom_experience_admission_batch_v2:',
      'read_classroom_experience_admission_operation_v2:']) expect(runner).toContain(token)
  })

  it('loads and executes the actual TypeScript builder through the contention script module loader without Docker', () => {
    // Execute its real import/require header under the same node/tsx invocation,
    // stopping before the clone argument guard and every Docker operation.
    const imports = admissionContention.slice(0, admissionContention.indexOf('// This proof accepts'))
    expect(imports).toContain('createRequire(import.meta.url)')
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-'], {
      cwd: join(process.cwd(), 'scripts'), encoding: 'utf8', timeout: 5000,
      env: { ...process.env, NODE_OPTIONS: '' },
      input: `${imports}\nconst request = prepareClassroomAdmissionManifest({
        operationId: 'f294d000-0000-4000-8000-000000000001', expectedRevision: 1,
        kind: 'growth_on', userIds: [], excludedUserIds: [], approvalRef: 'fixture/module-interop',
      });
      assert.equal(request.p_kind, 'growth_on');
      assert.equal(request.p_manifest_sha256, createHash('sha256').update('classroom-admission-v2\\ngrowth_on\\n\\n--excluded--\\n').digest('hex'));
      console.log('actual TypeScript manifest import and digest PASS');`,
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe('actual TypeScript manifest import and digest PASS')
  })

  it.each(['valid', 'identity', 'owner', 'canonicalSource', 'network', 'portBinding', 'publishedPort', 'stopped'] as const)(
    'executes the actual admission contention clone guard for %s', defect => {
      const source = admissionContention.match(/function verifyTarget\(\) \{([\s\S]*?)\n\}\nverifyTarget\(\)/)?.[0]
      expect(source).toBeDefined()
      const containerId = 'a'.repeat(64)
      const owner = '123:fixture'
      const target = {
        Id: defect === 'identity' ? 'b'.repeat(64) : containerId,
        Config: { Labels: { 'pika.home-visibility.owner': defect === 'owner' ? '123:foreign' : owner,
          'com.supabase.cli.project': defect === 'canonicalSource' ? 'pika' : undefined } },
        HostConfig: { NetworkMode: defect === 'network' ? 'bridge' : 'none',
          PortBindings: defect === 'portBinding' ? { '5432/tcp': [{}] } : {} },
        NetworkSettings: { Ports: { '5432/tcp': defect === 'publishedPort' ? [{ HostPort: '54322' }] : null } },
        State: { Running: defect !== 'stopped' },
      }
      let calls = 0
      const execute = () => runInNewContext(source!, {
        assert, containerId, owner, deadline: Date.now() + 30_000, MAX_STREAM_BYTES: 262_144,
        remaining: () => 5000,
        execFileSync: (command: string, args: string[]) => {
          expect(command).toBe('docker'); expect(args).toEqual(['inspect', containerId]); calls++
          return JSON.stringify([target])
        },
      })
      if (defect === 'valid') expect(execute).not.toThrow()
      else expect(execute).toThrow()
      expect(calls).toBe(1)
    })

  it('keeps native admission evidence separate from source contracts and restores only its guarded fixture scope', () => {
    // These assertions exercise harness source safety. PostgreSQL replay is the
    // independent evidence for actual row locking and transactional behavior.
    for (const token of ['prepareClassroomAdmissionManifest', 'Actual offline TypeScript manifest must match PostgreSQL digest',
      'assert.notEqual(holderPid, waiterPid', "wait_event_type='Lock'", 'any(pg_blocking_pids(pid))',
      "'40001', 'classroom_admission_revision_conflict'", "'55000', 'classroom_admission_growth_stopped'",
      'assert.deepEqual(replay, first)', 'assert.deepEqual(await queryJson(waiter, unknown), reconciled)',
      'read_classroom_experience_admission_operation_v2', 'read_classroom_experience_admission_v2',
      'Admission cleanup found foreign state', 'disable trigger classroom_admission_policy_guard',
      'enable trigger classroom_admission_policy_guard', 'where operation_id=any(',
      'where user_id=any(', 'assert.equal(fingerprint(), before', 'closures.filter', 'new AggregateError',
      'MAX_STREAM_BYTES', '30_000', "set lock_timeout='2s'"]) expect(admissionContention).toContain(token)
    expect(admissionContention).not.toMatch(/^\s*truncate\s|disable trigger all|session_replication_role|shell:\s*true|docker[^\n]*(?:create|run|rm)/im)
    expect(admissionContention.indexOf('verifyTarget()\nconst sqlArgs')).toBeLessThan(admissionContention.indexOf("const holder = connection('holder')"))
    expect(admissionContention.lastIndexOf("console.log('PASS admission fixture cleanup:")).toBeGreaterThan(admissionContention.indexOf('if (errors.length) throw'))
  })
})
