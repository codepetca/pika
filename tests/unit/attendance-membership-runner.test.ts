import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const runner = (path = 'scripts/check-attendance-membership-adoption-database.sh') => readFileSync(path, 'utf8')

function resolveCachedMeta(registry: string, cachedRegistry = registry || 'public.ecr.aws', imageId = `sha256:${'a'.repeat(64)}`, inspectStatus = 0) {
  const definition = runner().match(/^resolve_attendance_meta_image\(\) \{\n[\s\S]*?^\}/m)?.[0]
  expect(definition, 'exercise the actual shell image resolver').toBeDefined()
  return spawnSync('/bin/bash', ['-c', `set -euo pipefail
docker() {
  printf 'docker:%s\\n' "$*" >&2
  [[ "$*" == "image inspect $FIXTURE_CACHED_IMAGE --format {{.Id}}" ]] || return 44
  [[ "$FIXTURE_INSPECT_STATUS" == 0 ]] || return "$FIXTURE_INSPECT_STATUS"
  printf '%s\\n' "$FIXTURE_IMAGE_ID"
}
${definition}
resolve_attendance_meta_image`], {
    encoding: 'utf8',
    env: { ...process.env, BASH_ENV: '', SUPABASE_INTERNAL_IMAGE_REGISTRY: registry,
      FIXTURE_CACHED_IMAGE: `${cachedRegistry}/supabase/postgres-meta:v0.96.6`,
      FIXTURE_IMAGE_ID: imageId, FIXTURE_INSPECT_STATUS: String(inspectStatus) },
  })
}

function sealedReplayPreflight(path: string, repository = process.cwd()) {
  const command = runner(path).match(/^pnpm --dir "\$root" exec tsx -e "([^"\n]+)"$/m)?.[1]
  expect(command, 'exercise the same preflight that runs before cloning').toBeDefined()
  return spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), ['-e', command!.replace('process.cwd()', 'process.env.FIXTURE_REPOSITORY ?? process.cwd()')], {
    encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '', FIXTURE_REPOSITORY: repository },
  })
}

