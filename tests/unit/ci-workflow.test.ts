import { existsSync, readFileSync, mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync, statSync, globSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectCiDiagnostics, summarizeProofTimings, DIAGNOSTIC_MAX_BYTES, DIAGNOSTIC_MAX_FILES } from '../../scripts/ci-diagnostics.mjs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { extractWorkflow } from '../../scripts/run-ci-local.mjs'

const workflowPath = resolve(process.cwd(), '.github/workflows/ci.yml')
const retiredUiWorkflowPath = resolve(process.cwd(), '.github/workflows/ui-policy.yml')
const jobStatus = "!cancelled() && needs.classify-changes.result == 'success'"
const databaseSelector = `if: \${{ ${jobStatus} && needs.classify-changes.outputs.run_database == 'true' }}`
const browserSelector = `if: \${{ ${jobStatus} && needs.classify-changes.outputs.run_browser == 'true' }}`

const ownerProfiles = [
  ['detail', 'Verify isolated contextual Test owner-detail SDK reads'],
  ['list', 'Verify isolated contextual Test owner-list SDK reads'],
  ['draft-get', 'Verify isolated contextual Test owner-draft GET transactions'],
  ['draft-save', 'Verify isolated contextual Test owner-draft save transactions'],
  ['create', 'Verify isolated contextual Test owner creation transactions'],
  ['pristine-discard', 'Verify isolated contextual pristine Test draft discard transactions'],
  ['publication', 'Verify isolated contextual Test owner publication transactions'],
] as const

function jobSource(workflow: string, id: string) {
  return workflow.split(`  ${id}:\n`)[1]?.split(/\n  [a-z][a-z-]*:\n/)[0] ?? ''
}

function runGate(overrides: Record<string, string | undefined> = {}) {
  const gate = jobSource(readFileSync(workflowPath, 'utf8'), 'pr-gate')
  const script = gate.split('        run: |\n')[1].split('\n').map(line => line.slice(10)).join('\n')
  return spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, CI_EVENT_ELIGIBLE: 'true', CLASSIFY_RESULT: 'success',
      TEST_BUILD_RESULT: 'success', TEST_BUILD_REQUIRED: 'true', DATABASE_REQUIRED: 'true',
      APPEARANCE_SELECTION: 'skip', APPEARANCE_CALENDAR: 'false', APPEARANCE_JOIN: 'false', APPEARANCE_RESULT: 'skipped',
      DATABASE_RESULT: 'success', DATABASE_LIFECYCLE_RESULT: 'success', TEST_OWNER_SDK_RESULT: 'success', TEST_OWNER_SDK_LIFECYCLE_RESULT: 'success', BROWSER_REQUIRED: 'false',
      DARK_BROWSER_MODE: 'serial', DARK_BROWSER_SERIAL_RECEIPT: `12345:${'a'.repeat(40)}:dark:serial:0`,
      DARK_BROWSER_SHARD_ONE_RECEIPT: '', DARK_BROWSER_SHARD_TWO_RECEIPT: '',
      GITHUB_RUN_ID: '12345', GITHUB_SHA: 'a'.repeat(40), LIGHT_BROWSER_MODE: 'serial',
      LIGHT_BROWSER_SERIAL_RECEIPT: `12345:${'a'.repeat(40)}:serial:0`, LIGHT_BROWSER_SHARD_ONE_RECEIPT: '', LIGHT_BROWSER_SHARD_TWO_RECEIPT: '',
      BROWSER_RESULT: 'skipped', BROWSER_DARK_RESULT: 'skipped', BROWSER_PATTERN_DARK_RESULT: 'skipped', CI_MODE: 'application-database', ...overrides },
  })
}

function selectMatrix(expression: string, modeExpression: string, theme: string) {
  return (overrides: Record<string, string> = {}) => {
    const values: Record<string, string> = {
      'github.event_name': 'pull_request', 'github.event.action': 'ready_for_review',
      'github.event.pull_request.base.ref': 'main', 'github.event.pull_request.head.repo.full_name': 'owner/pika',
      'github.repository': 'owner/pika', 'github.event.pull_request.head.sha': 'a'.repeat(40),
      'steps.classify.outputs.mode': 'application-browser',
      'needs.appearance-classify.result': 'success', 'needs.appearance-classify.outputs.selection': 'skip',
      'steps.runner.outputs.heavy_runner': '["ubuntu-24.04"]', 'vars.PIKA_LIGHT_BROWSER_CI': '',
      'vars.PIKA_MIXED_LIGHT_BROWSER_CI': '', 'vars.PIKA_FULL_LIGHT_BROWSER_CI': '', 'vars.PIKA_DARK_BROWSER_CI': '', ...overrides,
    }
    const js = modeExpression.replace(/github\.[\w.-]+|needs\.[\w.-]+|vars\.[\w.-]+|steps\.[\w.-]+/g, key => {
      expect(Object.hasOwn(values, key)).toBe(true)
      return JSON.stringify(values[key])
    }).replace(/format\('shadow:\{0\}',\s*([^)]*)\)/g, "('shadow:' + $1)")
    const mode = Function(`return (${js})`)()
    const matrix = expression.replaceAll(`needs.classify-changes.outputs.${theme}_browser_mode`, JSON.stringify(mode))
    return JSON.parse(Function(`return (${matrix})`)()).include
  }
}

describe('browser completion evidence', () => {
  it.each(['light', 'dark'])('emits each %s receipt only after the browser and both cleanup steps succeed', theme => {
    const job = jobSource(readFileSync(workflowPath, 'utf8'), theme === 'dark' ? 'browser-experience-dark' : 'browser-experience-matrix')
    const receipts = ['serial_receipt', 'shard_one_receipt', 'shard_two_receipt']
    for (const [index, name] of receipts.entries()) {
      const expression = job.match(new RegExp(`${name}: >-\\n\\s*\\$\\{\\{ ([\\s\\S]*?) \\}\\}`))?.[1]
      expect(expression).toBeDefined()
      const evaluate = (shard: number, failed = '') => {
        const values: Record<string, string | number> = {
          'matrix.shard': shard, 'steps.browser-contracts.outcome': 'success',
          'steps.browser-stop-db.outcome': 'success', 'steps.supabase-registry-cleanup.outcome': 'success',
          'github.run_id': '12345', 'github.sha': 'a'.repeat(40), [`needs.classify-changes.outputs.${theme}_browser_mode`]: 'parallel',
        }
        if (failed) values[failed] = 'failure'
        const js = expression!.replace(/matrix\.[\w.-]+|steps\.[\w.-]+|github\.[\w.-]+|needs\.[\w.-]+/g, key => {
          expect(Object.hasOwn(values, key)).toBe(true)
          return JSON.stringify(values[key])
        }).replace(/format\('\{0\}:\{1\}:(dark:)?\{2\}:([012])',\s*([^,]+),\s*([^,]+),\s*([^)]*)\)/g,
          "([$3, $4, '$1' + $5, '$2'].join(':'))")
        return Function(`return (${js})`)()
      }
      expect(evaluate(index)).toBe(`12345:${'a'.repeat(40)}:${theme === 'dark' ? 'dark:' : ''}parallel:${index}`)
      expect(evaluate((index + 1) % 3)).toBe('')
      for (const step of ['steps.browser-contracts.outcome', 'steps.browser-stop-db.outcome', 'steps.supabase-registry-cleanup.outcome'])
        expect(evaluate(index, step)).toBe('')
    }
  })
})

describe('dark browser rollout', () => {
  it('limits both required shards to eligible hosted main PRs and keeps the serial baseline in shadow', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const job = jobSource(workflow, 'browser-experience-dark')
    const classifier = jobSource(workflow, 'classify-changes')
    expect(job).not.toContain('continue-on-error')
    expect(job).toContain('fail-fast: false')
    const expression = job.match(/matrix: >-\n\s*\$\{\{ fromJSON\(([\s\S]*?)\) \}\}/)![1]
    const mode = classifier.match(/dark_browser_mode: >-\n\s*\$\{\{ ([\s\S]*?) \}\}/)![1]
    const select = selectMatrix(expression, mode, 'dark')
    const serial = [{ shard: 0 }]
    const parallel = [{ shard: 1 }, { shard: 2 }]
    for (const classification of ['application-browser', 'application-database-browser', 'full']) {
      const route = { 'steps.classify.outputs.mode': classification }
      const enabled = { ...route, 'vars.PIKA_DARK_BROWSER_CI': 'enabled' }
      expect(select(enabled)).toEqual(parallel)
      expect(select({ ...route, 'vars.PIKA_DARK_BROWSER_CI': 'a'.repeat(40) })).toEqual(parallel)
      expect(select({ ...route, 'vars.PIKA_DARK_BROWSER_CI': 'shadow:' + 'a'.repeat(40) })).toEqual([...serial, ...parallel])
      for (const key of ['', 'off', 'bad', 'b'.repeat(40), 'shadow:' + 'b'.repeat(40)]) {
        expect(select({ ...route, 'vars.PIKA_DARK_BROWSER_CI': key, 'vars.PIKA_LIGHT_BROWSER_CI': 'enabled' })).toEqual(serial)
      }
      for (const [key, value] of [
        ['github.event_name', 'workflow_dispatch'], ['github.event.action', 'synchronize'],
        ['github.event.pull_request.base.ref', 'production'], ['github.event.pull_request.head.repo.full_name', 'fork/pika'],
        ['github.event.pull_request.head.sha', ''], ['steps.classify.outputs.mode', 'application-database'],
        ['steps.runner.outputs.heavy_runner', '["self-hosted"]'], ['needs.appearance-classify.outputs.selection', 'gate'],
      ]) expect(select({ ...enabled, [key]: value })).toEqual(serial)
    }
  })

  it('requires successful dark cleanup and exact dark receipts for every selected row', () => {
    const baseline = { CI_MODE: 'full', BROWSER_REQUIRED: 'true', BROWSER_RESULT: 'success',
      BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success' }
    for (const mode of ['serial', 'parallel', 'shadow']) {
      const prefix = `12345:${'a'.repeat(40)}:dark:${mode}`
      const row = { ...baseline, DARK_BROWSER_MODE: mode, DARK_BROWSER_SERIAL_RECEIPT: mode === 'parallel' ? '' : prefix + ':0',
        DARK_BROWSER_SHARD_ONE_RECEIPT: mode === 'serial' ? '' : prefix + ':1',
        DARK_BROWSER_SHARD_TWO_RECEIPT: mode === 'serial' ? '' : prefix + ':2' }
      expect(runGate(row).status).toBe(0)
      for (const [key, value] of Object.entries(row)) {
        if (!key.endsWith('_RECEIPT') || !value) continue
        for (const invalid of ['', value.replace('12345', '12344'), value.replace('dark:', ''), value.replace('aa', 'bb'),
          value.replace(mode, 'stale'), value.slice(0, -1) + (value.endsWith('1') ? '2' : '1')]) {
          expect(runGate({ ...row, [key]: invalid }).status).toBe(1)
        }
      }
      for (const result of ['failure', 'cancelled', 'skipped']) expect(runGate({ ...row, BROWSER_DARK_RESULT: result }).status).toBe(1)
    }
    expect(runGate({ ...baseline, DARK_BROWSER_MODE: 'unknown' }).status).toBe(1)
  })
})

