import { spawnSync } from 'node:child_process'
import { appendFileSync, copyFileSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadAssignmentListReviewedMigrations } from '../../scripts/contextual-assignment-list-proof-platform'
import { validateLifecycleServicesReviewedMigrations } from '../../scripts/lifecycle-services-reviewed-migrations'
import { createHistorical332PreflightRepository } from '../helpers/historical-reviewed-332'

const runner = readFileSync('scripts/check-repolight-analysis-access-database.sh', 'utf8')

describe('RepoLight offline replay source boundary', () => {
  it.each([['233', false], ['234', true], ['295', true], ['296', true], ['297', true], ['298', true], ['299', true], ['300', true], ['301', true], ['302', true], ['303', true], ['304', true], ['305', true], ['306', true], ['307', true], ['308', true], ['309', true], ['310', true], ['311', true], ['312', true], ['313', true], ['314', true], ['315', true], ['316', true], ['317', true], ['318', true], ['319', true], ['320', true], ['321', true], ['322', true], ['323', true], ['324', true], ['325', true], ['326', true], ['327', true], ['328', true], ['329', true], ['330', true], ['331', true], ['332', true], ['333', true], ['334', true], ['335', true], ['336', true], ['337', true], ['338', true], ['339', true], ['340', true], ['341', true], ['342', true], ['343', true], ['344', true], ['345', true], ['346', true], ['347', true], ['348', true], ['349', true], ['350', true], ['351', true], ['352', true], ['353', true], ['354', true], ['355', true], ['356', true], ['357', true], ['358', true], ['359', true], ['360', true], ['361', true], ['362', true], ['363', true], ['364', true], ['365', true], ['366', true], ['367', true], ['368', true], ['369', false], ['x', false]])(
    'admits source version %s: %s', (version, accepted) => {
      const start = runner.indexOf('[[ "$source_version" =~')
      const end = runner.indexOf('pnpm --dir "$root"', start)
      expect(start).toBeGreaterThan(-1)
      expect(end).toBeGreaterThan(start)
      const result = spawnSync('/bin/bash', ['-c', `set -euo pipefail\n${runner.slice(start, end)}`], {
        encoding: 'utf8', env: { ...process.env, BASH_ENV: '', source_version: version },
      })
      expect(result.status === 0).toBe(accepted)
    },
  )

  it('accepts historical332, reviewed337 and current preflights and gates billing proofs at their migrations', () => {
    const command = runner.match(/^pnpm --dir "\$root" exec tsx -e "([^"\n]+)"$/m)?.[1]
    expect(command).toBeDefined()
    const inventory = loadAssignmentListReviewedMigrations(process.cwd()).slice(0, 337)
    const historical = createHistorical332PreflightRepository(process.cwd(), inventory)
    try {
      const accepted = spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), ['-e', command!], {
        encoding: 'utf8', cwd: historical.repository,
      })
      expect(accepted.status, accepted.stderr).toBe(0)
      for (const migration of inventory.slice(332)) {
        copyFileSync(join(process.cwd(), 'supabase/migrations', migration.name), join(historical.repository, 'supabase/migrations', migration.name))
      }
      const reviewed = spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), ['-e', command!], {
        encoding: 'utf8', cwd: historical.repository,
      })
      expect(reviewed.status, reviewed.stderr).toBe(0)
      const current = spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), ['-e', command!], { encoding: 'utf8' })
      expect(current.status, current.stderr).toBe(0)
    } finally { historical.dispose() }
    expect(runner).toMatch(/if \(\(10#\$replay_version >= 303\)\); then\n  if ! sql < "\$root\/scripts\/check-billing-renewal-pending-database.sql"/)
    expect(runner).toMatch(/if \(\(10#\$replay_version >= 304\)\); then\n  if ! sql < "\$root\/scripts\/check-billing-expiry-conflicts-database.sql"/)
    expect(runner).toMatch(/if \(\(10#\$replay_version >= 307\)\); then\n  if ! sql < "\$root\/scripts\/check-billing-scheduled-plan-change-admission-database.sql"/)
    expect(runner).toContain('if ((10#$replay_version >= 310)); then')
    expect(runner).toContain('node "$root/scripts/check-billing-classroom-cutoff-contention.mjs" "$clone_id" "$$:$token"')
    expect(runner).toContain('check-billing-live-target.sql')
    expect(runner).toContain('check-billing-assignment-release-intents.sql')
    expect(runner.indexOf('check-billing-live-trial-lifecycle.sql')).toBeLessThan(runner.indexOf('node "$root/scripts/check-billing-classroom-cutoff-contention.mjs"'))
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8')
    const billingStep = workflow.split('- name: Verify account plans and isolated Stripe billing contracts')[1]?.split('- name:')[0]
    expect(billingStep).toContain('docker exec -i supabase_db_pika psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < scripts/check-billing-expiry-conflicts-database.sql')
    expect(billingStep).toContain('docker exec -i supabase_db_pika psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < scripts/check-billing-scheduled-plan-change-admission-database.sql')
    for (const proof of ['check-billing-live-renewal-closeout.sql', 'check-billing-live-checkout-admission.sql', 'check-billing-live-reconciliation-claims.sql', 'check-billing-live-paid-lifecycle.sql', 'check-billing-live-checkout-catalog.sql', 'check-billing-live-checkout.sql', 'check-billing-live-payment-scope.sql', 'check-billing-live-trial-lifecycle.sql', 'check-billing-live-target.sql', 'check-billing-assignment-release-intents.sql', 'check-billing-classroom-test-start-cutoff.sql', 'check-billing-classroom-capacity-restrictions.sql', 'check-billing-assignment-publication-cutoff.sql']) {
      expect(runner).toContain(proof)
      expect(billingStep).toContain(`docker exec -i supabase_db_pika psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < scripts/${proof}`)
    }
  }, 60_000)

  it.each([333, 334, 335, 336, 337, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368].flatMap(version => ['tampered', 'renamed', ...(version < 336 || version === 360 || version === 361 ? ['missing'] : [])].map(defect => ({ version, defect }))))(
    'rejects $defect migration $version before any clone', ({ version, defect }) => {
      const inventory = loadAssignmentListReviewedMigrations(process.cwd())
      const fixture = createHistorical332PreflightRepository(process.cwd(), inventory)
      try {
        for (const migration of inventory.slice(332)) {
          copyFileSync(join(process.cwd(), 'supabase/migrations', migration.name), join(fixture.repository, 'supabase/migrations', migration.name))
        }
        const file = join(fixture.repository, 'supabase/migrations', inventory[version - 1].name)
        if (defect === 'tampered') appendFileSync(file, '\n-- unreviewed substitution\n')
        if (defect === 'renamed') renameSync(file, join(fixture.repository, 'supabase/migrations', `${version}_unknown.sql`))
        if (defect === 'missing') rmSync(file)
        const command = runner.match(/^pnpm --dir "\$root" exec tsx -e "([^"\n]+)"$/m)?.[1]
        expect(command).toBeDefined()
        const result = spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), ['-e', command!], {
          encoding: 'utf8', cwd: fixture.repository,
        })
        expect(result.status, result.stderr).not.toBe(0)
      } finally { fixture.dispose() }
    }, 60_000,
  )

  it('rejects an unknown contiguous 369 successor before any clone', () => {
    const inventory = loadAssignmentListReviewedMigrations(process.cwd())
    const fixture = createHistorical332PreflightRepository(process.cwd(), inventory)
    try {
      for (const migration of inventory.slice(332)) {
        copyFileSync(join(process.cwd(), 'supabase/migrations', migration.name), join(fixture.repository, 'supabase/migrations', migration.name))
      }
      writeFileSync(join(fixture.repository, 'supabase/migrations/369_unknown.sql'), 'select 1;\n')
      const command = runner.match(/^pnpm --dir "\$root" exec tsx -e "([^"\n]+)"$/m)?.[1]
      expect(command).toBeDefined()
      const result = spawnSync(join(process.cwd(), 'node_modules/.bin/tsx'), ['-e', command!], {
        encoding: 'utf8', cwd: fixture.repository,
      })
      expect(result.status, result.stderr).not.toBe(0)
    } finally { fixture.dispose() }
  })

  it('checks the exact reviewed 296/297 bytes and leaves platform schemas outside their scope', () => {
    const chain = loadAssignmentListReviewedMigrations(process.cwd()).slice(0, 297)
    expect(runner).toContain('validateDisposableBillingReplayMigrations(migrations)')
    expect(() => validateLifecycleServicesReviewedMigrations(chain)).not.toThrow()
    for (const index of [295, 296]) {
      expect(chain[index].sql).not.toMatch(/\b(?:auth|storage)\s*\./i)
      expect(chain[index].sql).not.toMatch(/\b(?:create|alter|drop)\s+schema\s+(?:auth|storage)\b/i)
      const changed = chain.map(entry => ({ ...entry }))
      changed[index].sql += '\n'
      expect(() => validateLifecycleServicesReviewedMigrations(changed)).toThrow()
    }
  })

  it('keeps the333–337 platform-source extension inside application schemas', () => {
    const inventory = loadAssignmentListReviewedMigrations(process.cwd())
    for (const migration of inventory.slice(332, 337)) {
      expect(migration.sql).not.toMatch(/\b(?:auth|storage)\s*\./i)
      expect(migration.sql).not.toMatch(/\b(?:create|alter|drop)\s+schema\s+(?:auth|storage)\b/i)
    }
  })
})