describe('isolated attendance membership database proof', () => {
  it.each([
    ['233', false], ['234', true], ['243', true], ['285', true], ['286', true],
    ['287', true], ['288', true], ['289', true], ['290', true], ['291', true], ['292', true], ['293', true], ['294', true], ['295', true], ['296', true], ['297', true], ['298', true], ['299', true], ['300', true], ['301', true], ['302', true], ['303', true], ['304', true], ['305', true], ['306', true], ['307', true], ['308', true], ['309', true], ['310', true], ['311', true], ['312', true], ['313', true], ['314', true], ['315', true], ['316', true], ['317', true], ['318', true], ['319', true], ['320', true], ['321', true], ['322', true], ['323', true], ['324', true], ['325', true], ['326', true], ['327', true], ['328', true], ['329', true], ['330', true], ['331', true], ['332', true], ['333', true], ['334', true], ['335', true], ['336', true], ['337', true], ['338', true], ['339', true], ['340', true], ['341', true], ['342', true], ['343', true], ['344', true], ['345', true], ['346', true], ['347', true], ['348', true], ['349', true], ['350', true], ['351', true], ['352', true], ['353', true], ['354', true], ['355', true], ['356', true], ['357', true], ['358', true], ['359', true], ['360', true], ['361', true], ['362', true], ['363', true], ['364', true], ['365', true], ['366', true], ['367', true], ['368', true], ['369', false], ['0286', false], ['286+0', false],
  ] as const)('admits only reviewed source profiles, including the actual CI target: %s', (version, accepted) => {
    for (const path of ['scripts/check-attendance-membership-adoption-database.sh', 'scripts/check-material-post-date-database.sh']) {
      const source = runner(path)
      const start = source.indexOf('[[ "$source_version" =~')
      const end = source.indexOf('pnpm --dir "$root" exec tsx')
      expect(start).toBeGreaterThan(-1)
      expect(end).toBeGreaterThan(start)
      const result = spawnSync('/bin/bash', ['-c', `set -euo pipefail\n${source.slice(start, end)}`], {
        encoding: 'utf8', env: { ...process.env, BASH_ENV: '', source_version: version },
      })
      expect(result.status === 0, path).toBe(path.includes('material-post-date') && Number(version) > 297 ? false : accepted)
    }
  })

  it.each(['scripts/check-attendance-membership-adoption-database.sh', 'scripts/check-material-post-date-database.sh'])(
    'executes %s sealed replay-target preflight against the complete current chain', path => {
      if (!path.includes('material-post-date')) {
        const result = sealedReplayPreflight(path)
        expect(result.status, result.stderr).toBe(0)
        return
      }
      const repository = mkdtempSync(join(tmpdir(), 'pika-material-297-profile-'))
      try {
        mkdirSync(join(repository, 'supabase'))
        const migrations = join(repository, 'supabase/migrations')
        cpSync('supabase/migrations', migrations, { recursive: true })
        for (const file of readdirSync(migrations)) if (Number(file.slice(0, 3)) > 297) rmSync(join(migrations, file))
        const result = sealedReplayPreflight(path, repository)
        expect(result.status, result.stderr).toBe(0)
      } finally { rmSync(repository, {recursive:true,force:true}) }
    }, 60_000)

  it.each(['tampered293', 'renamed293', 'tampered294', 'renamed294', 'missing294', 'tampered295', 'renamed295', 'missing295', 'tampered296', 'renamed296', 'missing296', 'tampered297', 'renamed297', 'missing297', 'unknown298'] as const)('rejects %s before any clone or replay using the actual runner preflight', defect => {
    const repository = mkdtempSync(join(tmpdir(), 'pika-attendance-reviewed-profile-'))
    try {
      mkdirSync(join(repository, 'supabase'))
      const migrations = join(repository, 'supabase/migrations')
      cpSync('supabase/migrations', migrations, { recursive: true })
      // Exercise the unchanged historical297 target for both existing runners.
      for (const file of readdirSync(migrations)) if (Number(file.slice(0, 3)) > 297) rmSync(join(migrations, file))
      const reviewed = join(migrations, '293_repolight_report_service.sql')
      if (defect === 'tampered293') appendFileSync(reviewed, '\n-- unreviewed source substitution\n')
      if (defect === 'renamed293') renameSync(reviewed, join(migrations, '293_unreviewed.sql'))
      if (defect === 'tampered294') appendFileSync(join(migrations, '294_classroom_experience_admission_registry.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed294') renameSync(join(migrations, '294_classroom_experience_admission_registry.sql'), join(migrations, '294_unreviewed.sql'))
      if (defect === 'missing294') rmSync(join(migrations, '294_classroom_experience_admission_registry.sql'))
      if (defect === 'tampered295') appendFileSync(join(migrations, '295_independent_calendar_post_dates.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed295') renameSync(join(migrations, '295_independent_calendar_post_dates.sql'), join(migrations, '295_unreviewed.sql'))
      if (defect === 'missing295') rmSync(join(migrations, '295_independent_calendar_post_dates.sql'))
      if (defect === 'tampered296') appendFileSync(join(migrations, '296_attendance_named_schedules.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed296') renameSync(join(migrations, '296_attendance_named_schedules.sql'), join(migrations, '296_unreviewed.sql'))
      if (defect === 'missing296') rmSync(join(migrations, '296_attendance_named_schedules.sql'))
      if (defect === 'tampered297') appendFileSync(join(migrations, '297_classroom_public_auto_admission.sql'), '\n-- unreviewed\n')
      if (defect === 'renamed297') renameSync(join(migrations, '297_classroom_public_auto_admission.sql'), join(migrations, '297_unreviewed.sql'))
      if (defect === 'missing297') rmSync(join(migrations, '297_classroom_public_auto_admission.sql'))
      if (defect === 'unknown298') writeFileSync(join(migrations, '298_unreviewed.sql'), 'select 1;\n')
      for (const path of ['scripts/check-attendance-membership-adoption-database.sh', 'scripts/check-material-post-date-database.sh']) {
        const result = sealedReplayPreflight(path, repository)
        expect(result.status, `${path} must fail closed for ${defect}`).not.toBe(0)
        expect(result.stderr).toMatch(/AssertionError|Unreviewed|Expected/)
      }
    } finally { rmSync(repository, { recursive: true, force: true }) }
  }, 60_000)

  it.each(['tampered298', 'tampered299', 'tampered300', 'tampered301', 'renamed301', 'renamed299', 'missing300', 'partial298', 'partial299', 'tampered302', 'tampered303', 'tampered304', 'renamed302', 'renamed303', 'renamed304', 'partial302', 'missing302', 'tampered305', 'tampered306', 'tampered307', 'renamed305', 'renamed306', 'renamed307', 'partial305', 'partial306', 'unknown308', 'tampered333', 'renamed333', 'missing333', 'tampered334', 'renamed334', 'missing334', 'tampered335', 'renamed335', 'missing335', 'tampered336', 'renamed336', 'tampered337', 'renamed337', 'tampered340', 'renamed340', 'tampered341', 'renamed341', 'tampered342', 'renamed342', 'tampered343', 'renamed343', 'tampered344', 'renamed344', 'tampered345', 'renamed345', 'tampered346', 'renamed346', 'tampered347', 'renamed347', 'tampered348', 'renamed348', 'tampered349', 'renamed349', 'tampered350', 'renamed350', 'tampered351', 'renamed351', 'tampered352', 'renamed352', 'tampered353', 'renamed353', 'tampered354', 'renamed354', 'tampered355', 'renamed355', 'tampered356', 'renamed356', 'tampered357', 'renamed357', 'tampered358', 'renamed358', 'tampered359', 'renamed359', 'missing359', 'tampered360', 'renamed360', 'missing360', 'tampered361', 'renamed361', 'missing361', 'tampered362', 'renamed362', 'tampered363', 'renamed363', 'missing362', 'tampered364', 'renamed364', 'tampered365', 'renamed365', 'tampered366', 'renamed366', 'missing364', 'missing363', 'unknown369'] as const)(
    'rejects %s from the attendance replay preflight', defect => {
      const repository = mkdtempSync(join(tmpdir(), 'pika-attendance-replay-profile-'))
      try {
        mkdirSync(join(repository, 'supabase'))
        const migrations = join(repository, 'supabase/migrations')
        cpSync('supabase/migrations', migrations, { recursive: true })
        const files = readdirSync(migrations).sort()
        const version = Number(defect.slice(-3))
        const file = join(migrations, files[version - 1] ?? `${version}_unknown.sql`)
        if (defect.startsWith('tampered')) appendFileSync(file, '\n-- changed\n')
        if (defect.startsWith('renamed')) renameSync(file, join(migrations, `${version}_unknown.sql`))
        if (defect.startsWith('missing')) rmSync(file)
        if (defect.startsWith('partial')) for (const later of files.slice(version)) rmSync(join(migrations, later))
        if (defect === 'unknown308' || defect === 'unknown369') writeFileSync(file, 'select 1;')
        expect(sealedReplayPreflight('scripts/check-attendance-membership-adoption-database.sh', repository).status).not.toBe(0)
      } finally { rmSync(repository, {recursive:true,force:true}) }
    }, 60_000,
  )
  it('retains the complete historical339 replay target', () => {
    const repository = mkdtempSync(join(tmpdir(), 'pika-attendance-historical339-'))
    try {
      mkdirSync(join(repository, 'supabase'))
      cpSync('supabase/migrations', join(repository, 'supabase/migrations'), { recursive: true })
      const migrations = join(repository, 'supabase/migrations')
      for (const name of readdirSync(migrations)) {
        if (Number(name.slice(0, 3)) > 339) rmSync(join(migrations, name))
      }
      const result = sealedReplayPreflight('scripts/check-attendance-membership-adoption-database.sh', repository)
      expect(result.status, result.stderr).toBe(0)
    } finally { rmSync(repository, { recursive:true, force:true }) }
  }, 60_000)

  it('binds its platform-source extension to application-only migration bytes', () => {
    for (const file of readdirSync('supabase/migrations').filter(name => /^(298|299|30[0-9]|31[0-9]|32[0-9]|33[0-7])_/.test(name))) {
      const sql=readFileSync(join('supabase/migrations',file),'utf8')
      expect(sql).not.toMatch(/\b(?:auth|storage)\s*\.|\b(?:create|alter|drop)\s+schema\b/i)
    }
  })

  it('makes every top-level conditional safety gate explicit for macOS Bash3.2', () => {
    // Bash3.2 does not apply errexit to a standalone failed [[...]]/((...)).
    // Require explicit exits rather than accepting a successful later command.
    const gates = runner().split('\n').filter(line => line.startsWith('[[') || line.startsWith('(('))
    expect(gates).toHaveLength(10)
    for (const gate of gates) expect(gate).toMatch(/\|\| exit [12]$/)
  })

  it('forward-corrects only owner precedence while preserving every285 strict-scan fence', () => {
    const original = readFileSync('supabase/migrations/285_attendance_membership_adoption.sql', 'utf8')
      .match(/create function public\.resolve_attendance_membership_scan_generation\([\s\S]*?\n\$\$;/)?.[0]
    const forward = readFileSync('supabase/migrations/286_attendance_learner_membership.sql', 'utf8')
      .match(/create or replace function public\.resolve_attendance_membership_scan_generation\([\s\S]*?\n\$\$;/)?.[0]
    expect(original).toBeDefined()
    expect(forward).toContain('and classroom.teacher_id<>p_student_id')
    expect(forward?.replace('create or replace function', 'create function')
      .replace('\n      and classroom.teacher_id<>p_student_id', '')).toBe(original)
  })

  it.each(['', 'public.ecr.aws', 'ghcr.io'])('uses the pinned cached metadata image for registry %j without a pull', registry => {
    const result = resolveCachedMeta(registry)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe(`sha256:${'a'.repeat(64)}`)
    expect(result.stderr).not.toContain('pull')
    const source = runner()
    expect(source.indexOf('meta_image="$(resolve_attendance_meta_image)"')).toBeLessThan(source.indexOf('scratch="$(mktemp'))
    expect(source).toContain('"$meta_image")')
  })

  it('fails closed for an unreviewed registry before accessing Docker', () => {
    const result = resolveCachedMeta('unreviewed.invalid')
    expect(result.status).toBe(2)
    expect(result.stderr).not.toContain('docker:')
  })

  it('fails before replay when the configured registry image is not cached', () => {
    const result = resolveCachedMeta('ghcr.io', 'public.ecr.aws')
    expect(result.status).not.toBe(0)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('ghcr.io/supabase/postgres-meta:v0.96.6')
  })

  it('propagates inspection failure instead of launching or pulling a fallback', () => {
    const result = resolveCachedMeta('ghcr.io', 'ghcr.io', '', 42)
    expect(result.status).not.toBe(0)
    expect(result.stdout).toBe('')
    expect(result.stderr.match(/docker:/g)).toHaveLength(1)
  })

  it.each(['', 'tag:latest', `sha256:${'a'.repeat(63)}`, `sha256:${'A'.repeat(64)}`])('rejects malformed image identity %j', id => {
    const result = resolveCachedMeta('ghcr.io', 'ghcr.io', id)
    expect(result.status).toBe(2)
    expect(result.stdout).toBe('')
  })

  it('keeps source access schema-only and all writes inside an offline owned clone', () => {
    const source = runner()
    expect(source).toContain('pg_dump -U postgres -d postgres --schema-only --no-owner --no-privileges')
    expect(source).toContain('--network none')
    expect(source).toContain('--pull=never')
    expect(source).toContain('--memory=2g --cpus=2 --pids-limit=256')
    expect(source).toContain('pika.attendance-membership.owner')
    expect(source).toContain('cleanup unresolved')
    expect(source).toContain('docker info --format')
    expect(source).toContain('validateDisposableBillingReplayMigrations')
    expect(source).toContain("assert([297,300,301,303,304,307,310,311,312,313,314,315,316,317,318,319,320,321,322,323,324,325,326,327,328,329,330,331,332,333,334,335,336,337,338,339,340,341,342,343,344,345,346,347,348,349,350,351,352,353,354,355,356,357,358,359,360,361,362,363,364,365,366,367,368].includes(migrations.length)")
    expect(source).not.toMatch(/supabase (?:db push|db reset)|--linked|--publish|--privileged/)
  })
  it('requires both membership behavior and real metadata generation before accepting output', () => {
    const source = runner()
    expect(source).toContain('check-attendance-membership-adoption-database.sql')
    expect(source).toContain('check-attendance-membership-adoption-contention.mjs')
    expect(source).toContain('check-attendance-decommission-database.sh')
    expect(source).toContain('supabase_migrations.schema_migrations')
    expect(source).toContain('--container-id "$clone_id" --owner "$$:$token"')
    expect(source).toContain('PG_META_GENERATE_TYPES=typescript')
    expect(source).toContain('resolve_attendance_membership_scan_generation:')
    expect(source).toContain('prepare_attendance_membership_snapshot_v1:')
    expect(source).toContain('stage_attendance_membership_roster_snapshot_v1:')
    expect(source).toContain('read_attendance_membership_status_v1:')
    expect(source).toContain('read_attendance_membership_session_for_owner_v1:')
    expect(source).toContain('apply_attendance_membership_status_overrides_v1:')
    expect(source).toContain('cmp -s')
    expect(source).toContain('Baseline must remain unchanged')
    expect(source).toContain('drop schema public cascade; drop schema private cascade; create schema public;')
    expect(source).not.toContain('10#$number > 10#$source_version')
  })
})


describe('isolated material and announcement post-date proof target', () => {
  it('requires scheduling, post-date, owner-write and image rollback proofs before exact metadata comparison', () => {
    const source = runner('scripts/check-material-post-date-database.sh')
    expect(source).toContain('assert.equal(migrations.length,297')
    expect(source).toContain('validateLifecycleServicesReviewedMigrations(migrations)')
    const proof = source.indexOf('check-material-release-scheduling-database.sql check-independent-calendar-post-dates-database.sql check-material-post-date-database.sql check-announcement-post-date-database.sql check-contextual-material-owner-writes-database.sql check-teacher-authoring-images-database.sql; do')
    expect(proof).toBeGreaterThan(-1)
    expect(proof).toBeLessThan(source.indexOf('meta_id="$(docker create'))
    expect(source).toContain('update_announcement_for_owner_v1:; do')
    for (const rpc of ['read_classroom_experience_admission_v2:', 'commit_classroom_experience_admission_batch_v2:', 'read_classroom_experience_admission_operation_v2:', 'create_classwork_material_for_owner_v4:', 'create_announcement_for_owner_v2:']) expect(source).toContain(rpc)
    for (const proof of ['check-classroom-admission-registry-database.sql', 'check-classroom-admission-registry-contention.mjs', 'check-data-api-grants.sql']) {
      expect(source.indexOf(proof)).toBeGreaterThan(-1)
      expect(source.indexOf(proof)).toBeLessThan(source.indexOf('meta_id="$(docker create'))
    }
    expect(source).toContain('alter role postgres nosuperuser')
    expect(source).toContain('proofs-before-normalized.sql')
    const graphBaseline = source.indexOf('> "$scratch/proofs-before.sql"')
    expect(graphBaseline).toBeGreaterThan(source.indexOf("echo 'PASS rollback-only material scheduling"))
    expect(graphBaseline).toBeLessThan(source.indexOf('sql < "$root/scripts/check-classroom-admission-registry-database.sql"'))
    expect(source).toContain('cmp -s "$scratch/proofs-before-normalized.sql" "$scratch/proofs-after-normalized.sql"')
    expect(source).not.toContain('setval(')
    expect(source).toContain('proofs-after-normalized.sql')
    expect(source).toContain('Canonical source preservation unresolved')
    expect(source).toContain('cmp -s "$scratch/normalized.ts" "$root/src/types/database.generated.ts"')
    expect(source).toContain('pika.material-post-date.owner')
    expect(source).not.toMatch(/supabase (?:db push|db reset)|--linked|--publish|--privileged/)
  })
})