describe('light browser rollout', () => {
  it('selects only the intended required and advisory matrix rows', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const job = jobSource(workflow, 'browser-experience-matrix')
    expect(workflow.match(/^  browser-experience-matrix:$/gm)).toHaveLength(1)
    expect(job).toContain('continue-on-error: ${{ matrix.advisory }}')
    expect(job).toContain('fail-fast: false')
    expect(job).toContain("run: node scripts/ci-browser-light-partitions.mjs ${{ matrix.shard != 0 && format('--shard={0}', matrix.shard) || '' }}")
    const expression = job.match(/matrix: >-\n\s*\$\{\{ fromJSON\(([\s\S]*?)\) \}\}/)?.[1]
    const classifier = jobSource(workflow, 'classify-changes')
    const modeExpression = classifier.match(/light_browser_mode: >-\n\s*\$\{\{ ([\s\S]*?) \}\}/)?.[1]
    expect(expression).toBeDefined()
    expect(modeExpression).toBeDefined()
    const select = selectMatrix(expression!, modeExpression!, 'light')
    const serial = [{ shard: 0, advisory: false }]
    const required = [{ shard: 1, advisory: false }, { shard: 2, advisory: false }]
    for (const [classification, variable] of [
      ['application-browser', 'vars.PIKA_LIGHT_BROWSER_CI'],
      ['application-database-browser', 'vars.PIKA_MIXED_LIGHT_BROWSER_CI'],
      ['full', 'vars.PIKA_FULL_LIGHT_BROWSER_CI'],
    ]) {
      const route = { 'steps.classify.outputs.mode': classification }
      const enabled = { ...route, [variable]: 'enabled' }
      expect(select(enabled)).toEqual(required)
      expect(select({ ...route, [variable]: 'a'.repeat(40) })).toEqual(required)
      expect(select({ ...route, [variable]: 'shadow:' + 'a'.repeat(40) })).toEqual([
        ...serial, { shard: 1, advisory: true }, { shard: 2, advisory: true },
      ])
      for (const value of ['', 'off', 'other', 'b'.repeat(40), 'shadow:' + 'b'.repeat(40)]) {
        expect(select({ ...route, 'vars.PIKA_LIGHT_BROWSER_CI': 'enabled', 'vars.PIKA_MIXED_LIGHT_BROWSER_CI': 'enabled',
          'vars.PIKA_FULL_LIGHT_BROWSER_CI': 'enabled', [variable]: value })).toEqual(serial)
      }
      for (const override of [
        { 'github.event_name': 'workflow_dispatch' }, { 'github.event.action': 'synchronize' },
        { 'github.event.pull_request.base.ref': 'production' }, { 'github.event.pull_request.head.repo.full_name': 'fork/pika' },
        { 'github.event.pull_request.head.sha': '' }, { 'steps.classify.outputs.mode': 'application-database' },
        { 'steps.runner.outputs.heavy_runner': '["self-hosted"]' },
        { 'needs.appearance-classify.outputs.selection': 'gate' },
      ]) expect(select({ ...enabled, ...override })).toEqual(serial)
    }
    expect(select()).toEqual(serial)
    expect(select({ 'vars.PIKA_LIGHT_BROWSER_CI': 'enabled' })).toEqual(required)
    expect(select({ 'vars.PIKA_LIGHT_BROWSER_CI': 'a'.repeat(40) })).toEqual(required)
    expect(select({ 'vars.PIKA_LIGHT_BROWSER_CI': `shadow:${'a'.repeat(40)}` })).toEqual([
      ...serial, { shard: 1, advisory: true }, { shard: 2, advisory: true },
    ])
    for (const override of [
      { 'github.event_name': 'workflow_dispatch' }, { 'github.event.action': 'synchronize' },
      { 'github.event.pull_request.base.ref': 'production' }, { 'github.event.pull_request.head.repo.full_name': 'fork/pika' },
      { 'github.event.pull_request.head.sha': '' }, { 'steps.classify.outputs.mode': 'full' },
      { 'steps.runner.outputs.heavy_runner': '["ubuntu-latest"]' },
      { 'needs.appearance-classify.outputs.selection': 'gate' },
    ]) expect(select({ 'vars.PIKA_LIGHT_BROWSER_CI': 'enabled', ...override })).toEqual(serial)
    expect(select({ 'vars.PIKA_LIGHT_BROWSER_CI': 'b'.repeat(40) })).toEqual(serial)
    expect(select({ 'vars.PIKA_LIGHT_BROWSER_CI': `shadow:${'b'.repeat(40)}` })).toEqual(serial)
  })

  it('requires fresh, correctly attributed receipts for both parallel shards and the shadow serial row', () => {
    const prefix = `12345:${'a'.repeat(40)}`
    const baseline = { CI_MODE: 'application-browser', DATABASE_REQUIRED: 'false', BROWSER_REQUIRED: 'true',
      BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success',
      LIGHT_BROWSER_MODE: 'parallel', LIGHT_BROWSER_SHARD_ONE_RECEIPT: `${prefix}:parallel:1`, LIGHT_BROWSER_SHARD_TWO_RECEIPT: `${prefix}:parallel:2` }
    expect(runGate(baseline).status).toBe(0)
    for (const key of ['LIGHT_BROWSER_SHARD_ONE_RECEIPT', 'LIGHT_BROWSER_SHARD_TWO_RECEIPT']) {
      const role = key.includes('ONE') ? 1 : 2
      for (const receipt of ['', `12344:${'a'.repeat(40)}:parallel:${role}`, `12345:${'b'.repeat(40)}:parallel:${role}`,
        `${prefix}:shadow:${role}`, `${prefix}:parallel:${role === 1 ? 2 : 1}`])
        expect(runGate({ ...baseline, [key]: receipt }).status).toBe(1)
    }
    const shadow = { ...baseline, LIGHT_BROWSER_MODE: 'shadow', LIGHT_BROWSER_SERIAL_RECEIPT: `${prefix}:shadow:0` }
    expect(runGate(shadow).status).toBe(0)
    expect(runGate({ ...shadow, LIGHT_BROWSER_SERIAL_RECEIPT: '' }).status).toBe(1)
    expect(runGate({ ...shadow, LIGHT_BROWSER_SERIAL_RECEIPT: `${prefix}:parallel:0` }).status).toBe(1)
  })

  it.each(['application-database-browser', 'full'])('preserves every required result for %s', CI_MODE => {
    const prefix = `12345:${'a'.repeat(40)}`
    const parallel = { CI_MODE, BROWSER_REQUIRED: 'true', BROWSER_RESULT: 'success',
      BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success', LIGHT_BROWSER_MODE: 'parallel',
      LIGHT_BROWSER_SHARD_ONE_RECEIPT: `${prefix}:parallel:1`, LIGHT_BROWSER_SHARD_TWO_RECEIPT: `${prefix}:parallel:2` }
    expect(runGate(parallel).status).toBe(0)
    for (const key of ['LIGHT_BROWSER_SHARD_ONE_RECEIPT', 'LIGHT_BROWSER_SHARD_TWO_RECEIPT']) {
      expect(runGate({ ...parallel, [key]: '' }).status).toBe(1)
      expect(runGate({ ...parallel, [key]: `12344:${'a'.repeat(40)}:parallel:1` }).status).toBe(1)
    }
    for (const key of ['BROWSER_RESULT', 'BROWSER_DARK_RESULT', 'BROWSER_PATTERN_DARK_RESULT', 'TEST_BUILD_RESULT',
      'DATABASE_RESULT', 'DATABASE_LIFECYCLE_RESULT', 'TEST_OWNER_SDK_RESULT', 'TEST_OWNER_SDK_LIFECYCLE_RESULT']) {
      for (const result of ['cancelled', 'skipped', 'failure']) expect(runGate({ ...parallel, [key]: result }).status).toBe(1)
    }
    const shadow = { ...parallel, LIGHT_BROWSER_MODE: 'shadow', LIGHT_BROWSER_SERIAL_RECEIPT: `${prefix}:shadow:0`,
      LIGHT_BROWSER_SHARD_ONE_RECEIPT: `${prefix}:shadow:1`, LIGHT_BROWSER_SHARD_TWO_RECEIPT: `${prefix}:shadow:2` }
    expect(runGate(shadow).status).toBe(0)
    expect(runGate({ ...shadow, LIGHT_BROWSER_SHARD_ONE_RECEIPT: '' }).status).toBe(1)
    expect(runGate({ ...shadow, LIGHT_BROWSER_SHARD_TWO_RECEIPT: '' }).status).toBe(1)
    expect(runGate({ ...shadow, LIGHT_BROWSER_SERIAL_RECEIPT: '' }).status).toBe(1)
    expect(runGate({ ...parallel, DATABASE_REQUIRED: 'false' }).status).toBe(1)
    expect(runGate({ ...parallel, LIGHT_BROWSER_MODE: 'unknown' }).status).toBe(1)
  })

  it('wires the matrix aggregate directly into the original Bash gate', () => {
    const gate = jobSource(readFileSync(workflowPath, 'utf8'), 'pr-gate')
    expect(gate).toContain('BROWSER_RESULT: ${{ needs.browser-experience-matrix.result }}')
    expect(runGate({ CI_MODE: 'application-browser', DATABASE_REQUIRED: 'false', BROWSER_REQUIRED: 'true',
      BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success' }).status).toBe(0)
  })

  it.each(['failure', 'cancelled', 'skipped', ''])('blocks the actual PR Gate when aggregate browser result is %s', result => {
    expect(runGate({ CI_MODE: 'application-browser', DATABASE_REQUIRED: 'false', BROWSER_REQUIRED: 'true',
      BROWSER_RESULT: result, BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success' }).status).toBe(1)
  })
})

describe('CI workflow', () => {
  it('runs scheduled billing and tax rollback proofs in migration order after database replay', () => {
    const job = extractWorkflow(readFileSync(workflowPath, 'utf8'))['architecture-database-contracts']
    const start = job.steps.findIndex(step => step.id === 'supabase-start')
    const billing = job.steps.findIndex(step => step.name === 'Verify account plans and isolated Stripe billing contracts')
    expect(start).toBeGreaterThanOrEqual(0)
    expect(billing).toBeGreaterThan(start)
    const run = job.steps[billing].run ?? ''
    const names = ['scheduled-installation', 'scheduled-settlement', 'scheduled-renewal-closeout', 'scheduled-cancellation', 'stripe-exclusive-tax']
    const commands = names.map(name => `docker exec -i supabase_db_pika psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < scripts/check-billing-live-${name}.sql`)
    for (const command of commands) expect(run.split(command)).toHaveLength(2)
    expect(commands.map(command => run.indexOf(command))).toEqual([...commands.map(command => run.indexOf(command))].sort((a, b) => a - b))
  })

  it('partitions every database proof at the owner reorder boundary with independent setup', () => {
    const source = readFileSync(workflowPath, 'utf8')
    const jobs = extractWorkflow(source)
    const primary = jobs['architecture-database-contracts'], secondary = jobs['architecture-database-contracts-lifecycle']
    const proofs = (job: typeof primary) => job.steps.slice(job.steps.findIndex(step => step.id === 'supabase-start') + 1,
      job.steps.findIndex(step => step.run === 'supabase stop --no-backup'))
    expect(proofs(primary)).toHaveLength(67)
    expect(proofs(secondary)).toHaveLength(87)
    expect(proofs(secondary).filter(step => step.name === 'Verify contextual hot classroom lifecycle rollback contracts')).toHaveLength(1)
    expect(proofs(secondary).find(step => step.name === 'Verify contextual hot classroom lifecycle rollback contracts')?.run).toBe('bash scripts/check-contextual-classroom-hot-lifecycle-database.sh')
    expect(proofs(primary).filter(step => step.name === 'Verify contextual Test owner workflow database contracts')).toHaveLength(1)
    expect(proofs(primary).filter(step => step.name === 'Verify contextual Test learner workflow authority and lifecycle')).toHaveLength(1)
    expect(proofs(primary).filter(step => step.name === 'Verify contextual Test owner inspection, manual grading and return')).toHaveLength(1)
    expect(proofs(secondary).filter(step => step.name === 'Verify student Test session-status projection')).toHaveLength(1)
    expect(proofs(primary).at(-1)?.name).toBe('Verify isolated contextual Test member-list SDK reads')
    expect(proofs(secondary)[0].name).toBe('Verify isolated contextual Test owner reorder transactions')
    expect(new Set([...proofs(primary), ...proofs(secondary)].map(step => step.name)).size).toBe(154)
    expect(proofs(primary).filter(step => step.name === 'Verify current-membership attendance allocation and retained delivery'))
      .toEqual([expect.objectContaining({ run: 'bash scripts/check-attendance-membership-adoption-database.sh' })])
    expect(proofs(primary).filter(step => step.name === 'Verify personal joined classroom home visibility and concurrency'))
      .toEqual([expect.objectContaining({ run: 'bash scripts/check-classroom-home-visibility-database.sh' })])
    for (const job of [primary, secondary]) {
      expect(proofs(job).every(step => step.run && !step.if && !step.uses)).toBe(true)
      expect(job.steps.find(step => step.uses === 'supabase/setup-cli@v1')?.with.version).toBe('2.103.0')
      expect(job.steps.find(step => step.uses === 'actions/setup-node@v6')?.with['node-version']).toBe("'24'")
      expect(job.steps.find(step => step.uses === 'pnpm/action-setup@v6')?.with.version).toBe('10.25.0')
      expect(job.steps.find(step => step.name === 'Install dependencies')?.run).toBe('pnpm install --frozen-lockfile')
      expect(job.steps.find(step => step.name === 'Verify managed-storage migration lineage')?.run).toBe('pnpm run check:managed-storage-lineage')
      expect(job.steps.find(step => step.id === 'ci-isolation')?.run).toBe(`node scripts/ci-runner-preflight.mjs --lane ${job.lane}`)
    }
    expect(jobSource(source, secondary.id)).toContain('runs-on: ${{ fromJSON(needs.classify-changes.outputs.heavy_runner) }}')
    expect(jobSource(source, secondary.id)).toContain(databaseSelector)
    expect(jobSource(source, secondary.id)).toContain('needs: classify-changes')
    expect(jobSource(source, 'pr-gate')).toContain('DATABASE_LIFECYCLE_RESULT: ${{ needs.architecture-database-contracts-lifecycle.result }}')
  })

  it.each(['DATABASE_RESULT', 'DATABASE_LIFECYCLE_RESULT'].flatMap(key =>
    ['failure', 'cancelled', 'skipped', '', undefined].flatMap(result =>
      ['application-database', 'application-database-browser', 'full'].map(mode => [key, result, mode] as const))))(
    'rejects required %s=%s in %s using the actual Bash gate', (key, result, mode) => {
      expect(runGate({ CI_MODE: mode, BROWSER_REQUIRED: mode === 'application-database' ? 'false' : 'true',
        BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success', [key]: result }).status).toBe(1)
    })

  it.each(['docs-only', 'production-promotion', 'application-test-build', 'application-browser'])(
    'permits both database jobs to be skipped in %s', mode => {
      expect(runGate({ CI_MODE: mode, TEST_BUILD_REQUIRED: mode === 'docs-only' ? 'false' : 'true',
        DATABASE_REQUIRED: 'false', DATABASE_RESULT: 'skipped', DATABASE_LIFECYCLE_RESULT: 'skipped',
        TEST_OWNER_SDK_RESULT: 'skipped', TEST_OWNER_SDK_LIFECYCLE_RESULT: 'skipped',
        BROWSER_REQUIRED: mode === 'application-browser' ? 'true' : 'false', BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success' }).status).toBe(0)
    })

  it('partitions all seven established owner profiles into two isolated database-selected jobs', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const jobs = extractWorkflow(workflow)
    const shard = jobs['contextual-test-owner-sdk']
    const lifecycle = jobs['contextual-test-owner-sdk-lifecycle']
    const database = jobs['architecture-database-contracts']
    const primaryProfiles = new Set(['detail', 'list', 'draft-save', 'create'])
    for (const job of [shard, lifecycle]) {
      const body = jobSource(workflow, job.id)
      expect(body).toContain('needs: classify-changes\n')
      expect(body).toContain(databaseSelector)
      expect(body).toContain('runs-on: ${{ fromJSON(needs.classify-changes.outputs.heavy_runner) }}')
      expect(job.steps.filter(step => step.run?.includes('--reviewed-head')).map(step => step.name))
        .toEqual(ownerProfiles.filter(([profile]) => primaryProfiles.has(profile) === (job === shard)).map(([, name]) => name))
      expect(job.steps.find(step => step.uses === 'supabase/setup-cli@v1')?.with.version).toBe('2.103.0')
      expect(job.steps.find(step => step.uses === 'actions/setup-node@v6')?.with['node-version']).toBe("'24'")
      expect(job.steps.find(step => step.uses === 'pnpm/action-setup@v6')?.with.version).toBe('10.25.0')
      expect(job.steps.find(step => step.name === 'Install dependencies')?.run).toBe('pnpm install --frozen-lockfile')
      expect(job.steps.find(step => step.name === 'Verify managed-storage migration lineage')?.run).toBe('pnpm run check:managed-storage-lineage')
      expect(job.steps.filter(step => step.id === 'supabase-start')).toHaveLength(1)
      expect(job.steps.filter(step => step.run === 'supabase stop --no-backup')).toHaveLength(1)
    }
    expect(lifecycle.steps.some(step => step.uses === 'actions/upload-artifact@v7')).toBe(false)
    for (const [profile, name] of ownerProfiles) {
      expect(workflow.split(`      - name: ${name}\n`)).toHaveLength(2)
      expect(database.steps.some(step => step.name === name)).toBe(false)
      const job = primaryProfiles.has(profile) ? shard : lifecycle
      const step = job.steps.find(step => step.name === name)!
      expect(job.steps.indexOf(step)).toBeGreaterThan(job.steps.findIndex(step => step.id === 'supabase-start'))
      expect(job.steps.indexOf(step)).toBeLessThan(job.steps.findIndex(step => step.run === 'supabase stop --no-backup'))
      const variable = `test_owner_${profile.replaceAll('-', '_')}`
      expect(step.run).toContain(`${variable}_head=$(git rev-parse HEAD)`)
      expect(step.run).toContain(`pnpm exec tsx scripts/check-contextual-test-owner-${profile}-lifecycle.ts --reviewed-head "$${variable}_head" --mode normal`)
      expect(step.run).toContain(`for ${variable}_mode in after-fixture before-capture; do`)
      expect(step.run).toContain(`--mode "$${variable}_mode"`)
      expect(step.run).toContain(`[[ "$${variable}_status" -eq 1 ]] || exit 1`)
      expect(step.run).toContain(`[[ "$(wc -l < "$${variable}_log" | tr -d ' ')" -eq 2 ]] || exit 1`)
      expect(step.run).toContain(`grep -Fx "FAIL forced isolated test-owner-${profile} lifecycle: \${${variable}_mode}."`)
      expect(step.run).toContain(`grep -Fx 'PASS isolated test-owner-${profile} exact teardown and unchanged canonical baseline.'`)
      expect(step.if).toBeUndefined()
      expect(step.run).not.toMatch(/continue-on-error|wait |tee |\s&\s/)
    }
    for (const name of ['Verify isolated contextual Test member-list SDK reads', 'Verify isolated contextual Test owner reorder transactions']) {
      expect([database, jobs['architecture-database-contracts-lifecycle']].flatMap(job => job.steps).filter(step => step.name === name)).toHaveLength(1)
      for (const job of [shard, lifecycle]) expect(job.steps.some(step => step.name === name)).toBe(false)
    }
    const upload = shard.steps.find(step => step.name === 'Summarize sanitized Test proof timings')!
    expect(database.steps.some(step => step.name === upload.name)).toBe(false)
    expect(workflow.split('      - name: Summarize sanitized Test proof timings\n')).toHaveLength(2)
    expect(shard.steps.indexOf(upload)).toBeGreaterThan(shard.steps.findIndex(step => step.run === 'supabase stop --no-backup'))
    const gate = jobSource(workflow, 'pr-gate')
    for (const dependency of ['classify-changes', 'architecture-database-contracts', 'architecture-database-contracts-lifecycle', 'contextual-test-owner-sdk', 'contextual-test-owner-sdk-lifecycle', 'test-and-build', 'browser-experience-matrix', 'browser-experience-dark', 'browser-pattern-lab-dark']) {
      expect(gate).toContain(`      - ${dependency}\n`)
    }
    expect(gate).toContain('TEST_OWNER_SDK_RESULT: ${{ needs.contextual-test-owner-sdk.result }}')
    expect(gate).toContain('TEST_OWNER_SDK_LIFECYCLE_RESULT: ${{ needs.contextual-test-owner-sdk-lifecycle.result }}')
    expect(gate).toContain('DATABASE_REQUIRED: ${{ needs.classify-changes.outputs.run_database }}')
  })

  it.each(['failure', 'cancelled', 'skipped', ''])('rejects a selected SDK shard ending %s in the actual aggregate gate', result => {
    const gate = runGate({ TEST_OWNER_SDK_RESULT: result })
    expect(gate.status).toBe(1)
    expect(gate.stdout).toContain('Contextual Test Owner SDK was required but ended:')
  })

  it.each(['failure', 'cancelled', 'skipped', '', undefined])('rejects a selected SDK lifecycle partition ending %s in the actual aggregate gate', result => {
    const gate = runGate({ TEST_OWNER_SDK_LIFECYCLE_RESULT: result })
    expect(gate.status).toBe(1)
    expect(gate.stdout).toContain('Contextual Test Owner SDK Lifecycle was required but ended:')
  })

  it.each(['failure', 'cancelled', 'skipped', '', undefined])('rejects a selected dark browser partition ending %s in the actual gate', result => {
    const gate = runGate({ CI_MODE: 'application-browser', DATABASE_REQUIRED: 'false', BROWSER_REQUIRED: 'true',
      BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: result, BROWSER_PATTERN_DARK_RESULT: 'success' })
    expect(gate.status).toBe(1)
    expect(gate.stdout).toContain('Browser Experience Matrix Dark was required but ended:')
  })

  it.each(['failure', 'cancelled', 'skipped', '', undefined].flatMap(result =>
    ['application-browser', 'application-database-browser', 'full'].map(mode => [result, mode] as const)))(
    'rejects dark Pattern Lab result=%s in %s using the actual Bash gate', (result, mode) => {
      const gate = runGate({ CI_MODE: mode, DATABASE_REQUIRED: mode === 'application-browser' ? 'false' : 'true',
        BROWSER_REQUIRED: 'true', BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: result })
      expect(gate.status).toBe(1)
      expect(gate.stdout).toContain('Browser Pattern Lab Dark was required but ended:')
    })

  it.each(['skipped', 'failure', 'cancelled', '', undefined].flatMap(result =>
    ['docs-only', 'production-promotion', 'application-test-build', 'application-database'].map(mode => [result, mode] as const)))(
    'allows unselected dark Pattern Lab result=%s in %s', (result, mode) => {
      expect(runGate({ CI_MODE: mode, TEST_BUILD_REQUIRED: mode === 'docs-only' ? 'false' : 'true',
        DATABASE_REQUIRED: mode === 'application-database' ? 'true' : 'false', BROWSER_PATTERN_DARK_RESULT: result }).status).toBe(0)
    })

  it('preserves the full configured browser inventory with only independent auth setup repeated', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
    const jobs = extractWorkflow(readFileSync(workflowPath, 'utf8'))
    const commands = ['browser-pattern-lab-dark'].map(id => {
      const runs = jobs[id].steps.filter(step => step.run?.startsWith('pnpm e2e:ci'))
      expect(runs).toHaveLength(1)
      return runs[0].run!.split(/\s+/).slice(2)
    })
    expect(jobs['browser-experience-dark'].steps.filter(step => step.run === 'node scripts/ci-browser-dark-partitions.mjs')).toHaveLength(1)
    expect(jobs['browser-experience-matrix'].steps.filter(step => step.run === 'node scripts/ci-browser-light-partitions.mjs')).toHaveLength(1)
    commands.unshift(['--project=chromium-desktop', '--project=chromium-mobile-light', '--project=pattern-lab-desktop-light', '--project=pattern-lab-mobile-light'], ['--project=chromium-desktop-dark', '--project=chromium-mobile-dark'])
    const lightPartitions = spawnSync('node', ['scripts/ci-browser-light-partitions.mjs', '--verify-only'], { encoding: 'utf8', timeout: 90_000 })
    expect(lightPartitions.status, lightPartitions.stderr).toBe(0)
    expect(lightPartitions.stdout).toMatch(/partitions of (?:\d+, ){6}\d+; required setup repeats for each partition; lifecycle runs alone/)
    const partitions = spawnSync('node', ['scripts/ci-browser-dark-partitions.mjs', '--verify-only'], { encoding: 'utf8', timeout: 90_000 })
    expect(partitions.status, partitions.stderr).toBe(0)
    const inventory = (flags: string[]) => {
      const result = spawnSync('pnpm', ['exec', ...pkg.scripts['e2e:ci'].split(/\s+/), '--list', '--reporter=json', ...flags],
        { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024, env: { ...process.env, CI: 'true' } })
      expect(result.status, result.stderr).toBe(0)
      type Suite = { title?: string; suites?: Suite[]; specs?: { file: string; line: number; column: number; title: string; tests: { projectName: string }[] }[] }
      const rows: string[] = []
      const visit = (suite: Suite, parents: string[] = []) => {
        const titles = suite.title ? [...parents, suite.title] : parents
        for (const spec of suite.specs ?? []) for (const test of spec.tests) rows.push(JSON.stringify([test.projectName, spec.file, spec.line, spec.column, ...titles, spec.title]))
        for (const child of suite.suites ?? []) visit(child, titles)
      }
      visit(JSON.parse(result.stdout) as Suite)
      expect(rows.length).toBeGreaterThan(0)
      expect(new Set(rows).size).toBe(rows.length)
      return rows
    }
    const full = inventory([]), light = inventory(commands[0]), dark = inventory(commands[1]), patternDark = inventory(commands[2])
    expect([...new Set([...light, ...dark, ...patternDark])].sort()).toEqual([...full].sort())
    const repeated = light.filter(row => dark.includes(row))
    expect(repeated.sort()).toEqual(full.filter(row => JSON.parse(row)[0] === 'setup').sort())
    expect(patternDark.filter(row => light.includes(row) || dark.includes(row))).toEqual([])
    expect(full).toHaveLength(694)
    expect(light.length + dark.length + patternDark.length).toBe(696)
    expect(commands.flat().every(flag => /^--project=[a-z-]+$/.test(flag))).toBe(true)
  }, 180_000)

  it.each([
    ['--shard=0'], ['--shard=3'], ['--shard=01'], ['--shard=1/2'], ['--shard'], ['--shard', '1'],
    ['--shard=1', '--shard=1'], ['--shard=1', '--shard=2'], ['--verify-only', '--verify-only'],
    ['--verify-only', '--unknown'], ['--shard=2', '--unknown'], [''],
  ])('rejects invalid browser partition arguments %j before listing or executing tests', (...args) => {
    const dir = mkdtempSync(join(tmpdir(), 'pika-light-arguments-test-'))
    try {
      writeFileSync(join(dir, 'pnpm'), '#!/bin/sh\necho UNEXPECTED_PNPM_CALL\nexit 99\n', { mode: 0o755 })
      for (const theme of ['light', 'dark']) {
        const result = spawnSync('node', [`scripts/ci-browser-${theme}-partitions.mjs`, ...args], {
          encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
        })
        expect(result.status).not.toBe(0)
        expect(result.stderr).toContain('Unexpected arguments')
        expect(result.stdout).toBe('')
      }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it.each(['light', 'dark'])('preserves all %s invocations in complete disjoint opt-in shards', theme => {
    const dir = mkdtempSync(join(tmpdir(), 'pika-light-isolation-test-'))
    try {
      const pnpm = spawnSync('which', ['pnpm'], { encoding: 'utf8' }).stdout.trim()
      expect(pnpm).not.toBe('')
      writeFileSync(join(dir, 'pnpm'), `#!/bin/sh
case " $* " in *" --list "*) exec "$REAL_PNPM" "$@" ;; esac
for arg in "$@"; do
  case "$arg" in --test-list=*) path="\${arg#--test-list=}"; cp "$path" "$CAPTURE_DIR/$(basename "$path")"
    printf '%s' "$PIKA_WARM_BROWSER_FIXTURES" > "$CAPTURE_DIR/$(basename "$path").warm" ;; esac
done
`, { mode: 0o755 })
      const run = (args: string[], ids: number[]) => {
        const capture = mkdtempSync(join(dir, 'capture-'))
        const result = spawnSync('node', [`scripts/ci-browser-${theme}-partitions.mjs`, ...args], {
          encoding: 'utf8', timeout: 90_000, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REAL_PNPM: pnpm, CAPTURE_DIR: capture },
        })
        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout.match(new RegExp(`^Running ${theme} partition (\\d+)/${theme === 'dark' ? 4 : 7}$`, 'gm'))?.map(line => Number(line.match(/partition (\d+)/)![1]))).toEqual(ids)
        const names = readdirSync(capture).filter(name => !name.endsWith('.warm')).sort()
        expect(names).toEqual(ids.map(id => `part-${id}.txt`))
        const partitions = names.map(name => readFileSync(join(capture, name), 'utf8').trim().split('\n'))
        const warmups = names.map(name => readFileSync(join(capture, name + '.warm'), 'utf8'))
        const targets = theme === 'dark' ? [
          ['experience-matrix.spec.ts > Calendar day interaction >', 'calendar'],
          ['experience-matrix.spec.ts > student Grades continuity >', 'grades'],
          ['experience-matrix.spec.ts > preserves student Daily layout with long past logs', 'daily'],
          ['experience-matrix.spec.ts > student experience matrix >', 'classDays'],
          ['experience-matrix.spec.ts > Teacher settings clipboard feedback >', 'settings'],
        ] : [
          ['account-menu-hydration.ui-pattern-lab.spec.ts', 'menu'],
          ['experience-matrix.spec.ts > student Grades continuity >', 'grades'],
          ['experience-matrix.spec.ts > Teacher settings clipboard feedback >', 'settings'],
        ]
        expect(warmups).toEqual(partitions.map(part => targets.filter(([title]) => part.some(row => row.includes(title))).map(([, key]) => key).join(',')))
        if (!args.length) expect(warmups.filter(Boolean).join(',').split(',').sort()).toEqual(targets.map(([, key]) => key).sort())
        const records = result.stdout.split('\n').filter(line => line.startsWith(`BROWSER_${theme.toUpperCase()}_INVENTORY `))
        expect(records).toHaveLength(1)
        const record = JSON.parse(records[0].slice(records[0].indexOf(' ') + 1))
        expect(record).toEqual({ version: 1, inventorySha256: expect.stringMatching(/^[a-f0-9]{64}$/),
          totalTestCount: expect.any(Number), selectedTestCount: partitions.flat().length,
          partitionIds: ids, partitionTestCounts: partitions.map(part => part.length) })
        return { partitions, record }
      }
      const ids = theme === 'dark' ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6, 7]
      const { partitions, record } = run([], ids)
      expect(partitions).toHaveLength(ids.length)
      if (theme === 'light') {
        expect(partitions[4]).toHaveLength(3)
        expect(partitions[4].every(row => row.includes('test-lifecycle-ci.spec.ts'))).toBe(true)
        expect(partitions.filter((_, index) => index !== 4).flat().some(row => row.includes('test-lifecycle-ci.spec.ts'))).toBe(false)
      }
      const left = theme === 'dark' ? [1, 2] : [1, 3, 5]
      const right = theme === 'dark' ? [3, 4] : [2, 4, 6, 7]
      const first = run(['--shard=1'], left)
      const second = run(['--shard=2'], right)
      expect(first.partitions).toEqual(left.map(id => partitions[id - 1]))
      expect(second.partitions).toEqual(right.map(id => partitions[id - 1]))
      expect(first.record.inventorySha256).toBe(record.inventorySha256)
      expect(second.record.inventorySha256).toBe(record.inventorySha256)
      expect(first.record.totalTestCount).toBe(record.totalTestCount)
      expect(second.record.totalTestCount).toBe(record.totalTestCount)
      expect(first.record.selectedTestCount + second.record.selectedTestCount).toBe(record.totalTestCount)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }, 240_000)

  it.each(['dark', 'light'])('fails before %s browser execution when a partition selects the wrong inventory', mode => {
    const dir = mkdtempSync(join(tmpdir(), 'pika-dark-inventory-test-'))
    try {
      const spec = (title: string, line: number, projects: string[]) => ({ title, file: 'experience-matrix.spec.ts', line, column: 1, tests: projects.map(projectName => ({ projectName })) })
      const projects = mode === 'dark' ? ['chromium-desktop-dark', 'chromium-mobile-dark'] : ['chromium-desktop', 'chromium-mobile-light', 'pattern-lab-desktop-light', 'pattern-lab-mobile-light']
      const inventory = { suites: [
        { specs: [{ title: 'auth', file: 'auth.setup.ts', line: 1, column: 1, tests: [{ projectName: 'setup' }] }] },
        { specs: [1, 2, 3, 4].map(n => spec(`test ${n}`, n, projects)) },
        { specs: [{ ...spec('lifecycle', 1, projects), file: 'test-lifecycle-ci.spec.ts' }] },
        { specs: [{ ...spec('after', 1, projects), file: 'ui-pattern-lab.spec.ts' }] },
      ] }
      writeFileSync(join(dir, 'inventory.json'), JSON.stringify(inventory))
      writeFileSync(join(dir, 'pnpm'), '#!/bin/sh\ncase " $* " in *" --list "*) cat "$FAKE_INVENTORY" ;; *) exit 99 ;; esac\n', { mode: 0o755 })
      const result = spawnSync('node', [`scripts/ci-browser-${mode}-partitions.mjs`], {
        encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_INVENTORY: join(dir, 'inventory.json') },
      })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toMatch(/Partition 1 inventory mismatch|Unexpected chromium-desktop inventory/)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('accepts complete selected evidence and preserves documented unselected modes', () => {
    expect(runGate().status).toBe(0)
    for (const [mode, required] of [['docs-only', 'false'], ['production-promotion', 'true'], ['application-test-build', 'true']]) {
      expect(runGate({ CI_MODE: mode, TEST_BUILD_REQUIRED: required, DATABASE_REQUIRED: 'false',
        DATABASE_RESULT: 'skipped', TEST_OWNER_SDK_RESULT: 'skipped', TEST_OWNER_SDK_LIFECYCLE_RESULT: 'skipped' }).status).toBe(0)
    }
    expect(runGate({ CI_MODE: 'full', BROWSER_REQUIRED: 'true', BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success' }).status).toBe(0)
  })

  it.each(['CLASSIFY_RESULT', 'TEST_BUILD_RESULT', 'DATABASE_RESULT', 'BROWSER_RESULT', 'CI_EVENT_ELIGIBLE'])(
    'retains aggregate rejection for %s after sharding', key => {
      const gate = runGate({ CI_MODE: 'full', BROWSER_REQUIRED: 'true', BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success',
        [key]: key === 'CI_EVENT_ELIGIBLE' ? 'false' : 'failure' })
      expect(gate.status).toBe(1)
    },
  )

  it('selects the appearance job from the trusted base for a ready same-repository main PR', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const classify = jobSource(workflow, 'classify-changes')
    const eligibility = jobSource(workflow, 'appearance-classify')
    const appearance = jobSource(workflow, 'appearance-checks')
    const gate = jobSource(workflow, 'pr-gate')

    expect(eligibility).toContain("github.event.action == 'ready_for_review'")
    expect(eligibility).toContain("github.event.pull_request.base.ref == 'main'")
    expect(eligibility).toContain('github.event.pull_request.head.repo.full_name == github.repository')
    expect(eligibility).toContain('git show "$APPEARANCE_BASE:scripts/$policy"')
    expect(eligibility).toContain('git rev-parse refs/remotes/origin/main')
    expect(eligibility).toContain('persist-credentials: false')
    expect(eligibility).toContain('pnpm install --frozen-lockfile --ignore-scripts')
    expect(eligibility).toContain('node "$APPEARANCE_POLICY_DIR/classify-appearance-ci.mjs" classify')
    expect(eligibility).not.toContain('run: node scripts/')
    expect(classify).toContain('needs: appearance-classify')
    const guardedOutputs = ['mode', 'run_test_build', 'run_database', 'run_browser',
      'appearance_selection', 'appearance_calendar', 'appearance_join']
    for (const output of guardedOutputs) {
      const expression = classify.split(`      ${output}: >-\n`)[1]?.split(/\n {0,6}\S/)[0] ?? ''
      expect(expression).toContain("needs.appearance-classify.result == 'success'")
      expect(expression).toContain("steps.classify.outputs.mode == 'application-browser'")
      expect(expression).toContain('needs.appearance-classify.outputs.')
    }
    expect(classify).not.toContain('APPEARANCE_SELECTION:')
    expect(appearance).toContain(jobStatus)
    expect(classify).not.toContain('APPEARANCE_POLICY_DIR')
    expect(appearance).toContain('uses: ./.github/workflows/appearance-checks.yml')
    expect(appearance).not.toContain('secrets:')
    expect(gate).toContain('- appearance-checks')
    expect(gate).toContain('APPEARANCE_RESULT: ${{ needs.appearance-checks.result }}')
  })

  it('preserves each selected downstream lane if optional appearance classification is skipped or fails', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    expect(jobSource(workflow, 'classify-changes')).toContain("!cancelled() &&")
    expect(jobSource(workflow, 'test-and-build')).toContain(`if: \${{ ${jobStatus} }}`)
    for (const id of ['architecture-database-contracts', 'architecture-database-contracts-lifecycle',
      'contextual-test-owner-sdk', 'contextual-test-owner-sdk-lifecycle']) {
      expect(jobSource(workflow, id)).toContain(databaseSelector)
    }
    for (const id of ['browser-experience-matrix', 'browser-experience-dark', 'browser-pattern-lab-dark']) {
      expect(jobSource(workflow, id)).toContain(browserSelector)
    }
    expect(jobSource(workflow, 'appearance-checks')).toContain(jobStatus)
  })

  const appearanceGate = {
    CI_MODE: 'appearance-only', TEST_BUILD_REQUIRED: 'false', DATABASE_REQUIRED: 'false',
    APPEARANCE_SELECTION: 'gate', APPEARANCE_CALENDAR: 'true', APPEARANCE_RESULT: 'success',
  }

  it.each([['true', 'false'], ['false', 'true'], ['true', 'true']])(
    'accepts required appearance evidence with Calendar=%s and Join=%s', (calendar, join) => {
      expect(runGate({ ...appearanceGate, APPEARANCE_CALENDAR: calendar, APPEARANCE_JOIN: join }).status).toBe(0)
    },
  )

  it.each(['failure', 'cancelled', 'skipped', '', undefined])(
    'blocks the required gate for appearance result %s', result => {
      expect(runGate({ ...appearanceGate, APPEARANCE_RESULT: result }).status).toBe(1)
    },
  )

  it('rejects inconsistent appearance eligibility and still requires the workflow contracts', () => {
    for (const invalid of [
      { APPEARANCE_CALENDAR: 'false' }, { APPEARANCE_SELECTION: 'skip' },
      { APPEARANCE_SELECTION: 'shadow' }, { APPEARANCE_JOIN: '' },
      { TEST_BUILD_REQUIRED: 'true' }, { TEST_BUILD_RESULT: 'skipped' },
      { DATABASE_REQUIRED: 'true' }, { BROWSER_REQUIRED: 'true' },
    ]) expect(runGate({ ...appearanceGate, ...invalid }).status).toBe(1)
  })

  it('keeps shadow failure advisory and requires the broad browser evidence', () => {
    const shadow = {
      CI_MODE: 'application-browser', DATABASE_REQUIRED: 'false', BROWSER_REQUIRED: 'true',
      BROWSER_RESULT: 'success', BROWSER_DARK_RESULT: 'success', BROWSER_PATTERN_DARK_RESULT: 'success',
      APPEARANCE_SELECTION: 'shadow', APPEARANCE_JOIN: 'true', APPEARANCE_RESULT: 'failure',
    }
    expect(runGate(shadow).status).toBe(0)
    expect(runGate({ ...shadow, BROWSER_RESULT: 'skipped' }).status).toBe(1)
    expect(runGate({ ...shadow, APPEARANCE_SELECTION: 'gate' }).status).toBe(1)
  })

  it('keeps all fresh Test pilot modes and failure receipts while collecting only sanitized timings', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    for (const profile of ['detail', 'list']) {
      const step = workflow.split(`      - name: Verify isolated contextual Test owner-${profile} SDK reads`)[1]?.split('      - name:')[0]
      expect(step).toContain(`--mode normal --timings-path "$proof_timings_dir/test-owner-${profile}-normal.json"`)
      expect(step).toContain(`for test_owner_${profile}_mode in after-fixture before-capture; do`)
      expect(step).toContain(`--mode "$test_owner_${profile}_mode" --timings-path`)
      expect(step).toContain(`[[ "$test_owner_${profile}_status" -eq 1 ]] || exit 1`)
      expect(step).toContain(`wc -l < "$test_owner_${profile}_log"`)
      expect(step).toContain('" -eq 2 ]] || exit 1')
      expect(step).toContain(`PASS isolated test-owner-${profile} exact teardown and unchanged canonical baseline.`)
      expect(step).not.toMatch(/continue-on-error|wait |tee |\s&\s/)
    }
    const upload = workflow.split('      - name: Summarize sanitized Test proof timings')[1]?.split('\n  test-and-build:')[0]
    expect(upload).toContain('if: always()')
    expect(upload).toContain('run: node scripts/ci-diagnostics.mjs proof-summary')
    expect(upload).not.toMatch(/startup|\.log|workdir/)
  })
  it('requires a separate serial integrated SDK rehearsal and exact forced-cleanup receipts', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify isolated contextual Assignment integrated SDK effects and private delivery'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('assignment_integrated_head=$(git rev-parse HEAD)')
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-assignment-learner-integrated-lifecycle.ts --reviewed-head "$assignment_integrated_head" --mode normal')
    expect(step).toContain('for assignment_integrated_mode in after-fixture before-capture; do')
    expect(step).toContain('--mode "$assignment_integrated_mode" > "$assignment_integrated_log" 2>&1 || assignment_integrated_status=$?')
    expect(step).toContain('[[ "$assignment_integrated_status" -eq 1 ]] || exit 1')
    expect(step).toContain('[[ "$(wc -l < "$assignment_integrated_log" | tr -d \' \')" -eq 2 ]] || exit 1')
    expect(step).toContain('chmod 600 "$assignment_integrated_log"')
    expect(step).toContain("trap 'rm -f -- \"$assignment_integrated_log\"' EXIT")
    expect(step).toContain('grep -Fx "FAIL forced isolated assignment-learner-integrated lifecycle: ${assignment_integrated_mode}."')
    expect(step).toContain("grep -Fx 'PASS isolated assignment-learner-integrated exact teardown and unchanged canonical baseline.'")
    expect(step).not.toMatch(/continue-on-error|wait |tee |\s&\s/)
    expect(workflow.indexOf('      - name: Verify contextual Assignment inline-image locked Classwork reads')).toBeLessThan(workflow.indexOf(name))
    expect(workflow.indexOf(name)).toBeLessThan(workflow.indexOf('      - name: Verify contextual Daily Log save atomicity and privileges'))
  })
  it('requires locked inline-image reads after supplemental visibility contracts', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify contextual Assignment inline-image locked Classwork reads'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('run: bash scripts/check-contextual-assignment-inline-read-classwork-database.sh')
    expect(step).not.toMatch(/continue-on-error|wait |tee |\s&\s/)
    expect(workflow.indexOf('      - name: Verify contextual assignment-member supplemental visibility')).toBeLessThan(workflow.indexOf(name))
    expect(workflow.indexOf(name)).toBeLessThan(workflow.indexOf('      - name: Verify contextual Daily Log save atomicity and privileges'))
  })
  it('requires supplemental learner visibility checks after member Classwork contracts', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify contextual assignment-member supplemental visibility'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('run: bash scripts/check-contextual-assignment-member-supplement-visibility-database.sh')
    expect(step).not.toMatch(/continue-on-error|wait |tee |\s&\s/)
    expect(workflow.indexOf('      - name: Verify contextual assignment-member locked Classwork concealment')).toBeLessThan(workflow.indexOf(name))
    expect(workflow.indexOf(name)).toBeLessThan(workflow.indexOf('      - name: Verify contextual Daily Log save atomicity and privileges'))
  })
  it('requires locked member Classwork rollback checks after the existing save proof', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify contextual assignment-member locked Classwork concealment'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('run: bash scripts/check-contextual-assignment-member-classwork-database.sh')
    expect(step).not.toMatch(/continue-on-error|wait |tee |\s&\s/)
    expect(workflow.indexOf('      - name: Verify contextual learner assignment-save atomicity and privileges')).toBeLessThan(workflow.indexOf(name))
    expect(workflow.indexOf(name)).toBeLessThan(workflow.indexOf('      - name: Verify contextual Daily Log save atomicity and privileges'))
  })
  it('requires locked Classwork open rollback checks after the existing atomicity proof', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify contextual assignment-open locked Classwork concealment'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('run: bash scripts/check-contextual-assignment-open-classwork-database.sh')
    expect(step).not.toMatch(/continue-on-error|wait |tee |\s&\s/)
    expect(workflow.indexOf('      - name: Verify contextual learner assignment-open atomicity and privileges')).toBeLessThan(workflow.indexOf(name))
    expect(workflow.indexOf(name)).toBeLessThan(workflow.indexOf('      - name: Verify contextual learner assignment-open concurrent authorization'))
  })
  it('requires serial learner open read/projection evidence without claiming actual RPC effects', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify isolated contextual learner Assignment open projections'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('assignment_learner_open_head=$(git rev-parse HEAD)')
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-assignment-learner-open-lifecycle.ts --reviewed-head "$assignment_learner_open_head" --mode normal')
    expect(step).not.toMatch(/wait |tee |\s&\s|continue-on-error/)
    expect(workflow.indexOf('      - name: Verify isolated contextual Assignment student-detail reads')).toBeLessThan(workflow.indexOf(name))
    expect(workflow.indexOf(name)).toBeLessThan(workflow.indexOf('      - name: Verify contextual learner assignment-open atomicity and privileges'))
  })
  it('requires a serial student-detail SDK and revocation observer with no extra fixture authority', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify isolated contextual Assignment student-detail reads'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('assignment_student_detail_head=$(git rev-parse HEAD)')
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-assignment-student-detail-lifecycle.ts --reviewed-head "$assignment_student_detail_head" --mode normal')
    expect(step).not.toMatch(/wait |tee |\s&\s|continue-on-error/)
    expect(workflow.indexOf('      - name: Verify isolated contextual Assignment overview reads')).toBeLessThan(workflow.indexOf(name))
  })
  it('requires an additional serial overview SDK proof using the reviewed existing disposable fixture', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify isolated contextual Assignment overview reads'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('assignment_overview_head=$(git rev-parse HEAD)')
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-assignment-overview-lifecycle.ts --reviewed-head "$assignment_overview_head" --mode normal')
    expect(step).not.toMatch(/wait |tee |\s&\s|continue-on-error/)
    expect(workflow.indexOf('      - name: Verify isolated contextual Assignment list pagination and revocations')).toBeLessThan(workflow.indexOf(name))
  })
  it('requires isolated Assignment list runtime and both exact failed-start cleanup receipts serially', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify isolated contextual Assignment list pagination and revocations'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toContain('assignment_list_head=$(git rev-parse HEAD)')
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-assignment-list-lifecycle.ts --reviewed-head "$assignment_list_head" --mode normal')
    expect(step).toContain('for assignment_list_mode in after-fixture before-capture; do')
    expect(step).toContain('--mode "$assignment_list_mode" > "$assignment_list_log" 2>&1 || assignment_list_status=$?')
    expect(step).toContain('[[ "$assignment_list_status" -eq 1 ]] || exit 1')
    expect(step).toContain('grep -Fx "FAIL forced isolated assignment-list lifecycle: ${assignment_list_mode}."')
    expect(step).toContain("grep -Fx 'PASS isolated assignment-list exact teardown and unchanged canonical baseline.'")
    expect(step).toContain("trap 'rm -f -- \"$assignment_list_log\"' EXIT")
    expect(step).not.toMatch(/wait |tee |\s&\s|continue-on-error/)
  })
  it('requires retained consumer two-session locks and installed-SDK ACL with exact forced baseline receipts', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const step = workflow.split('      - name: Verify retained cleanup two-session locks and installed SDK ACL')[1]?.split('      - name:')[0]
    expect(step).toContain('pnpm exec tsx scripts/check-retained-roster-group-locks-database.ts\n')
    expect(step).toContain('pnpm exec tsx scripts/check-retained-roster-group-discovery-sdk.ts\n')
    expect(step).toContain('pnpm exec tsx scripts/check-retained-roster-group-discovery-sdk.ts --force-failure')
    expect(step).toContain('[[ "$group_sdk_status" -eq 1 ]]')
    expect(step).toContain("grep -Fxq 'FAIL forced retained cleanup SDK proof.'")
    expect(step).toContain("grep -Fxq 'PASS retained cleanup SDK unchanged local baseline.'")
    expect(step).not.toMatch(/wait |tee |\s&\s|continue-on-error/)
  })
  it('requires serial shared Assignment real-route proof and exact forced cleanup receipts', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Rehearse shared Assignment writes and exact failed-fixture cleanup'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    const run = 'bash scripts/rehearse-local-shared-assignment-writes.sh'
    const ack = '--ack=I_UNDERSTAND_THIS_CREATES_AND_REMOVES_ONLY_LOCAL_ASSIGNMENT_FIXTURES'
    expect(step).toContain(`${run} '${ack}' normal > "$shared_assignment_log" 2>&1`)
    expect(step).toContain("grep -Fx 'PASS shared-assignment actual routes and real RPCs; shared cohort only; old pair gates OFF'")
    for (const [mode, failure] of [
      ['after-fixture', 'FORCED_AFTER_FIXTURE'],
      ['before-capture', 'FORCED_COMMIT_BEFORE_CAPTURE'],
    ]) {
      expect(step).toContain(`${run} '${ack}' ${mode} > "$shared_assignment_log" 2>&1 || shared_assignment_status=$?`)
      expect(step).toContain(`grep -Fx 'FAIL shared-assignment ${failure}'`)
    }
    expect(step?.match(/shared_assignment_status=0/g)).toHaveLength(2)
    expect(step?.match(/\[\[ "\$shared_assignment_status" -eq 1 \]\] \|\| exit 1/g)).toHaveLength(2)
    expect(step?.split("grep -Fx 'PASS shared-assignment exact cleanup; whole-row baseline equal; zero residue; guard168 O'")).toHaveLength(4)
    expect(step).toContain("trap 'rm -f -- \"$shared_assignment_log\"' EXIT")
    expect(step).not.toMatch(/wait |tee |\s&\s/)
    expect(workflow.indexOf('      - name: Rehearse contextual Assignment routes against local Supabase')).toBeLessThan(workflow.indexOf(name))
  })

  it('requires group consumer rollback and exact intentional post-teardown failure', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const step = workflow.split('      - name: Verify retained roster group consumer rollback contracts')[1]?.split('      - name:')[0]
    expect(step).toContain('bash scripts/check-retained-roster-group-cleanup-database.sh\n')
    expect(step).toContain('bash scripts/check-retained-roster-group-cleanup-database.sh --force-failure')
    expect(step).toContain('[[ "$group_cleanup_status" -eq 1 ]]')
    expect(step).toContain("grep -Fxq 'FAIL forced retained roster group cleanup wrapper failure.'")
    expect(step).toContain("grep -Fxq 'PASS retained roster group cleanup exact teardown.'")
    expect(step).toContain("echo 'FAIL unexpected retained group forced teardown proof.'")
    expect(step).not.toContain('post-commit')
  })

  it('requires genuine roster owner SQL/SDK proofs and exact failed-fixture cleanup', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const step = workflow.split('      - name: Verify contextual roster owner writes and failed-fixture cleanup')[1]?.split('      - name:')[0]
    expect(step).toContain('bash scripts/check-contextual-roster-owner-writes-database.sh')
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-roster-owner-writes.ts\n')
    expect(step).toContain('--verify-cleanup-after-fixture')
    expect(step).toContain("grep -F 'Forced roster post-fixture cleanup proof'")
    expect(step).toContain("grep -F 'PASS exact synthetic roster owner-write cleanup, zero residual rows and global baseline counts'")
    expect(step).toContain("echo 'Expected the forced post-fixture failure'")
    expect(step).toContain('exit 1')
  })

  it('requires actual calendar owner SDK and exact failed-fixture cleanup for both proof lanes', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const sdk = workflow.split('      - name: Verify contextual calendar owner SDK and failed-fixture cleanup')[1]?.split('      - name:')[0]
    expect(sdk).toContain('pnpm exec tsx scripts/check-contextual-class-day-owner-writes.ts\n')
    expect(sdk).toContain('--verify-cleanup-after-fixture')
    expect(sdk).toContain("grep -F 'FAIL Forced calendar post-fixture cleanup proof'")
    expect(sdk).toContain("grep -F 'PASS exact synthetic calendar owner-write cleanup, zero residual rows and global baseline counts'")
    const concurrency = workflow.split('      - name: Verify contextual calendar concurrent writers')[1]?.split('      - name:')[0]
    expect(concurrency).toContain('node scripts/check-contextual-calendar-concurrency.mjs\n')
    expect(concurrency).toContain('--verify-cleanup-after-fixture')
    expect(concurrency).toContain("grep -F 'FAIL Forced calendar concurrency post-fixture cleanup proof'")
    expect(concurrency).toContain("grep -F 'PASS exact synthetic calendar concurrency cleanup, zero residual rows and global baseline counts'")
    for (const step of [sdk, concurrency]) {
      expect(step).toContain("echo 'Expected the forced post-fixture failure'")
      expect(step).toContain('exit 1')
    }
  })

  it('requires preserving removal SQL/SDK evidence and the exact failed-fixture cleanup', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const step = workflow.split('      - name: Verify contextual preserving roster removal and failed-fixture cleanup')[1]?.split('      - name:')[0]
    expect(step).toContain('bash scripts/check-contextual-roster-removal-owner-writes-database.sh')
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-roster-removal-owner-writes.ts\n')
    expect(step).toContain('--verify-cleanup-after-fixture')
    expect(step).toContain('cleanup_status=$?')
    expect(step).toContain('[[ "$cleanup_status" -eq 1 ]]')
    expect(step).toContain("grep -F 'FAIL Forced roster removal post-fixture cleanup proof (expected for --verify-cleanup-after-fixture)'")
    expect(step).toContain("grep -F 'PASS exact synthetic roster removal cleanup, zero residual rows and global baseline counts'")
    expect(step).toContain('--verify-cleanup-after-commit-before-capture')
    expect(step).toContain("grep -F 'FAIL Forced roster removal post-commit pre-capture cleanup proof (expected for --verify-cleanup-after-commit-before-capture)'")
    expect(step).toContain('--verify-cleanup-suppressed-delete-rollback')
    expect(step).toContain("grep -F 'FAIL Forced roster removal suppressed-cleanup rollback proof (expected for --verify-cleanup-suppressed-delete-rollback)'")
    expect(step).toContain("grep -F 'PASS synthetic roster removal suppressed cleanup delete rolled back all cleanup mutations, guard restored'")
  })

  it('requires detail SDK proofs and exact fixture/precapture cleanup failures', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const step = workflow.split('      - name: Verify contextual classroom detail reads and exact failed-fixture cleanup')[1]?.split('      - name:')[0]
    expect(step).toContain('pnpm exec tsx scripts/check-contextual-classroom-detail-read.ts\n')
    expect(step).toContain('--verify-cleanup-after-fixture')
    expect(step).toContain('--verify-cleanup-after-commit-before-capture')
    expect(step).toContain('[[ "$cleanup_status" -eq 1 ]]')
    expect(step).toContain("grep -F 'FAIL Forced classroom detail post-fixture cleanup proof (expected for --verify-cleanup-after-fixture)'")
    expect(step).toContain("grep -F 'FAIL Forced classroom detail post-commit pre-capture cleanup proof (expected for --verify-cleanup-after-commit-before-capture)'")
    expect(step).toContain("grep -F 'PASS exact synthetic classroom detail cleanup, zero residual rows and global baseline counts'")
  })

  it('registers serial metadata SQL/SDK proofs with complete normal and exact forced cleanup receipts', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const name = '      - name: Verify contextual classroom metadata and exact failed-fixture cleanup'
    expect(workflow.split(name)).toHaveLength(2)
    const step = workflow.split(name)[1]?.split('      - name:')[0]
    expect(step).toBeDefined()
    const sql = 'bash scripts/check-contextual-classroom-metadata-database.sh'
    const sdk = 'pnpm exec tsx scripts/check-contextual-classroom-metadata.ts'
    expect(step).toContain(sql)
    expect(step).toContain(`${sdk} > "$metadata_sdk_log"`)
    expect(step?.indexOf(sql)).toBeLessThan(step?.indexOf(sdk) ?? -1)
    for (const marker of [
      'PASS metadata rollback-only direct contracts, full owner output, genuine slug collision and suppression/substitution/late trigger faults restore metadata and both revision effects',
      'PASS metadata actual SDK both owner roles, exact normalized body/full owner hydration and strict wire failures without replay',
      'PASS metadata deterministic observed-blocking transfer/archive/slug/publication races preserve current authority and publishing invariants',
      'PASS metadata committed-write lost-response uncertainty is reported without replay and no creation entitlement is required',
    ]) expect(step).toContain(`grep -Fx '${marker}'`)
    const cleanup = "grep -Fx 'PASS exact synthetic metadata cleanup, zero residual rows and global whole-row baseline counts'"
    expect(step?.split(cleanup)).toHaveLength(4)
    expect(step?.match(/\[\[ "\$metadata_cleanup_status" -eq 1 \]\] \|\| exit 1/g)).toHaveLength(2)
    for (const [flag, failure] of [
      ['--verify-cleanup-after-fixture', 'post-fixture'],
      ['--verify-cleanup-after-commit-before-capture', 'post-commit pre-capture'],
    ]) {
      expect(step).toContain(`${sdk} ${flag} > "$metadata_cleanup_log" 2>&1 || metadata_cleanup_status=$?`)
      expect(step).toContain(`grep -Fx 'FAIL Forced metadata ${failure} cleanup proof (expected for ${flag})'`)
    }
    expect(step?.match(/metadata_cleanup_status=0/g)).toHaveLength(2)
    expect(step?.match(/="\$\(mktemp\)"/g)).toHaveLength(3)
    expect(step).toContain("trap 'rm -f -- \"$metadata_sql_log\" \"$metadata_sdk_log\" \"$metadata_cleanup_log\"' EXIT")
    expect(step).not.toMatch(/wait |tee |\s&\s/)
  })

  it('defers heavy draft checks and runs comprehensive validation on a stable ready SHA', () => {
    const workflow = readFileSync(workflowPath, 'utf8')

    expect(workflow).toMatch(
      /^  pull_request:\n    branches: \[main, production\]\n    types: \[opened, synchronize, reopened, ready_for_review, converted_to_draft\]$/m,
    )
    expect(workflow).toContain('  workflow_dispatch:')
    expect(workflow).not.toMatch(/^  push:/m)

    expect(workflow).toContain('group: ci-${{ github.event.pull_request.number || github.ref }}')
    expect(workflow).toContain('cancel-in-progress: true')
    expect(workflow).toContain("github.event.action == 'ready_for_review'")
    expect(workflow).toContain(
      'Ready pull request changed after its stable-SHA request. Convert it to draft before pushing, then mark the reviewed SHA ready again.',
    )

    expect(workflow).toContain('name: Classify Changes')
    expect(workflow).toContain('name: Architecture Database Contracts')
    expect(workflow).toContain('name: Test & Build')
    expect(workflow).toContain("'Browser Experience Matrix'")
    expect(workflow).toContain('name: PR Gate')
    expect(workflow).toContain(
      'supabase db lint --local --level error --fail-on error',
    )
  })

  it('uses a fail-closed classifier and a transition-safe aggregate gate', () => {
    const workflow = readFileSync(workflowPath, 'utf8')

    expect(workflow).toContain('node scripts/classify-ci-changes.mjs --full')
    expect(workflow).toContain('--target "$TARGET_BRANCH"')
    expect(workflow).toContain('--head-branch "$HEAD_BRANCH"')
    expect(workflow).toContain('git show-ref --verify --hash refs/remotes/origin/main')
    expect(workflow).toContain('--main-sha "$MAIN_SHA"')
    expect(workflow).toContain('--tested-sha "$GITHUB_SHA"')
    expect(workflow).toContain('--head-repository "$HEAD_REPOSITORY"')
    expect(workflow).toContain('--base-repository "$BASE_REPOSITORY"')
    expect(workflow).toContain(databaseSelector)
    expect(workflow).toContain(browserSelector)
    expect(workflow).toContain(`if: \${{ ${jobStatus} }}`)
    expect(workflow).toContain('run: pnpm run check:workflow')
    expect(workflow).toContain('Verify every selected check passed')
    expect(workflow).toContain('CI_EVENT_ELIGIBLE: ${{ github.event_name == \'workflow_dispatch\' || github.event.action == \'ready_for_review\' }}')
    expect(workflow).toContain('Invalid or inconsistent CI selectors')
    expect(workflow).toContain('TEST_BUILD_REQUIRED: ${{ needs.classify-changes.outputs.run_test_build }}')
    expect(workflow).toContain('full:true:true:true')
    expect(workflow).toContain('docs-only:false:false:false')
    expect(workflow).toContain(
      'Architecture Database Contracts were required but ended: $DATABASE_RESULT',
    )
    expect(workflow).toContain(
      'Browser Experience Matrix was required but ended: $BROWSER_RESULT',
    )
  })

  it('uses three guarded setups with every existing contract selected in its configured projects', () => {
    const workflow = readFileSync(workflowPath, 'utf8')

    expect(workflow).toContain('name: Run combined browser contracts')
    expect(workflow.match(/run: pnpm e2e:ci --project=/g)).toHaveLength(1)
    for (const id of ['browser-experience-matrix', 'browser-experience-dark', 'browser-pattern-lab-dark']) {
      const body = jobSource(workflow, id)
      expect(body).toContain(browserSelector)
      expect(body).toContain('timeout-minutes: 90')
      expect(body).toContain('run: pnpm seed')
      expect(body).toContain('pnpm exec playwright install --with-deps chromium')
      if (id === 'browser-pattern-lab-dark') {
        expect(body).toContain(`name: ${id}-failure`)
      } else {
        expect(body).toContain(`matrix.shard == 0 && '${id}-failure' || format('${id}-shard-{0}-failure', matrix.shard)`)
      }
      expect(body).toContain('path: ci-failure-diagnostics/')
      expect(body).not.toContain('path: |\n            playwright-report/')
    }
    expect(workflow).not.toContain('run: pnpm e2e:matrix')
    expect(workflow).not.toContain('run: pnpm e2e:student-purge')
    expect(workflow).not.toContain('run: pnpm e2e:archive-recovery')
  })

  it('caches immutable setup inputs without caching database safety state', () => {
    const workflow = readFileSync(workflowPath, 'utf8')

    expect(workflow).toContain('id: database-pnpm-cache')
    expect(workflow).toContain('id: browser-pnpm-cache')
    expect(workflow).toContain('id: playwright-cache')
    expect(workflow).toContain('path: ~/.cache/ms-playwright')
    expect(workflow).toContain('pnpm exec playwright install --with-deps chromium')
    expect(workflow).toContain('Database lane setup evidence')
    expect(workflow).toContain('Browser lane setup evidence')
    expect(workflow).toContain('(false means prefix restore or miss)')
    expect(workflow).toContain('Supabase remains a fresh ephemeral start and migration replay.')
    expect(workflow.match(/supabase start -x analytics,edge-runtime,functions,imgproxy,inbucket,mailpit,meta,realtime,studio,vector/g)).toHaveLength(7)
  })

  it('keeps UI policies in Test & Build and uploads coverage only for failures', () => {
    const workflow = readFileSync(workflowPath, 'utf8')

    expect(existsSync(retiredUiWorkflowPath)).toBe(false)
    expect(workflow.match(/run: pnpm run check:ui-policy/g)).toHaveLength(1)
    expect(workflow.match(/run: pnpm run check:design-policy/g)).toHaveLength(1)
    expect(workflow).toContain('name: "Check No dark: Classes in App Code"')
    expect(workflow).toMatch(
      /- name: Upload bounded failure diagnostics\n\s+if: failure\(\) && steps\.failure-diagnostics\.outcome == 'success'\n\s+uses: actions\/upload-artifact@v7/,
    )
  })
})


describe('bounded CI failure evidence', () => {
  it('uploads only prepared failure diagnostics with a one-day lifetime', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const jobs = extractWorkflow(workflow)
    expect(workflow.match(/uses: actions\/upload-artifact@v7/g)).toHaveLength(4)
    for (const id of ['test-and-build', 'browser-experience-matrix', 'browser-experience-dark', 'browser-pattern-lab-dark']) {
      const steps = jobs[id].steps
      const upload = steps.find(step => step.uses === 'actions/upload-artifact@v7')!
      const prepare = steps[steps.indexOf(upload) - 1]
      expect(prepare.name).toBe('Prepare bounded failure diagnostics')
      expect(prepare.if).toBe(id === 'test-and-build' ? "failure() && needs.classify-changes.outputs.run_test_build == 'true'" : 'failure()')
      expect(prepare.id).toBe('failure-diagnostics')
      expect(prepare.run).toBe('node scripts/ci-diagnostics.mjs collect')
      expect(upload.if).toBe("failure() && steps.failure-diagnostics.outcome == 'success'")
      expect(upload.with).toEqual({ name: `${id}-failure`, path: 'ci-failure-diagnostics/', 'retention-days': '1', 'if-no-files-found': 'ignore' })
    }
    expect(jobs['contextual-test-owner-sdk'].steps.find(step => step.name === 'Summarize sanitized Test proof timings')?.run)
      .toBe('node scripts/ci-diagnostics.mjs proof-summary')
  })

  it('bounds bytes and file count while excluding links, traces, HTML, video and oversized files', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-diagnostic-cap-'))
    try {
      mkdirSync(join(root, 'test-results'))
      const outside = join(root, 'private.txt'); writeFileSync(outside, 'private auth')
      for (let i = 0; i < 40; i++) {
        const folder = join(root, 'test-results', `case-${String(i).padStart(2, '0')}`)
        mkdirSync(folder)
        writeFileSync(join(folder, 'error-context.md'), 'x'.repeat(i === 0 ? 400_000 : 60_000))
        for (const name of ['trace.zip', 'index.html', 'video.webm']) writeFileSync(join(folder, name), 'excluded')
      }
      symlinkSync(outside, join(root, 'test-results', 'error-context.md'))
      symlinkSync(join(root, 'test-results', 'case-01'), join(root, 'test-results', 'linked'))
      collectCiDiagnostics(root)
      const output = join(root, 'ci-failure-diagnostics')
      const files = readdirSync(output)
      expect(files.length).toBeLessThanOrEqual(DIAGNOSTIC_MAX_FILES)
      expect(files.reduce((size, name) => size + statSync(join(output, name)).size, 0)).toBeLessThanOrEqual(DIAGNOSTIC_MAX_BYTES)
      expect(files.filter(name => name !== 'manifest.json').length).toBeGreaterThan(0)
      for (const name of files) expect(readFileSync(join(output, name), 'utf8')).not.toContain('private auth')
      expect(files.some(name => /trace|html|webm/.test(name))).toBe(false)
      expect(readFileSync(join(output, 'manifest.json'), 'utf8')).toContain('omitted')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('limits even tiny diagnostics to seven files plus the manifest and skips nonregular inputs', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-diagnostic-count-'))
    try {
      mkdirSync(join(root, 'test-results'))
      for (let i = 0; i < 20; i++) {
        const folder = join(root, 'test-results', `case-${i}`); mkdirSync(folder)
        if (i === 0) mkdirSync(join(folder, 'error-context.md'))
        else writeFileSync(join(folder, 'error-context.md'), 'failure')
      }
      const result = collectCiDiagnostics(root)
      expect(result.files).toBe(DIAGNOSTIC_MAX_FILES)
      expect(readdirSync(join(root, 'ci-failure-diagnostics'))).toHaveLength(DIAGNOSTIC_MAX_FILES)
      expect(result.omitted).toBeGreaterThan(0)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('handles missing inputs, refuses existing staging, and skips linked source roots', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-diagnostic-empty-'))
    try {
      collectCiDiagnostics(root)
      expect(readdirSync(join(root, 'ci-failure-diagnostics'))).toEqual(['manifest.json'])
      expect(() => collectCiDiagnostics(root)).toThrow()
      rmSync(join(root, 'ci-failure-diagnostics'), { recursive: true })
      symlinkSync(root, join(root, 'test-results'))
      collectCiDiagnostics(root)
      expect(readdirSync(join(root, 'ci-failure-diagnostics'))).toEqual(['manifest.json'])
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('renders only validated finite timing fields to a bounded job summary', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-proof-summary-'))
    try {
      const folder = join(root, 'pika-proof-timings'); mkdirSync(folder)
      writeFileSync(join(folder, 'test-owner-detail-normal.json'), JSON.stringify({ version: 1, profile: 'test-owner-detail', mode: 'normal', outcome: 'passed', durationMs: 1234, reviewedSha: 'a'.repeat(40), secret: 'NEVER EMIT', operations: [] }))
      writeFileSync(join(folder, 'test-owner-list-normal.json'), JSON.stringify({ version: 1, profile: 'test-owner-list', mode: 'normal', outcome: 'passed', durationMs: 'injection', reviewedSha: 'a'.repeat(40) }))
      writeFileSync(join(folder, 'ignored.json'), 'sensitive')
      const summary = summarizeProofTimings(root)
      expect(summary).toContain('test-owner-detail | normal | passed | 1234')
      expect(summary).not.toMatch(/NEVER EMIT|injection|sensitive/)
      expect(Buffer.byteLength(summary)).toBeLessThan(4096)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})


describe('local runner bounded evidence safety contract', () => {
  it('keeps the uploader root and every staged file visible to default hidden-file filtering', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-upload-discovery-'))
    try {
      mkdirSync(join(root, 'test-results', 'failed-case'), { recursive: true })
      writeFileSync(join(root, 'test-results', 'failed-case', 'error-context.md'), 'Failure details')
      collectCiDiagnostics(root)
      const workflow = extractWorkflow(readFileSync(workflowPath, 'utf8'))
      for (const id of ['test-and-build', 'browser-experience-matrix', 'browser-experience-dark', 'browser-pattern-lab-dark']) {
        const upload = workflow[id].steps.find(step => step.uses === 'actions/upload-artifact@v7')!
        const discovered = globSync(`${upload.with.path}**/*`, { cwd: root })
          .filter(path => !path.split(/[\\/]/).some(part => part.startsWith('.')))
          .filter(path => statSync(join(root, path)).isFile())
        expect(discovered).toHaveLength(2)
        expect(discovered).toContain(`${upload.with.path}manifest.json`)
        expect(discovered).toContain(`${upload.with.path}error-context-001.md`)
      }
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it.each([
    ['failure guard removed', (source: string) => source.replace('        if: failure()\n        run: node scripts/ci-diagnostics.mjs collect', '        if: always()\n        run: node scripts/ci-diagnostics.mjs collect')],
    ['upload preparation guard removed', (source: string) => source.replace("failure() && steps.failure-diagnostics.outcome == 'success'", 'failure()')],
    ['full report upload', (source: string) => source.replace('path: ci-failure-diagnostics/', 'path: playwright-report/')],
    ['long artifact lifetime', (source: string) => source.replace('retention-days: 1', 'retention-days: 7')],
    ['unbounded collector', (source: string) => source.replace('node scripts/ci-diagnostics.mjs collect', 'cp -R test-results ci-failure-diagnostics')],
    ['unknown artifact option', (source: string) => source.replace('if-no-files-found: ignore', 'include-hidden-files: true')],
    ['conditional summary', (source: string) => source.replace('Summarize sanitized Test proof timings\n        if: always()', 'Summarize sanitized Test proof timings\n        if: success()')],
  ])('rejects %s without silently weakening local checks', (_, mutate) => {
    expect(() => extractWorkflow(mutate(readFileSync(workflowPath, 'utf8')))).toThrow()
  })
})


describe('PR Gate compute fallback', () => {
  it.each(['failure', 'skipped', 'cancelled', ''])('keeps the actual aggregate gate closed when classification ends %s', result => {
    expect(runGate({ CLASSIFY_RESULT: result }).status).toBe(1)
  })
  it('selects classified compute only after success and uses hosted compute for absent output or failed classification', () => {
    const gate = jobSource(readFileSync(workflowPath, 'utf8'), 'pr-gate')
    const runner = gate.match(/^    runs-on: (.+)$/m)![1]
    expect(runner).toBe(`\${{ fromJSON(needs.classify-changes.result == 'success' && needs.classify-changes.outputs.heavy_runner || '["ubuntu-latest"]') }}`)
    // Evaluate this restricted, exact workflow expression with concrete job contexts.
    // GitHub's && / || operators select the same operand values as JavaScript here.
    for (const [result, output, expected] of [
      ['success', '["self-hosted","Linux","pika-ci"]', ['self-hosted', 'Linux', 'pika-ci']],
      ['success', '["ubuntu-latest"]', ['ubuntu-latest']],
      ['success', '', ['ubuntu-latest']],
      ['failure', '["self-hosted","Linux","pika-ci"]', ['ubuntu-latest']],
      ['skipped', '', ['ubuntu-latest']],
    ] as const) {
      const expression = runner.slice('\${{ fromJSON('.length, -') }}'.length)
        .replace('needs.classify-changes.result', JSON.stringify(result))
        .replace('needs.classify-changes.outputs.heavy_runner', JSON.stringify(output))
      expect(JSON.parse(Function(`return (${expression})`)())).toEqual(expected)
    }
  })
})
