import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { collectCiDiagnostics } from '../../scripts/ci-diagnostics.mjs'
import { CiProcessGroupError, executeStep, extractWorkflow, importedEnvironment, localEnvironment, parseArguments, runLane, selectPlan, shouldRun } from '../../scripts/run-ci-local.mjs'
import { serialBrowserWorkflow } from '../helpers/ci-workflow-fixtures'

const workflow = () => readFileSync(resolve('.github/workflows/ci.yml'), 'utf8')
const classworkProof = /^      - name: Verify Classwork authoring drafts and publication contracts\n[\s\S]*?(?=^      - name:)/m
const withoutClassworkProof = (source: string) => source.replace(classworkProof, '')
const withoutRepoLightDraftProof = (source: string) => withoutClassworkProof(source).replace(/^      - name: Verify RepoLight late submissions and private drafts\n[\s\S]*?(?=^      - name:)/m, '')
const withoutNotificationProof = (source: string) => withoutRepoLightDraftProof(source).replace(/^      - name: Verify student notification counts and execution privileges\n[\s\S]*?(?=^      - name:)/m, '')
const withoutHomeVisibilityProof = (source: string) => withoutNotificationProof(source).replace(/^      - name: Verify personal joined classroom home visibility and concurrency\n[\s\S]*?(?=^      - name:)/m, '')
const withoutMembershipAdoptionProof = (source: string) => withoutHomeVisibilityProof(source).replace(/^      - name: Verify current-membership attendance allocation and retained delivery\n[\s\S]*?(?=^      - name:)/m, '')
const withoutDataApiProof = (source: string) => withoutMembershipAdoptionProof(source).replace(/^      - name: Verify explicit (?:Data API migration policy|server-only Data API grants without automatic defaults)\n[\s\S]*?(?=^      - name:)/gm, '')
const withoutGuidanceAdoptionProof = (source: string) => withoutDataApiProof(source).replace(/^      - name: Verify contextual atomic classroom guidance adoption and privileges\n[\s\S]*?(?=^      - name:)/m, '')
const withoutGuidancePreviewProof = (source: string) => withoutGuidanceAdoptionProof(source).replace(/^      - name: Verify contextual dual-owner classroom guidance preview and privileges\n[\s\S]*?(?=^      - name:)/m, '')
const withoutClassroomGuidanceProof = (source: string) => withoutGuidancePreviewProof(source).replace(/^      - name: Verify contextual owner frozen classroom authoring guidance and privileges\n[\s\S]*?(?=^      - name:)/m, '')
const withoutClassroomReorderProof = (source: string) => withoutClassroomGuidanceProof(source).replace(/^      - name: Verify contextual owner classroom list reorder transactions and privileges\n[\s\S]*?(?=^      - name:)/m, '')
const withoutReportProof = (source: string) => withoutClassroomReorderProof(source).replace(/^      - name: Verify contextual owner Daily Log attendance report snapshot and privileges\n[\s\S]*?(?=^      - name:)/m, '')
const withoutSessionProof = (source: string) => withoutReportProof(source).replace(/^      - name: Verify contextual owner attendance session snapshot and privileges\n[\s\S]*?(?=^      - name:)/m, '')

describe('Supabase image registry parity', () => {
  it('inherits the explicit registry before setup and throughout every local lane', async () => {
    const source = workflow()
    expect(source).toContain('env:\n  SUPABASE_INTERNAL_IMAGE_REGISTRY: ghcr.io\n')
    const jobs = Object.values(extractWorkflow(source))
    expect(jobs.filter(job => job.steps.some(step => step.uses === 'supabase/setup-cli@v1'))).toHaveLength(7)
    const directory = mkdtempSync(join(tmpdir(), 'pika-ci-registry-test-'))
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      for (const job of jobs) {
        expect(job.env.SUPABASE_INTERNAL_IMAGE_REGISTRY).toBe('ghcr.io')
        const seen: string[] = []
        expect(await runLane(job, directory, directory, { SUPABASE_INTERNAL_IMAGE_REGISTRY: 'caller.invalid' }, {
          execute: async (_script: string, _cwd: string, env: Record<string, string>, _child: unknown, path: string) => {
            seen.push(env.SUPABASE_INTERNAL_IMAGE_REGISTRY)
            writeFileSync(path, 'fake executor receipt\n')
            return 0
          },
        })).toBe(false)
        expect(seen.length).toBeGreaterThan(1)
        expect(new Set(seen)).toEqual(new Set(['ghcr.io']))
      }
    } finally {
      log.mockRestore()
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each([
    '  SUPABASE_INTERNAL_IMAGE_REGISTRY: docker.io',
    '  SUPABASE_INTERNAL_IMAGE_REGISTRY: ${{ vars.REGISTRY }}',
    '  NODE_OPTIONS: --require=unreviewed',
    '  SUPABASE_INTERNAL_IMAGE_REGISTRY: ghcr.io\n  SUPABASE_INTERNAL_IMAGE_REGISTRY: ghcr.io',
  ])('rejects unsupported workflow environment %s', entry => {
    expect(() => extractWorkflow(workflow().replace('  SUPABASE_INTERNAL_IMAGE_REGISTRY: ghcr.io', entry))).toThrow()
  })

  it.each(['job', 'step'])('rejects a %s override of the shared registry', scope => {
    const source = scope === 'job'
      ? workflow().replace('      E2E_BASE_URL:', '      SUPABASE_INTERNAL_IMAGE_REGISTRY: ghcr.io\n      E2E_BASE_URL:')
      : workflow().replace('        uses: supabase/setup-cli@v1', '        env:\n          SUPABASE_INTERNAL_IMAGE_REGISTRY: ghcr.io\n        uses: supabase/setup-cli@v1')
    expect(() => extractWorkflow(source)).toThrow()
  })
})

describe('explicit Data API grant proof inventory', () => {
  it('preserves the complete historical inventory and adds one runtime proof', () => {
    const current = selectPlan(extractWorkflow(withoutMembershipAdoptionProof(workflow())), 'database')[0]
    const historical = selectPlan(extractWorkflow(withoutDataApiProof(workflow())), 'database')[0]
    expect(current.steps.filter(step => !step.name.startsWith('Verify explicit '))).toEqual(historical.steps)
    expect(current.steps.filter(step => step.run === 'bash scripts/check-data-api-grants-database.sh')).toHaveLength(1)
  })
  it.each(['missing', 'changed-command', 'conditional', 'duplicate'])('rejects a %s runtime grant proof', defect => {
    const source = workflow()
    const block = source.match(/^      - name: Verify explicit server-only Data API grants without automatic defaults\n[\s\S]*?(?=^      - name:)/m)![0]
    const replacement = defect === 'missing' ? '' : defect === 'duplicate' ? block + block
      : defect === 'conditional' ? block.replace('\n        run:', '\n        if: success()\n        run:')
      : block.replace('check-data-api-grants-database.sh', 'check-data-api-grants-database.sh --skip')
    expect(() => extractWorkflow(source.replace(block, replacement))).toThrow()
  })
})

describe('attendance membership proof inventory', () => {
  it('adds only the complete isolated proof while retaining the exact historical inventory', () => {
    const current = selectPlan(extractWorkflow(withoutHomeVisibilityProof(workflow())), 'database')[0]
    const historical = selectPlan(extractWorkflow(withoutMembershipAdoptionProof(workflow())), 'database')[0]
    const command = 'bash scripts/check-attendance-membership-adoption-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(historical.steps)
  })
  it.each(['changed-command', 'conditional', 'duplicate', 'renamed'])('rejects %s isolated membership proof', defect => {
    const source = workflow()
    const block = source.match(/^      - name: Verify current-membership attendance allocation and retained delivery\n[\s\S]*?(?=^      - name:)/m)![0]
    const replacement = defect === 'duplicate' ? block + block
      : defect === 'conditional' ? block.replace('\n        run:', '\n        if: success()\n        run:')
      : defect === 'renamed' ? block.replace('allocation and retained delivery', 'renamed proof')
      : block.replace('adoption-database.sh', 'adoption-database.sh --skip')
    expect(() => extractWorkflow(source.replace(block, replacement))).toThrow()
  })
})

describe('personal joined-home visibility proof inventory', () => {
  it('adds the isolated visibility proof while preserving the historical inventory', () => {
    const current = selectPlan(extractWorkflow(withoutNotificationProof(workflow())), 'database')[0]
    const historical = selectPlan(extractWorkflow(withoutHomeVisibilityProof(workflow())), 'database')[0]
    const command = 'bash scripts/check-classroom-home-visibility-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(historical.steps)
  })
  it.each(['changed-command', 'conditional', 'duplicate', 'renamed'])('rejects %s visibility proof', defect => {
    const source = workflow()
    const block = source.match(/^      - name: Verify personal joined classroom home visibility and concurrency\n[\s\S]*?(?=^      - name:)/m)![0]
    const replacement = defect === 'duplicate' ? block + block
      : defect === 'conditional' ? block.replace('\n        run:', '\n        if: success()\n        run:')
      : defect === 'renamed' ? block.replace('visibility and concurrency', 'renamed proof')
      : block.replace('visibility-database.sh', 'visibility-database.sh --skip')
    expect(() => extractWorkflow(source.replace(block, replacement))).toThrow()
  })
})

describe('student notification proof inventory', () => {
  it('adds the exact proof to the previous complete inventory', () => {
    const current = selectPlan(extractWorkflow(withoutRepoLightDraftProof(workflow())), 'database')[0]
    const previous = selectPlan(extractWorkflow(withoutNotificationProof(workflow())), 'database')[0]
    const name = 'Verify student notification counts and execution privileges'
    expect(current.steps.filter(step => step.name === name)).toHaveLength(1)
    expect(current.steps.filter(step => step.name !== name)).toEqual(previous.steps)
  })
  it.each(['changed-command', 'conditional', 'duplicate', 'renamed', 'wrong-lane'])('rejects %s notification proof', defect => {
    const source = workflow()
    const block = source.match(/^      - name: Verify student notification counts and execution privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    const replacement = defect === 'duplicate' ? block + block
      : defect === 'conditional' ? block.replace('\n        run:', '\n        if: success()\n        run:')
      : defect === 'renamed' ? block.replace('counts and execution privileges', 'renamed proof')
      : defect === 'wrong-lane' ? '' : block.replace('-v ON_ERROR_STOP=1', '-v ON_ERROR_STOP=0')
    const changed = source.replace(block, replacement)
    expect(() => extractWorkflow(defect === 'wrong-lane'
      ? changed.replace(/(  architecture-database-contracts-lifecycle:\n[\s\S]*?)(      - name: Stop ephemeral database\n)/, `$1${block}$2`)
      : changed)).toThrow()
  })
})

describe('RepoLight late-draft proof inventory', () => {
  it('adds one exact rollback proof to the previous database inventory', () => {
    const source = withoutClassworkProof(workflow())
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(withoutRepoLightDraftProof(source)), 'database')[0]
    const name = 'Verify RepoLight late submissions and private drafts'
    expect(current.steps.filter(step => step.name === name)).toHaveLength(1)
    expect(current.steps.filter(step => step.name !== name)).toEqual(previous.steps)
    const broken = source.replace('ON_ERROR_STOP=1 < scripts/check-repolight-late-draft-database.sql',
      'ON_ERROR_STOP=0 < scripts/check-repolight-late-draft-database.sql')
    expect(() => extractWorkflow(broken)).toThrow('Canonical rollback proof is duplicated or changed')
  })
})

describe('Classwork authoring database proof inventory', () => {
  it('adds the rollback proof while preserving the previous complete inventory', () => {
    const current = selectPlan(extractWorkflow(workflow()), 'database')[0]
    const previous = selectPlan(extractWorkflow(withoutClassworkProof(workflow())), 'database')[0]
    const name = 'Verify Classwork authoring drafts and publication contracts'
    expect(current.steps.filter(step => step.name === name)).toHaveLength(1)
    expect(current.steps.filter(step => step.name !== name)).toEqual(previous.steps)
  })

  it.each(['changed-command', 'conditional', 'duplicate', 'wrong-lane'])('rejects %s Classwork proof', defect => {
    const source = workflow()
    const block = source.match(classworkProof)![0]
    const replacement = defect === 'duplicate' ? block + block
      : defect === 'conditional' ? block.replace('\n        shell:', '\n        if: success()\n        shell:')
      : defect === 'wrong-lane' ? '' : block.replace('-v ON_ERROR_STOP=1', '-v ON_ERROR_STOP=0')
    const changed = source.replace(block, () => replacement)
    expect(() => extractWorkflow(defect === 'wrong-lane'
      ? changed.replace(/(  architecture-database-contracts-lifecycle:\n[\s\S]*?)(      - name: Stop ephemeral database\n)/,
        (_match, opening, cleanup) => opening + block + cleanup)
      : changed)).toThrow('Canonical rollback proof is duplicated or changed')
  })
})

describe('recognized Supabase mail exclusion', () => {
  it('excludes mailpit in every canonical startup and refuses the ineffective old alias alone', () => {
    const source = workflow()
    expect(source.match(/supabase start -x analytics,edge-runtime,functions,imgproxy,inbucket,mailpit,meta,realtime,studio,vector/g)).toHaveLength(7)
    expect(() => extractWorkflow(source.replaceAll(',inbucket,mailpit,meta', ',inbucket,meta'))).toThrow('startup or cleanup changed')
  })
})

function combinedDatabaseWorkflow(source = workflow()) {
  const secondary = source.match(/^  architecture-database-contracts-lifecycle:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m)?.[0]
  if (!secondary) return source
  const proofStart = secondary.indexOf('      - name: Verify isolated contextual Test owner reorder transactions\n')
  const proofs = secondary.slice(proofStart, secondary.indexOf('      - name: Stop ephemeral database\n'))
  const primary = source.match(/^  architecture-database-contracts:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m)![0]
  return source.replace(primary, () => primary.replace('      - name: Stop ephemeral database\n', () => proofs + '      - name: Stop ephemeral database\n'))
    .replace(secondary, '')
    .replace('      - architecture-database-contracts-lifecycle\n', '')
    .replace('          DATABASE_LIFECYCLE_RESULT: ${{ needs.architecture-database-contracts-lifecycle.result }}\n', '')
    .replace(/          if \[\[ "\$DATABASE_REQUIRED" == "true" && "\$DATABASE_LIFECYCLE_RESULT" != "success" \]\]; then\n[\s\S]*?          fi\n/, '')
}

// Preserve the reviewed two-job browser generation separately from the family split.
function combinedDarkWorkflow(source = workflow()) {
  source = serialBrowserWorkflow(source).replace('        # Light inventory is validated before any partition executes.\n        run: node scripts/ci-browser-light-partitions.mjs', '        run: pnpm e2e:ci --project=chromium-desktop --project=chromium-mobile-light --project=pattern-lab-desktop-light --project=pattern-lab-mobile-light')
  return source.replace(/^  browser-pattern-lab-dark:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m, '')
    .replace('run: node scripts/ci-browser-dark-partitions.mjs\n',
      'run: pnpm e2e:ci --project=chromium-desktop-dark --project=chromium-mobile-dark --project=pattern-lab-desktop-dark --project=pattern-lab-mobile-dark\n')
    .replace('      - browser-pattern-lab-dark\n', '')
    .replace('          BROWSER_PATTERN_DARK_RESULT: ${{ needs.browser-pattern-lab-dark.result }}\n', '')
    .replace(/          if \[\[ "\$BROWSER_REQUIRED" == "true" && "\$BROWSER_PATTERN_DARK_RESULT" != "success" \]\]; then\n[\s\S]*?          fi\n/, '')
}

function combinedBrowserWorkflow(input = workflow()) {
  const source = combinedDarkWorkflow(input)
  return source.replace(/^  browser-experience-dark:\n[\s\S]*?(?=^  pr-gate:\n)/m, '')
    .replace(/run: pnpm e2e:ci --project=[^\n]+/, 'run: pnpm e2e:ci')
    .replace('      - browser-experience-dark\n', '')
    .replace('          BROWSER_DARK_RESULT: ${{ needs.browser-experience-dark.result }}\n', '')
    .replace(/          if \[\[ "\$BROWSER_REQUIRED" == "true" && "\$BROWSER_DARK_RESULT" != "success" \]\]; then\n[\s\S]*?          fi\n/, '')
}

function combinedSdkWorkflow(source = combinedDatabaseWorkflow()) {
  const primary = source.match(/^  contextual-test-owner-sdk:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m)![0]
  const secondary = source.match(/^  contextual-test-owner-sdk-lifecycle:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m)?.[0]
  if (!secondary) return source
  const names = ['Verify isolated contextual Test owner-detail SDK reads', 'Verify isolated contextual Test owner-list SDK reads',
    'Verify isolated contextual Test owner-draft GET transactions', 'Verify isolated contextual Test owner-draft save transactions',
    'Verify isolated contextual Test owner creation transactions', 'Verify isolated contextual pristine Test draft discard transactions',
    'Verify isolated contextual Test owner publication transactions']
  const blocks = new Map([...[primary, secondary].join('').matchAll(/^      - name: ([^\n]+)\n[\s\S]*?(?=^      - name: |^  [a-z][a-z-]*:|$(?![\s\S]))/gm)]
    .map(match => [match[1], match[0]]))
  for (const name of names) if (!blocks.has(name)) throw new Error(`Missing historical fixture profile: ${name}`)
  const combined = primary.slice(0, primary.indexOf(`      - name: ${names[0]}\n`))
    + names.map(name => blocks.get(name)!).join('')
    + primary.slice(primary.indexOf('      - name: Stop ephemeral database\n'))
  return source.replace(primary, () => combined).replace(secondary, '')
    .replace('      - contextual-test-owner-sdk-lifecycle\n', '')
    .replace('          TEST_OWNER_SDK_LIFECYCLE_RESULT: ${{ needs.contextual-test-owner-sdk-lifecycle.result }}\n', '')
    .replace(/          if \[\[ "\$DATABASE_REQUIRED" == "true" && "\$TEST_OWNER_SDK_LIFECYCLE_RESULT" != "success" \]\]; then\n[\s\S]*?          fi\n/, '')
}

// Reconstruct the original three-job layout from the unchanged proof blocks,
// without depending on Git history being available in a shallow CI checkout.
function legacyWorkflow(input = workflow(), browserSplit = false) {
  const source = browserSplit ? combinedSdkWorkflow(combinedDatabaseWorkflow(input)) : combinedBrowserWorkflow(combinedSdkWorkflow(combinedDatabaseWorkflow(input)))
  const shard = source.match(/^  contextual-test-owner-sdk:\n[\s\S]*?(?=^  test-and-build:\n)/m)![0]
  const blocks = new Map([...shard.matchAll(/^      - name: ([^\n]+)\n[\s\S]*?(?=^      - name: |$(?![\s\S]))/gm)]
    .map(match => [match[1], match[0]]))
  const reads = ['Verify isolated contextual Test owner-detail SDK reads', 'Verify isolated contextual Test owner-list SDK reads']
    .map(name => blocks.get(name)!).join('')
  const writes = ['Verify isolated contextual Test owner-draft GET transactions', 'Verify isolated contextual Test owner-draft save transactions',
    'Verify isolated contextual Test owner creation transactions', 'Verify isolated contextual pristine Test draft discard transactions',
    'Verify isolated contextual Test owner publication transactions'].map(name => blocks.get(name)!).join('')
  return source.replace(shard, '')
    .replace('      - name: Verify isolated contextual Test member-list SDK reads\n', () => reads + '      - name: Verify isolated contextual Test member-list SDK reads\n')
    .replace('      - name: Verify isolated contextual Test owner reorder transactions\n', () => writes + '      - name: Verify isolated contextual Test owner reorder transactions\n')
    .replace('  test-and-build:\n', () => blocks.get('Summarize sanitized Test proof timings')! + '  test-and-build:\n')
    .replace('      - contextual-test-owner-sdk\n', '')
    .replace('          TEST_OWNER_SDK_RESULT: ${{ needs.contextual-test-owner-sdk.result }}\n', '')
    .replace(/          if \[\[ "\$DATABASE_REQUIRED" == "true" && "\$TEST_OWNER_SDK_RESULT" != "success" \]\]; then\n[\s\S]*?          fi\n/, '')
}

describe('local canonical CI', () => {
  it.each([
    ['TERM-resistant shell', 'trap "" TERM; printf "READY\\n"; while :; do sleep 1; done'],
    ['descendant outliving shell', `node -e 'process.on("SIGTERM",()=>{}); console.log("READY"); setInterval(()=>{},1000)' & wait`],
  ])('interrupts the whole actual process group: %s', async (_, script) => {
    const directory = mkdtempSync(join(tmpdir(), 'pika-ci-cancel-test-'))
    const path = join(directory, 'step.log')
    let terminate: (() => void) | undefined
    let pid: number | undefined
    const run = executeStep(script, directory,
      localEnvironment(process.env), (child, cancel) => { if (child) pid = child.pid; if (cancel) terminate = cancel }, path,
      { terminationGraceMs: 25 })
    try {
      const deadline = Date.now() + 2_000
      while (!readFileSync(path, 'utf8').includes('READY')) {
        if (Date.now() > deadline) throw new Error('Subprocess did not become ready')
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      expect(terminate).toBeTypeOf('function')
      terminate?.()
      let timeout: ReturnType<typeof setTimeout> | undefined
      try {
        const outcome = await Promise.race([run, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Interruption did not terminate the subprocess')), 2_000)
        })])
        expect(outcome).not.toBe(0)
        expect(() => process.kill(-pid!, 0)).toThrow()
      } finally { clearTimeout(timeout) }
    } finally {
      if (pid) { try { process.kill(-pid, 'SIGKILL') } catch {} }
      await run.catch(() => {})
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('runs the complete database alias serially with fresh environment and cleanup cycles', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'pika-ci-partition-test-'))
    const jobs = selectPlan(extractWorkflow(workflow()), 'database')
    const starts: string[] = [], stops: string[] = [], preflights: string[] = []
    let active: string | null = null
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const execute = async (script: string, _cwd: string, env: Record<string, string>, _child: unknown, path: string) => {
      writeFileSync(path, 'fake executor receipt\n')
      if (script.startsWith('node scripts/ci-runner-preflight')) {
        expect(active).toBeNull(); preflights.push(script)
        expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined()
      }
      if (script.startsWith('supabase start ')) { expect(active).toBeNull(); active = script; starts.push(script) }
      if (script === 'supabase stop --no-backup') { expect(active).not.toBeNull(); active = null; stops.push(script) }
      if (script === 'node scripts/ci-diagnostics.mjs collect') {
        if (lane === failureLane && mode === 'diagnostic-failure') return 1
        collectCiDiagnostics(checkout)
      }
      if (env.GITHUB_ENV) writeFileSync(env.GITHUB_ENV, script.startsWith('supabase start ') ? 'NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\n' : '')
      return 0
    }
    try {
      for (const job of jobs) expect(await runLane(job, directory, directory, {}, { execute })).toBe(false)
      expect(jobs.map(job => job.lane)).toEqual(['database', 'database-lifecycle', 'test-owner-sdk', 'test-owner-sdk-lifecycle'])
      expect(starts).toHaveLength(4); expect(stops).toHaveLength(4); expect(preflights).toHaveLength(8)
      expect(active).toBeNull()
    } finally { log.mockRestore(); rmSync(directory, { recursive: true, force: true }) }
  })

  it('selects the explicit database partition and rejects missing jobs and unknown plans', () => {
    const jobs = extractWorkflow(workflow())
    expect(selectPlan(jobs, 'database-lifecycle').map(job => job.id)).toEqual(['architecture-database-contracts-lifecycle'])
    expect(() => selectPlan(extractWorkflow(combinedDatabaseWorkflow()), 'database-lifecycle')).toThrow('no separate database-lifecycle lane')
    expect(() => selectPlan(jobs, 'unknown')).toThrow()
    expect(() => selectPlan(jobs, 'constructor')).toThrow()
    expect(() => parseArguments(['--lane', 'constructor'])).toThrow()
    expect(() => selectPlan(jobs, 'toString')).toThrow()
    expect(() => parseArguments(['--lane', 'toString'])).toThrow()
    const damaged = { ...jobs }; delete damaged['architecture-database-contracts-lifecycle']
    expect(() => selectPlan(damaged, 'database')).toThrow()
  })

  it.each([
    ['missing job', (s: string) => s.replace(/^  architecture-database-contracts-lifecycle:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m, '')],
    ['renamed job', (s: string) => s.replace('  architecture-database-contracts-lifecycle:', '  renamed-database-lifecycle:')],
    ['duplicate job', (s: string) => { const block = s.match(/^  architecture-database-contracts-lifecycle:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m)![0]; return s.replace(block, block + block) }],
    ['missing proof', (s: string) => s.replace(/^      - name: Verify contextual Daily Log save atomicity and privileges\n[\s\S]*?(?=^      - name:)/m, '')],
    ['duplicate proof', (s: string) => { const block = s.match(/^      - name: Verify contextual Daily Log save atomicity and privileges\n[\s\S]*?(?=^      - name:)/m)![0]; return s.replace(block, block + block) }],
    ['wrong owner and order', (s: string) => { const a = s.match(/^      - name: Verify isolated contextual Test member-list SDK reads\n[\s\S]*?(?=^      - name:)/m)![0]; const b = s.match(/^      - name: Verify isolated contextual Test owner reorder transactions\n[\s\S]*?(?=^      - name:)/m)![0]; return s.replace(a, '__PROOF__').replace(b, a).replace('__PROOF__', b) }],
    ['conditional proof', (s: string) => s.replace('      - name: Verify contextual Daily Log save atomicity and privileges\n', '      - name: Verify contextual Daily Log save atomicity and privileges\n        if: success()\n')],
    ['proof outside start', (s: string) => { const block = s.match(/^      - name: Verify isolated contextual Test owner reorder transactions\n[\s\S]*?(?=^      - name:)/m)![0]; const start = s.indexOf('  architecture-database-contracts-lifecycle:'); return s.slice(0, start) + s.slice(start).replace(block, '').replace('      - name: Start ephemeral Supabase and replay migrations\n', block + '      - name: Start ephemeral Supabase and replay migrations\n') }],
    ['suffix routing drift', (s: string) => s.replace(/(architecture-database-contracts-lifecycle:[\s\S]*?)runs-on: [^\n]+/, '$1runs-on: unknown')],
    ['missing result gate mapping', (s: string) => s.replace('          DATABASE_LIFECYCLE_RESULT: ${{ needs.architecture-database-contracts-lifecycle.result }}\n', '')],
    ['preflight drift', (s: string) => s.replace('--lane database-lifecycle', '--lane database')],
    ['startup drift', (s: string) => s.replace('supabase start -x analytics,', 'supabase start -x ')],
    ['erased markers prefix only', (s: string) => s.replace(/^  architecture-database-contracts-lifecycle:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m, '').replaceAll('architecture-database-contracts-lifecycle', 'erased').replaceAll('DATABASE_LIFECYCLE_RESULT', 'ERASED')],
  ])('refuses damaged database partition %s', (_, mutate) => {
    expect(() => extractWorkflow(mutate(workflow()))).toThrow()
  })

  it.each([
    ['gate receipt owner', 'needs.browser-experience-dark.outputs.shard_one_receipt', 'needs.browser-experience-matrix.outputs.shard_one_receipt'],
    ['receipt identity', '{0}:{1}:dark:{2}:1', '{0}:{1}:{2}:1'],
    ['matrix', '{"shard":1},{"shard":2}', '{"shard":1},{"shard":1}'],
    ['failure artifact', 'browser-experience-dark-shard-{0}-failure', 'browser-experience-dark-failure'],
    ['command', 'ci-browser-dark-partitions.mjs', 'ci-browser-light-partitions.mjs'],
  ])('rejects drift in the hosted dark %s', (_, from, to) => {
    expect(() => extractWorkflow(workflow().replace(from, to))).toThrow()
  })

  it('runs the parsed hosted browser profile locally once with complete serial light and dark coverage', async () => {
    const source = workflow()
    const jobs = selectPlan(extractWorkflow(source), 'browser')
    const serial = selectPlan(extractWorkflow(serialBrowserWorkflow(source)), 'browser')
    expect(jobs.map(job => job.id)).toEqual(serial.map(job => job.id))
    expect(jobs.map(job => ({ ...job, steps: job.steps.map(({ localOverride: _override, ...step }) => step) })))
      .toEqual(serial.map(job => ({ ...job, steps: job.steps.map(({ localOverride: _override, ...step }) => step) })))
    const directory = mkdtempSync(join(tmpdir(), 'pika-ci-local-light-test-'))
    const calls: string[] = []
    let active = false
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      for (const job of jobs) {
        expect(await runLane(job, directory, directory, {}, {
          execute: async (script: string, _cwd: string, env: Record<string, string>, _child: unknown, path: string) => {
            calls.push(script)
            expect(script).not.toContain('${{')
            expect(script).not.toContain('--shard=')
            writeFileSync(path, 'fake executor receipt\n')
            if (script.startsWith('supabase start ')) { expect(active).toBe(false); active = true }
            if (script === 'supabase stop --no-backup') { expect(active).toBe(true); active = false }
            if (env.GITHUB_ENV) writeFileSync(env.GITHUB_ENV, '')
            return 0
          },
        })).toBe(false)
        expect(active).toBe(false)
      }
      expect(calls.filter(script => script === 'node scripts/ci-browser-light-partitions.mjs')).toHaveLength(1)
      expect(calls.filter(script => script === 'node scripts/ci-browser-dark-partitions.mjs')).toHaveLength(1)
      expect(calls.filter(script => script === 'pnpm seed')).toHaveLength(3)
      expect(calls.filter(script => script === 'supabase stop --no-backup')).toHaveLength(3)
      expect(jobs[0].steps.find(step => step.uses === 'actions/upload-artifact@v7')?.with.name)
        .toBe('browser-experience-matrix-failure')
    } finally { log.mockRestore(); rmSync(directory, { recursive: true, force: true }) }
  })

  it.each([
    ['advisory override', (s: string) => s.replace('continue-on-error: ${{ matrix.advisory }}', 'continue-on-error: true')],
    ['fail-fast override', (s: string) => s.replace('fail-fast: false', 'fail-fast: true')],
    ['matrix expression', (s: string) => s.replace("outputs.light_browser_mode == 'parallel'", "outputs.light_browser_mode == 'unreviewed'")],
    ['missing receipt output', (s: string) => s.replace(/^      shard_two_receipt: >-\n[\s\S]*?(?=^    env:)/m, '')],
    ['receipt shard mismatch', (s: string) => s.replace("format('{0}:{1}:{2}:2',", "format('{0}:{1}:{2}:1',")],
    ['receipt workflow identity drift', (s: string) => s.replace('github.run_id, github.sha, needs.classify-changes.outputs.light_browser_mode', 'github.run_id, github.head_ref, needs.classify-changes.outputs.light_browser_mode')],
    ['receipt cleanup outcome omission', (s: string) => s.replace(" && steps.supabase-registry-cleanup.outcome == 'success'", '')],
    ['receipt test outcome drift', (s: string) => s.replace("steps.browser-contracts.outcome == 'success'", "steps.browser-contracts.conclusion == 'success'")],
    ['receipt test step binding', (s: string) => s.replace('        id: browser-contracts\n', '        id: renamed-browser-contracts\n')],
    ['receipt cleanup step binding', (s: string) => s.replace('        id: browser-stop-db\n', '        id: renamed-browser-stop-db\n')],
    ['gate receipt owner drift', (s: string) => s.replace('LIGHT_BROWSER_SHARD_ONE_RECEIPT: ${{ needs.browser-experience-matrix.outputs.shard_one_receipt }}', 'LIGHT_BROWSER_SHARD_ONE_RECEIPT: ${{ needs.browser-experience-dark.outputs.shard_one_receipt }}')],
    ['gate receipt omission', (s: string) => s.replace('          LIGHT_BROWSER_SERIAL_RECEIPT: ${{ needs.browser-experience-matrix.outputs.serial_receipt }}\n', '')],
    ['gate mode owner drift', (s: string) => s.replace('LIGHT_BROWSER_MODE: ${{ needs.classify-changes.outputs.light_browser_mode }}', 'LIGHT_BROWSER_MODE: serial')],
    ['gate duplicate receipt', (s: string) => s.replace('          LIGHT_BROWSER_SHARD_TWO_RECEIPT:', '          LIGHT_BROWSER_SHARD_TWO_RECEIPT: duplicate\n          LIGHT_BROWSER_SHARD_TWO_RECEIPT:')],
    ['matrix partition drift', (s: string) => s.replace('{"shard":2,"advisory":false}', '{"shard":3,"advisory":false}')],
    ['duplicate job name', (s: string) => s.replace('  browser-experience-matrix:\n', '  browser-experience-matrix:\n    name: Unreviewed duplicate\n')],
    ['matrix metadata omission', (s: string) => s.replace('    continue-on-error: ${{ matrix.advisory }}\n', '')],
    ['matrix name omission', (s: string) => s.replace(/^    name: \$\{\{ matrix\.shard[^\n]+\n/m, '    name: Browser Experience Matrix\n')],
    ['matrix command omission', (s: string) => s.replace(/(run: node scripts\/ci-browser-light-partitions\.mjs) \$\{\{[^\n]+/, '$1')],
    ['arbitrary run expression', (s: string) => s.replace("format('--shard={0}', matrix.shard)", 'inputs.command')],
    ['wrong command owner', (s: string) => s.replace('      - name: Run combined browser contracts\n', '      - name: Renamed browser contracts\n')],
    ['upload expression drift', (s: string) => s.replace("format('browser-experience-matrix-shard-{0}-failure', matrix.shard)", 'inputs.artifact')],
    ['upload expression omission', (s: string) => s.replace(/^          name: \$\{\{ matrix\.shard[^\n]+/m, '          name: browser-experience-matrix-failure')],
    ['metadata in another job', (s: string) => s.replace('  browser-experience-dark:\n', '  browser-experience-dark:\n    continue-on-error: ${{ matrix.advisory }}\n')],
    ['expression name in another job', (s: string) => s.replace(/^(  browser-experience-dark:\n)    name: .+$/m, '$1    name: ${{ matrix.shard }}')],
    ['expression command without metadata', (s: string) => serialBrowserWorkflow(s).replace('run: node scripts/ci-browser-light-partitions.mjs', 'run: node scripts/ci-browser-light-partitions.mjs ${{ matrix.shard }}')],
    ['expression command in another job', (s: string) => s.replace('run: node scripts/ci-browser-dark-partitions.mjs', "run: node scripts/ci-browser-light-partitions.mjs ${{ matrix.shard != 0 && format('--shard={0}', matrix.shard) || '' }}")],
  ])('rejects unsupported hosted light shard %s', (_, mutate) => {
    expect(() => extractWorkflow(mutate(workflow()))).toThrow()
  })

  it('retains every executable database and browser contract in canonical order', () => {
    const jobs = extractWorkflow(workflow())
    const database = selectPlan(jobs, 'database')[0]
    const browser = selectPlan(jobs, 'browser')[0]
    expect(database.steps.find(step => step.name === 'Check generated database types')?.run).toBe('pnpm run db:types:check')
    const integrated = database.steps.find(step => step.name === 'Verify isolated contextual Assignment integrated SDK effects and private delivery')
    expect(integrated?.run).toContain('for assignment_integrated_mode in after-fixture before-capture; do')
    expect(integrated?.run).toContain('[[ "$(wc -l < "$assignment_integrated_log" | tr -d \' \')" -eq 2 ]] || exit 1')
    expect(selectPlan(jobs, 'database').slice(0, 2).flatMap(job => job.steps).filter(step => step.run).length).toBeGreaterThan(136)
    expect(browser.steps.find(step => step.name === 'Export local Supabase environment')?.run).toContain('>> "$GITHUB_ENV"')
    expect(browser.steps.find(step => step.name === 'Seed browser fixtures')?.run).toBe('pnpm seed')
    expect(browser.steps.find(step => step.name === 'Run combined browser contracts')?.run).toBe('node scripts/ci-browser-light-partitions.mjs')
    expect(browser.steps.at(-2)?.run).toBe('supabase stop --no-backup')
    expect(browser.steps.at(-1)).toMatchObject({ run: 'node scripts/ci-supabase-registry-auth.mjs cleanup', if: 'always()' })
  })

  it('retains the exact pre-attendance database inventories and every historical layout', () => {
    const source = withoutSessionProof(workflow()).replace(/^      - name: Verify contextual owner attendance policy writes and revocation fences\n[\s\S]*?(?=^      - name:)/m, '')
    const attendance = source.match(/^      - name: Verify contextual owner attendance policy snapshot and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    const historical = source.replace(attendance, '')
    const currentJobs = extractWorkflow(source), historicalJobs = extractWorkflow(historical)
    const proofs = (job: typeof currentJobs[string]) => job.steps.slice(job.steps.findIndex(step => step.id === 'supabase-start') + 1,
      job.steps.findIndex(step => step.run === 'supabase stop --no-backup'))
    const primary = 'architecture-database-contracts', secondary = 'architecture-database-contracts-lifecycle'
    expect(proofs(currentJobs[primary])).toHaveLength(54)
    expect(proofs(historicalJobs[primary])).toHaveLength(53)
    expect(proofs(historicalJobs[primary])).toEqual(proofs(currentJobs[primary]).filter(step => step.run !== 'bash scripts/check-contextual-attendance-policy-database.sh'))
    expect(proofs(historicalJobs[secondary])).toEqual(proofs(currentJobs[secondary]))
    for (const generation of [historical, combinedDatabaseWorkflow(historical), combinedSdkWorkflow(combinedDatabaseWorkflow(historical)),
      legacyWorkflow(historical), legacyWorkflow(historical, true)]) {
      const jobs = extractWorkflow(generation)
      expect(selectPlan(jobs, 'all').flatMap(job => job.steps).some(step => step.run?.includes('check-contextual-attendance-policy-database.sh'))).toBe(false)
    }
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual owner attendance policy snapshot and privileges', 'name: Renamed attendance proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify Bara attendance tenancy, ordering, and deletion guards\n', block + '      - name: Verify Bara attendance tenancy, ordering, and deletion guards\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-attendance-policy-database.sh', 'run: bash scripts/check-contextual-attendance-policy-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual owner attendance policy snapshot and privileges\n', '      - name: Verify contextual owner attendance policy snapshot and privileges\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-attendance-policy-database.sh')],
  ])('refuses the%s attendance inventory without accepting a partial historical fallback', (_, mutate) => {
    const source = withoutSessionProof(workflow()).replace(/^      - name: Verify contextual owner attendance policy writes and revocation fences\n[\s\S]*?(?=^      - name:)/m, '')
    const block = source.match(/^      - name: Verify contextual owner attendance policy snapshot and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('runs all Test & Build checks with the literal build environment', () => {
    const job = selectPlan(extractWorkflow(workflow()), 'test-build')[0]
    expect(job.steps.filter(step => step.run).map(step => step.name)).toEqual(expect.arrayContaining([
      'Check workflow and documentation contracts', 'Check architecture boundaries',
      'Check governed UI imports and native controls', 'Check governed design values',
      'Run tests with coverage', 'Check TypeScript', 'Run linter', 'Build production bundle',
    ]))
    const build = job.steps.find(step => step.name === 'Build production bundle')
    expect(build?.env.NEXT_PUBLIC_SUPABASE_URL).toBe('https://placeholder.supabase.co')
    expect(shouldRun(build?.if, false)).toBe(true)
    expect(selectPlan(extractWorkflow(workflow()), 'all').map(job => job.lane)).toEqual(['test-build', 'database', 'database-lifecycle', 'test-owner-sdk', 'test-owner-sdk-lifecycle', 'browser', 'browser-dark', 'browser-pattern-dark'])
  })

  it('retains the exact read-only attendance inventory before owner-write adoption', () => {
    const source = withoutSessionProof(workflow())
    const block = source.match(/^      - name: Verify contextual owner attendance policy writes and revocation fences\n[\s\S]*?(?=^      - name:)/m)![0]
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(source.replace(block, '')), 'database')[0]
    expect(current.steps.filter(step => step.run === 'bash scripts/check-contextual-attendance-policy-write-database.sh')).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== 'bash scripts/check-contextual-attendance-policy-write-database.sh')).toEqual(previous.steps)
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual owner attendance policy writes and revocation fences', 'name: Renamed attendance write proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify Pal outbox claim concurrency and lease recovery\n', block + '      - name: Verify Pal outbox claim concurrency and lease recovery\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-attendance-policy-write-database.sh', 'run: bash scripts/check-contextual-attendance-policy-write-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual owner attendance policy writes and revocation fences\n', '      - name: Verify contextual owner attendance policy writes and revocation fences\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-attendance-policy-write-database.sh')],
  ])('refuses the%s owner-write inventory without a historical-profile bypass', (_, mutate) => {
    const source = workflow()
    const block = source.match(/^      - name: Verify contextual owner attendance policy writes and revocation fences\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('retains the exact owner-write inventory before session-read adoption', () => {
    const source = withoutReportProof(workflow()), historical = withoutSessionProof(source)
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(historical), 'database')[0]
    const command = 'bash scripts/check-contextual-attendance-session-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(previous.steps)
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual owner attendance session snapshot and privileges', 'name: Renamed attendance session proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify Pal HTTP outage and queued recovery\n', block + '      - name: Verify Pal HTTP outage and queued recovery\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-attendance-session-database.sh', 'run: bash scripts/check-contextual-attendance-session-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual owner attendance session snapshot and privileges\n', '      - name: Verify contextual owner attendance session snapshot and privileges\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-attendance-session-database.sh')],
  ])('refuses the%s attendance session proof without a historical-profile bypass', (_, mutate) => {
    const source = workflow()
    const block = source.match(/^      - name: Verify contextual owner attendance session snapshot and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('retains the exact session-read inventory before Daily Log report adoption', () => {
    const source = withoutClassroomReorderProof(workflow()), historical = withoutReportProof(source)
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(historical), 'database')[0]
    const command = 'bash scripts/check-contextual-attendance-report-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(previous.steps)
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual owner Daily Log attendance report snapshot and privileges', 'name: Renamed report proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify authentication session revocation and rate limits\n', block + '      - name: Verify authentication session revocation and rate limits\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-attendance-report-database.sh', 'run: bash scripts/check-contextual-attendance-report-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual owner Daily Log attendance report snapshot and privileges\n', '      - name: Verify contextual owner Daily Log attendance report snapshot and privileges\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-attendance-report-database.sh')],
  ])('refuses the%s report proof without a historical-profile bypass', (_, mutate) => {
    const source = workflow()
    const block = source.match(/^      - name: Verify contextual owner Daily Log attendance report snapshot and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('retains the exact report inventory before classroom-list reorder adoption', () => {
    const source = withoutClassroomGuidanceProof(workflow()), historical = withoutClassroomReorderProof(source)
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(historical), 'database')[0]
    const command = 'bash scripts/check-contextual-classroom-list-reorder-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(previous.steps)
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual owner classroom list reorder transactions and privileges', 'name: Renamed classroom reorder proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify coordinated attendance decommission database contracts\n', block + '      - name: Verify coordinated attendance decommission database contracts\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-classroom-list-reorder-database.sh', 'run: bash scripts/check-contextual-classroom-list-reorder-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual owner classroom list reorder transactions and privileges\n', '      - name: Verify contextual owner classroom list reorder transactions and privileges\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-classroom-list-reorder-database.sh')],
  ])('refuses the%s classroom reorder proof without a historical-profile bypass', (_, mutate) => {
    const source = workflow()
    const block = source.match(/^      - name: Verify contextual owner classroom list reorder transactions and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('retains the exact reorder inventory before frozen guidance adoption', () => {
    const source = withoutGuidancePreviewProof(workflow()), historical = withoutClassroomGuidanceProof(source)
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(historical), 'database')[0]
    const command = 'bash scripts/check-contextual-classroom-authoring-guidance-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(previous.steps)
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual owner frozen classroom authoring guidance and privileges', 'name: Renamed guidance proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify authentication session revocation and rate limits\n', block + '      - name: Verify authentication session revocation and rate limits\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-classroom-authoring-guidance-database.sh', 'run: bash scripts/check-contextual-classroom-authoring-guidance-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual owner frozen classroom authoring guidance and privileges\n', '      - name: Verify contextual owner frozen classroom authoring guidance and privileges\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-classroom-authoring-guidance-database.sh')],
  ])('refuses the%s frozen guidance proof without a historical-profile bypass', (_, mutate) => {
    const source = workflow()
    const block = source.match(/^      - name: Verify contextual owner frozen classroom authoring guidance and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('retains the exact frozen guidance inventory before preview adoption', () => {
    const source = withoutGuidanceAdoptionProof(workflow()), historical = withoutGuidancePreviewProof(source)
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(historical), 'database')[0]
    const command = 'bash scripts/check-contextual-classroom-guidance-preview-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(previous.steps)
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual dual-owner classroom guidance preview and privileges', 'name: Renamed preview proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify authentication session revocation and rate limits\n', block + '      - name: Verify authentication session revocation and rate limits\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-classroom-guidance-preview-database.sh', 'run: bash scripts/check-contextual-classroom-guidance-preview-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual dual-owner classroom guidance preview and privileges\n', '      - name: Verify contextual dual-owner classroom guidance preview and privileges\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-classroom-guidance-preview-database.sh')],
  ])('refuses the%s preview proof without a historical-profile bypass', (_, mutate) => {
    const source = workflow()
    const block = source.match(/^      - name: Verify contextual dual-owner classroom guidance preview and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('retains the complete preview inventory before atomic adoption', () => {
    const source = withoutDataApiProof(workflow()), historical = withoutGuidanceAdoptionProof(source)
    const current = selectPlan(extractWorkflow(source), 'database')[0]
    const previous = selectPlan(extractWorkflow(historical), 'database')[0]
    const command = 'bash scripts/check-contextual-classroom-guidance-adoption-database.sh'
    expect(current.steps.filter(step => step.run === command)).toHaveLength(1)
    expect(current.steps.filter(step => step.run !== command)).toEqual(previous.steps)
  })

  it.each([
    ['duplicate', (source: string, block: string) => source.replace(block, block + block)],
    ['renamed', (source: string) => source.replace('name: Verify contextual atomic classroom guidance adoption and privileges', 'name: Renamed adoption proof')],
    ['reordered', (source: string, block: string) => source.replace(block, '').replace('      - name: Verify authentication session revocation and rate limits\n', block + '      - name: Verify authentication session revocation and rate limits\n')],
    ['changed command', (source: string) => source.replace('run: bash scripts/check-contextual-classroom-guidance-adoption-database.sh', 'run: bash scripts/check-contextual-classroom-guidance-adoption-database.sh --unreviewed')],
    ['conditional', (source: string) => source.replace('      - name: Verify contextual atomic classroom guidance adoption and privileges\n', '      - name: Verify contextual atomic classroom guidance adoption and privileges\n        if: success()\n')],
    ['hidden in historical proof', (source: string, block: string) => source.replace(block, '').replace('run: pnpm run check:bara-attendance-db', 'run: bash scripts/check-contextual-classroom-guidance-adoption-database.sh')],
  ])('refuses the%s atomic adoption proof without a historical-profile bypass', (_, mutate) => {
    const source = workflow()
    const block = source.match(/^      - name: Verify contextual atomic classroom guidance adoption and privileges\n[\s\S]*?(?=^      - name:)/m)![0]
    expect(() => extractWorkflow(mutate(source, block))).toThrow()
  })

  it('keeps database selection complete and includes each canonical SDK command once locally', () => {
    const jobs = extractWorkflow(workflow())
    const database = selectPlan(jobs, 'database')
    const all = selectPlan(jobs, 'all')
    const sdk = selectPlan(jobs, 'test-owner-sdk')
    expect(database.map(job => job.lane)).toEqual(['database', 'database-lifecycle', 'test-owner-sdk', 'test-owner-sdk-lifecycle'])
    expect(sdk.map(job => job.id)).toEqual(['contextual-test-owner-sdk', 'contextual-test-owner-sdk-lifecycle'])
    expect(new Set(all.map(job => job.id)).size).toBe(all.length)
    for (const profile of ['detail', 'list', 'draft-get', 'draft-save', 'create', 'pristine-discard', 'publication']) {
      const command = `scripts/check-contextual-test-owner-${profile}-lifecycle.ts`
      const steps = (plan: typeof all) => plan.flatMap(job => job.steps).filter(step => step.run?.includes(command))
      expect(steps(database)).toHaveLength(1)
      expect(steps(all)).toHaveLength(1)
      expect(steps(sdk)[0]).toEqual(steps(database)[0])
    }
    for (const job of database) {
      expect(job.steps.find(step => step.id === 'ci-isolation')?.run).toBe(`node scripts/ci-runner-preflight.mjs --lane ${job.lane}`)
      expect(job.steps.filter(step => step.id === 'supabase-start')).toHaveLength(1)
      expect(job.steps.filter(step => step.run === 'supabase stop --no-backup')).toHaveLength(1)
    }
    expect(sdk[0].steps.find(step => step.name === 'Summarize sanitized Test proof timings')?.run).toBe('node scripts/ci-diagnostics.mjs proof-summary')
    expect(sdk[0].steps.find(step => step.name === 'Summarize dependency setup evidence')?.run).not.toContain('${{')
  })

  it.each([
    ['database', ['database']], ['all', ['test-build', 'database', 'browser']],
    ['test-build', ['test-build']], ['browser', ['browser']],
  ])('supports the complete historical workflow for %s without omitting its original proofs', (lane, expected) => {
    const jobs = extractWorkflow(legacyWorkflow())
    expect(selectPlan(jobs, lane).map(job => job.lane)).toEqual(expected)
    expect(jobs['contextual-test-owner-sdk']).toBeUndefined()
    const database = selectPlan(jobs, 'database')[0]
    for (const profile of ['detail', 'list', 'draft-get', 'draft-save', 'create', 'pristine-discard', 'publication']) {
      expect(database.steps.filter(step => step.run?.includes(`scripts/check-contextual-test-owner-${profile}-lifecycle.ts`))).toHaveLength(1)
    }
  })

  it.each([false, true])('preserves combined SDK coverage with browser split=%s', browserSplit => {
    const source = browserSplit ? combinedSdkWorkflow() : combinedBrowserWorkflow(combinedSdkWorkflow())
    const jobs = extractWorkflow(source)
    expect(selectPlan(jobs, 'database').map(job => job.lane)).toEqual(['database', 'test-owner-sdk'])
    expect(selectPlan(jobs, 'test-owner-sdk').map(job => job.lane)).toEqual(['test-owner-sdk'])
    expect(selectPlan(jobs, 'all').map(job => job.lane)).toEqual(browserSplit
      ? ['test-build', 'database', 'test-owner-sdk', 'browser', 'browser-dark', 'browser-pattern-dark']
      : ['test-build', 'database', 'test-owner-sdk', 'browser'])
    expect(() => selectPlan(jobs, 'test-owner-sdk-lifecycle')).toThrow('no separate test-owner-sdk-lifecycle lane')
    const sdk = selectPlan(jobs, 'test-owner-sdk')[0]
    expect(sdk.steps.filter(step => step.run?.includes('--reviewed-head'))).toHaveLength(7)
  })

  // The actual pre-SDK ref b8169adaa7802e79e44ea8236021ce9297d61d2e
  // predates both member-list and reorder. Reconstruct that topology so shallow
  // CI checkouts do not need historical Git objects to exercise the regression.
  it('accepts the older pre-SDK generation without inventing member-list or reorder proofs', () => {
    const source = legacyWorkflow().replace(/^      - name: Verify isolated contextual Test (?:member-list SDK reads|owner reorder transactions)\n[\s\S]*?(?=^      - name:)/gm, '')
    const jobs = extractWorkflow(source)
    const plan = selectPlan(jobs, 'database')
    expect(plan.map(job => job.lane)).toEqual(['database'])
    expect(plan[0].steps.filter(step => /scripts\/check-contextual-test-owner-(?:detail|list|draft-get|draft-save|create|pristine-discard|publication)-lifecycle\.ts/.test(step.run ?? ''))).toHaveLength(7)
    expect(plan[0].steps.some(step => step.name === 'Verify contextual Daily Log save atomicity and privileges')).toBe(true)
    expect(() => selectPlan(jobs, 'database-lifecycle')).toThrow('no separate database-lifecycle lane')
    expect(() => extractWorkflow(source.replace(/^      - name: Verify contextual Daily Log save atomicity and privileges\n[\s\S]*?(?=^      - name:)/m, ''))).toThrow()
  })

  it.each(['member-list SDK reads', 'owner reorder transactions'])('rejects partial established legacy proof pair missing %s', name => {
    const source = combinedDatabaseWorkflow().replace(new RegExp(`^      - name: Verify isolated contextual Test ${name}\\n[\\s\\S]*?(?=^      - name:)`, 'm'), '')
    expect(() => extractWorkflow(source)).toThrow()
  })

  it('retains pre-SDK proof coverage on refs with the current browser split', () => {
    const jobs = extractWorkflow(legacyWorkflow(workflow(), true))
    expect(selectPlan(jobs, 'all').map(job => job.lane)).toEqual(['test-build', 'database', 'browser', 'browser-dark', 'browser-pattern-dark'])
    expect(selectPlan(jobs, 'database')[0].steps.filter(step => /scripts\/check-contextual-test-owner-(?:detail|list|draft-get|draft-save|create|pristine-discard|publication)-lifecycle\.ts/.test(step.run ?? ''))).toHaveLength(7)
    expect(selectPlan(jobs, 'browser').map(job => job.lane)).toEqual(['browser', 'browser-dark', 'browser-pattern-dark'])
  })

  it('selects the new explicit partition once and rejects it on pre-SDK refs', () => {
    const jobs = extractWorkflow(workflow())
    const lifecycle = selectPlan(jobs, 'test-owner-sdk-lifecycle')
    expect(lifecycle.map(job => job.id)).toEqual(['contextual-test-owner-sdk-lifecycle'])
    expect(lifecycle[0].steps.filter(step => step.run?.includes('--reviewed-head')).map(step => step.name)).toEqual([
      'Verify isolated contextual Test owner-draft GET transactions',
      'Verify isolated contextual pristine Test draft discard transactions',
      'Verify isolated contextual Test owner publication transactions',
    ])
    expect(() => selectPlan(extractWorkflow(legacyWorkflow()), 'test-owner-sdk-lifecycle')).toThrow('no separate test-owner-sdk-lifecycle lane')
  })

  it.each([
    ['missing secondary job', (source: string) => source.replace(/^  contextual-test-owner-sdk-lifecycle:\n[\s\S]*?(?=^  test-and-build:\n)/m, '')],
    ['renamed secondary job', (source: string) => source.replace('  contextual-test-owner-sdk-lifecycle:\n', '  renamed-sdk-lifecycle:\n')],
    ['secondary preflight drift', (source: string) => source.replace('--lane test-owner-sdk-lifecycle', '--lane test-owner-sdk')],
    ['missing secondary proof', (source: string) => source.replaceAll('scripts/check-contextual-test-owner-publication-lifecycle.ts', 'scripts/omitted-proof.ts')],
    ['unexpected secondary proof', (source: string) => {
      const start = source.indexOf('  contextual-test-owner-sdk-lifecycle:\n')
      return source.slice(0, start) + source.slice(start).replace('      - name: Stop ephemeral database\n', '      - name: Unexpected proof\n        run: pnpm exec tsx scripts/check-contextual-test-owner-extra-lifecycle.ts --reviewed-head head\n\n      - name: Stop ephemeral database\n')
    }],
    ['duplicate secondary job', (source: string) => {
      const secondary = source.match(/^  contextual-test-owner-sdk-lifecycle:\n[\s\S]*?(?=^  test-and-build:\n)/m)![0]
      return source.replace(secondary, secondary + secondary)
    }],
    ['wrong owner', (source: string) => {
      const detail = source.match(/^      - name: Verify isolated contextual Test owner-detail SDK reads\n[\s\S]*?(?=^      - name:)/m)![0]
      const publication = source.match(/^      - name: Verify isolated contextual Test owner publication transactions\n[\s\S]*?(?=^      - name:)/m)![0]
      return source.replace(detail, '__DETAIL__').replace(publication, detail).replace('__DETAIL__', publication)
    }],
    ['proof before start', (source: string) => {
      const detail = source.match(/^      - name: Verify isolated contextual Test owner-detail SDK reads\n[\s\S]*?(?=^      - name:)/m)![0]
      const start = source.indexOf('  contextual-test-owner-sdk:\n')
      return source.slice(0, start) + source.slice(start).replace(detail, '').replace('      - name: Start ephemeral Supabase and replay migrations\n', detail + '      - name: Start ephemeral Supabase and replay migrations\n')
    }],
  ])('rejects damaged SDK partitions: %s', (_, mutate) => {
    expect(() => extractWorkflow(mutate(workflow()))).toThrow()
  })

  it('clearly rejects an explicit SDK lane for a historical workflow', () => {
    expect(() => selectPlan(extractWorkflow(legacyWorkflow()), 'test-owner-sdk')).toThrow('no separate test-owner-sdk lane')
  })

  it('selects complete three-job browser and two-job dark aliases with the explicit Pattern Lab lane once', () => {
    const jobs = extractWorkflow(workflow())
    expect(selectPlan(jobs, 'browser').map(job => job.lane)).toEqual(['browser', 'browser-dark', 'browser-pattern-dark'])
    expect(selectPlan(jobs, 'browser-dark').map(job => job.id)).toEqual(['browser-experience-dark', 'browser-pattern-lab-dark'])
    expect(selectPlan(jobs, 'browser-pattern-dark').map(job => job.id)).toEqual(['browser-pattern-lab-dark'])
    expect(parseArguments(['--lane', 'browser-pattern-dark']).lane).toBe('browser-pattern-dark')
    const all = selectPlan(jobs, 'all')
    expect(new Set(all.map(job => job.id)).size).toBe(all.length)
  })


  it('retains the original four-project dark command and aliases in historical two-job browser generations', () => {
    for (const source of [combinedDarkWorkflow(), combinedSdkWorkflow(combinedDarkWorkflow()), legacyWorkflow(combinedDarkWorkflow(), true)]) {
      const jobs = extractWorkflow(source)
      expect(selectPlan(jobs, 'browser').map(job => job.lane)).toEqual(['browser', 'browser-dark'])
      expect(selectPlan(jobs, 'browser-dark').map(job => job.lane)).toEqual(['browser-dark'])
      expect(selectPlan(jobs, 'browser-dark')[0].steps.find(step => step.run?.startsWith('pnpm e2e:ci'))?.run)
        .toBe('pnpm e2e:ci --project=chromium-desktop-dark --project=chromium-mobile-dark --project=pattern-lab-desktop-dark --project=pattern-lab-mobile-dark')
      expect(() => selectPlan(jobs, 'browser-pattern-dark')).toThrow('no separate browser-pattern-dark lane')
    }
  })

  const mutatePattern = (source: string, mutate: (body: string) => string) => source.replace(
    /^  browser-pattern-lab-dark:\n[\s\S]*?(?=^  [a-z][a-z-]*:\n)/m, mutate)
  it.each([
    ['missing Pattern Lab job', (s: string) => mutatePattern(s, () => '')],
    ['renamed Pattern Lab job', (s: string) => s.replace('  browser-pattern-lab-dark:\n', '  renamed-pattern-dark:\n')],
    ['duplicate Pattern Lab job', (s: string) => mutatePattern(s, body => body + body)],
    ['omitted Pattern Lab project', (s: string) => mutatePattern(s, body => body.replace(' --project=pattern-lab-mobile-dark', ''))],
    ['duplicate selected project', (s: string) => mutatePattern(s, body => body.replace('pattern-lab-mobile-dark', 'pattern-lab-desktop-dark'))],
    ['conditional coverage', (s: string) => mutatePattern(s, body => body.replace('        run: pnpm e2e:ci', '        if: success()\n        run: pnpm e2e:ci'))],
    ['Pattern Lab selector drift', (s: string) => mutatePattern(s, body => body.replace('outputs.run_browser', 'outputs.run_database'))],
    ['Pattern Lab dependency drift', (s: string) => mutatePattern(s, body => body.replace('needs: classify-changes', 'needs: browser-experience-dark'))],
    ['Pattern Lab runner drift', (s: string) => mutatePattern(s, body => body.replace('runs-on: ${{ fromJSON(needs.classify-changes.outputs.heavy_runner) }}', 'runs-on: self-hosted'))],
    ['Pattern Lab preflight drift', (s: string) => mutatePattern(s, body => body.replace('--lane browser-pattern-dark', '--lane browser-dark'))],
    ['Pattern Lab cleanup guard drift', (s: string) => mutatePattern(s, body => body.replace("if: always() && steps.ci-isolation.outcome == 'success' && steps.supabase-start.outcome != 'skipped'", 'if: always()'))],
    ['missing gate dependency', (s: string) => s.replace('      - browser-pattern-lab-dark\n', '')],
    ['missing gate result', (s: string) => s.replace('          BROWSER_PATTERN_DARK_RESULT: ${{ needs.browser-pattern-lab-dark.result }}\n', '')],
    ['gate result wrong owner', (s: string) => s.replace('BROWSER_PATTERN_DARK_RESULT: ${{ needs.browser-pattern-lab-dark.result }}', 'BROWSER_PATTERN_DARK_RESULT: ${{ needs.browser-experience-dark.result }}')],
    ['skip-success gate drift', (s: string) => s.replace('"$BROWSER_PATTERN_DARK_RESULT" != "success"', '"$BROWSER_PATTERN_DARK_RESULT" == "failure"')],
    ['missing gate failure exit', (s: string) => s.replace(/(if \[\[ "\$BROWSER_REQUIRED" == "true" && "\$BROWSER_PATTERN_DARK_RESULT" != "success" \]\]; then\n[\s\S]*?)            exit 1\n/, '$1')],
    ['missing gate guard terminator', (s: string) => s.replace(/(if \[\[ "\$BROWSER_REQUIRED" == "true" && "\$BROWSER_PATTERN_DARK_RESULT" != "success" \]\]; then\n[\s\S]*?)          fi\n/, '$1')],
    ['gate disabled', (s: string) => s.replace('    name: PR Gate\n    if: >-', '    name: PR Gate\n    if: false\n    disabled: >-')],
  ])('rejects damaged family browser partitions: %s', (_, mutate) => {
    expect(() => extractWorkflow(mutate(workflow()))).toThrow()
  })

  it('keeps the complete combined browser plan on historical refs with or without the SDK split', () => {
    for (const source of [combinedBrowserWorkflow(), combinedBrowserWorkflow(combinedSdkWorkflow()), legacyWorkflow()]) {
      const jobs = extractWorkflow(source)
      expect(selectPlan(jobs, 'browser').map(job => job.lane)).toEqual(['browser'])
      expect(selectPlan(jobs, 'browser')[0].steps.find(step => step.name === 'Run combined browser contracts')?.run).toBe('pnpm e2e:ci')
      expect(selectPlan(jobs, 'all').filter(job => job.lane.startsWith('browser'))).toHaveLength(1)
      expect(() => selectPlan(jobs, 'browser-dark')).toThrow('no separate browser-dark lane')
    }
  })

  it.each([
    ['missing dark job', (text: string) => text.replace(/^  browser-experience-dark:\n[\s\S]*?(?=^  pr-gate:\n)/m, '')],
    ['renamed dark job', (text: string) => text.replace('  browser-experience-dark:\n', '  renamed-browser-dark:\n')],
    ['missing light wrapper', (text: string) => text.replace('node scripts/ci-browser-light-partitions.mjs', 'node scripts/missing.mjs')],
    ['partial light command', (text: string) => text.replace('node scripts/ci-browser-light-partitions.mjs', 'pnpm e2e:ci --project=chromium-desktop')],
    ['missing dark wrapper', (text: string) => text.replace('node scripts/ci-browser-dark-partitions.mjs', 'node scripts/missing.mjs')],
    ['partial dark command', (text: string) => text.replace('node scripts/ci-browser-dark-partitions.mjs', 'pnpm e2e:ci --project=chromium-desktop-dark')],
    ['dark preflight drift', (text: string) => text.replace('--lane browser-dark', '--lane browser')],
  ])('refuses %s rather than treating a damaged split as historical', (_, mutate) => {
    expect(() => extractWorkflow(mutate(workflow()))).toThrow()
  })

  it.each(['browser-dark', 'browser-pattern-dark'].flatMap(lane => ['success', 'setup-failure', 'browser-failure', 'diagnostic-failure'].map(mode => [lane, mode])))('retains private separate %s diagnostics without stale previous-lane reports during %s', async (failureLane, mode) => {
    const temp = mkdtempSync(join(tmpdir(), 'pika-ci-diagnostics-test-'))
    const checkout = join(temp, 'source')
    mkdirSync(checkout)
    let lane = ''
    let active: string | null = null
    const execute = vi.fn(async (script: string, _cwd: string, env: Record<string, string>, _onChild: unknown, log: string) => {
      writeFileSync(log, '')
      if (script.startsWith('node scripts/ci-runner-preflight.mjs')) {
        expect(active).toBeNull()
        expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined()
        lane = script.split(' ').at(-1)!
      }
      if (script.startsWith('supabase start ')) { expect(active).toBeNull(); active = lane }
      if (script === 'supabase stop --no-backup') { expect(active).toBe(lane); active = null }
      if (lane === failureLane && mode === 'setup-failure' && script === 'pnpm install --frozen-lockfile') return 1
      if (script.startsWith('pnpm e2e:ci') || script === 'node scripts/ci-browser-dark-partitions.mjs' || script === 'node scripts/ci-browser-light-partitions.mjs') {
        for (const directory of ['playwright-report', 'test-results']) {
          rmSync(join(checkout, directory), { recursive: true, force: true })
          mkdirSync(join(checkout, directory))
          writeFileSync(join(checkout, directory, 'error-context.md'), script)
        }
        mkdirSync(join(checkout, '.auth'), { recursive: true })
        writeFileSync(join(checkout, '.auth', 'teacher.json'), 'private fixture auth')
        symlinkSync(join(checkout, '.auth', 'teacher.json'), join(checkout, 'playwright-report', 'auth-link'))
        if (lane === failureLane && ['browser-failure', 'diagnostic-failure'].includes(mode)) return 1
      }
      if (script === 'node scripts/ci-diagnostics.mjs collect') {
        if (lane === failureLane && mode === 'diagnostic-failure') return 1
        collectCiDiagnostics(checkout)
      }
      if (env.GITHUB_ENV) writeFileSync(env.GITHUB_ENV, '')
      return 0
    })
    try {
      const jobs = selectPlan(extractWorkflow(workflow()), 'browser')
      for (const job of jobs) expect(await runLane(job, checkout, temp, {}, { execute })).toBe(job.lane === failureLane && mode !== 'success')
      expect(active).toBeNull()
      for (const job of jobs) {
        const destination = join(temp, `${job.lane}-diagnostics`)
        const failed = job.lane === failureLane && mode !== 'success'
        expect(existsSync(destination)).toBe(failed && mode !== 'diagnostic-failure')
        if (!failed || mode === 'diagnostic-failure') continue
        expect(statSync(destination).mode & 0o777).toBe(0o700)
        expect(existsSync(join(destination, '.auth'))).toBe(false)
        const report = join(destination, 'error-context-001.md')
        if (mode === 'setup-failure') expect(existsSync(report)).toBe(false)
        else expect(readFileSync(report, 'utf8')).toBe(job.steps.find(step => step.name === 'Run combined browser contracts')!.run)
        expect(existsSync(join(destination, 'manifest.json'))).toBe(true)
        expect(existsSync(join(destination, 'playwright-report'))).toBe(false)
      }
      expect(() => readFileSync(join(temp, 'browser-diagnostics', '.auth', 'teacher.json'))).toThrow()
    } finally { rmSync(temp, { recursive: true, force: true }) }
  })

  it.each([
    ['missing legacy proof', (text: string) => text.replaceAll('scripts/check-contextual-test-owner-publication-lifecycle.ts', 'scripts/omitted-proof.ts')],
    ['legacy forced-mode drift', (text: string) => text.replace('for test_owner_detail_mode in after-fixture before-capture; do', 'for test_owner_detail_mode in after-fixture; do')],
    ['duplicate legacy proof command', (text: string) => text.replace('pnpm exec tsx scripts/check-contextual-test-owner-detail-lifecycle.ts --reviewed-head', 'pnpm exec tsx scripts/check-contextual-test-owner-detail-lifecycle.ts --mode normal\n          pnpm exec tsx scripts/check-contextual-test-owner-detail-lifecycle.ts --reviewed-head')],
    ['legacy SDK gate dependency', (text: string) => text.replace('      - architecture-database-contracts\n', '      - architecture-database-contracts\n      - contextual-test-owner-sdk\n')],
    ['legacy SDK result variable', (text: string) => text.replace('          DATABASE_RESULT:', '          TEST_OWNER_SDK_RESULT: omitted\n          DATABASE_RESULT:')],
    ['incomplete original topology', (text: string) => text.replace('  browser-experience-matrix:\n', '  omitted-browser:\n')],
  ])('refuses %s rather than accepting arbitrary historical partial workflows', (_, mutate) => {
    expect(() => extractWorkflow(mutate(legacyWorkflow()))).toThrow()
  })

  it.each([
    ['unknown action', (text: string) => text.replaceAll('uses: actions/checkout@v7', 'uses: example/run@v1')],
    ['unknown step property', (text: string) => text.replace('      - name: Check generated database types', '      - name: Check generated database types\n        continue-on-error: true')],
    ['unknown condition', (text: string) => text.replace("if: needs.classify-changes.outputs.run_test_build == 'true'", 'if: github.actor == \'someone\'')],
    ['run interpolation', (text: string) => text.replace('run: pnpm run db:types:check', 'run: pnpm run ${{ inputs.command }}')],
    ['environment interpolation', (text: string) => text.replace('SESSION_SECRET: ci-browser-session-secret-with-at-least-32-characters', 'SESSION_SECRET: ${{ secrets.SESSION_SECRET }}')],
    ['folded run block', (text: string) => text.replace('run: pnpm run db:types:check', 'run: >\n          pnpm run db:types:check')],
    ['different Node version', (text: string) => text.replaceAll("node-version: '24'", "node-version: '22'")],
    ['unknown job setting', (text: string) => text.replace('  test-and-build:\n', '  test-and-build:\n    container: unsafe-image\n')],
    ['action behavior override', (text: string) => text.replaceAll("node-version: '24'", "node-version: '24'\n          run-install: true")],
    ['multiline startup drift', (text: string) => text.replace('run: supabase start -x analytics,edge-runtime,functions,imgproxy,inbucket,mailpit,meta,realtime,studio,vector', 'run: |\n          supabase start -x analytics,edge-runtime,functions,imgproxy,inbucket,mailpit,meta,realtime,studio,vector\n          echo changed')],
    ['cleanup guard drift', (text: string) => text.replace("if: always() && steps.ci-isolation.outcome == 'success' && steps.supabase-start.outcome != 'skipped'", 'if: always()')],
    ['SDK cleanup guard drift', (text: string) => {
      const start = text.indexOf('  contextual-test-owner-sdk:\n')
      return text.slice(0, start) + text.slice(start).replace("if: always() && steps.ci-isolation.outcome == 'success' && steps.supabase-start.outcome != 'skipped'", 'if: always()')
    }],
    ['missing SDK job', (text: string) => text.replace('  contextual-test-owner-sdk:\n', '  omitted-sdk-job:\n')],
    ['deleted SDK job', (text: string) => text.replace(/^  contextual-test-owner-sdk:\n[\s\S]*?(?=^  test-and-build:\n)/m, '')],
    ['split proof inventory drift', (text: string) => text.replaceAll('scripts/check-contextual-test-owner-detail-lifecycle.ts', 'scripts/omitted-proof.ts')],
    ['SDK preflight drift', (text: string) => text.replace('--lane test-owner-sdk', '--lane database')],
  ])('fails closed on %s', (_, mutate) => {
    expect(() => extractWorkflow(mutate(workflow()))).toThrow()
  })

  it('supports only known conditions and preserves cleanup after failures', () => {
    expect(shouldRun(undefined, false)).toBe(true)
    expect(shouldRun(undefined, true)).toBe(false)
    expect(shouldRun('always()', true)).toBe(true)
    expect(shouldRun("failure() && needs.classify-changes.outputs.run_test_build == 'true'", true)).toBe(true)
    expect(shouldRun('success()', false)).toBe(true)
    const cleanup = "always() && steps.ci-isolation.outcome == 'success' && steps.supabase-start.outcome != 'skipped'"
    expect(shouldRun(cleanup, true, { 'ci-isolation': 'failure', 'supabase-start': 'skipped' })).toBe(false)
    expect(shouldRun(cleanup, true, { 'ci-isolation': 'success', 'supabase-start': 'failure' })).toBe(true)
    expect(shouldRun(cleanup, true, { 'ci-isolation': 'success' })).toBe(false)
    expect(() => shouldRun('cancelled()', false)).toThrow()
  })

  it('keeps tool paths while removing provider credentials and environment-file controls', () => {
    const env = localEnvironment({ PATH: '/bin', HOME: '/tmp/home', TMPDIR: '/tmp', DOCKER_HOST: 'unix:///tmp/disposable.sock',
      SESSION_SECRET: 'hosted-secret', SUPABASE_SECRET_KEY: 'hosted-key', GH_TOKEN: 'github-token',
      ENV_FILE: '/tmp/hosted.env', NODE_OPTIONS: '--require /tmp/inject.js', ALLOW_DB_WIPE: 'true',
      WORKOS_API_KEY: 'workos', STRIPE_SECRET_KEY: 'stripe', NEXT_PUBLIC_SUPABASE_URL: 'https://hosted.test',
    })
    expect(env).toMatchObject({ PATH: '/bin', HOME: '/tmp/home', TMPDIR: '/tmp', DOCKER_HOST: 'unix:///tmp/disposable.sock', CI: 'true' })
    for (const key of ['SESSION_SECRET', 'SUPABASE_SECRET_KEY', 'GH_TOKEN', 'ENV_FILE', 'NODE_OPTIONS', 'ALLOW_DB_WIPE', 'WORKOS_API_KEY', 'STRIPE_SECRET_KEY', 'NEXT_PUBLIC_SUPABASE_URL']) expect(env).not.toHaveProperty(key)
  })

  it('validates lane, immutable SHA and exact disposable-database acknowledgement', () => {
    expect(parseArguments(['--lane', 'browser', '--ref', 'a'.repeat(40), '--dry-run'])).toMatchObject({ lane: 'browser', ref: 'a'.repeat(40), dryRun: true })
    expect(parseArguments(['--ack=DISPOSABLE_CI_DATABASE']).acknowledged).toBe(true)
    expect(parseArguments(['--ref', 'HEAD']).ref).toBe('HEAD')
    expect(parseArguments(['--lane', 'test-owner-sdk', '--dry-run']).lane).toBe('test-owner-sdk')
    expect(parseArguments(['--lane', 'browser-dark', '--dry-run']).lane).toBe('browser-dark')
    expect(parseArguments(['--lane', 'test-owner-sdk-lifecycle', '--dry-run']).lane).toBe('test-owner-sdk-lifecycle')
    for (const args of [['--lane', 'unknown'], ['--ref', 'main'], ['--ack=YES'], ['--lane'], ['--unexpected']]) expect(() => parseArguments(args)).toThrow()
  })

  it('rejects unknown and multiline environment exports without exposing values', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pika-ci-env-test-'))
    const path = join(directory, 'exports')
    try {
      writeFileSync(path, 'STORE_PATH=/tmp/store\nNEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\n')
      expect(importedEnvironment(path)).toEqual({ STORE_PATH: '/tmp/store', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' })
      for (const text of ['NODE_OPTIONS=secret\n', 'SUPABASE_SECRET_KEY<<EOF\nsecret\nEOF\n', 'STORE_PATH=first\nSTORE_PATH=second\n']) {
        writeFileSync(path, text)
        expect(() => importedEnvironment(path)).toThrow('Unsupported local GITHUB_ENV entry.')
      }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it.each(['database', 'database-lifecycle', 'test-owner-sdk', 'test-owner-sdk-lifecycle', 'browser', 'browser-dark'].flatMap(lane =>
    ['refusal', 'partial-start', 'exception', 'interrupted', 'cleanup-failure', 'unconfirmed-group'].map(mode => [lane, mode])))(
    'contains %s cleanup during %s without executing Docker', async (lane, mode) => {
      const directory = mkdtempSync(join(tmpdir(), 'pika-ci-run-test-'))
      const calls: string[] = []
      let interrupted = false
      const log = vi.spyOn(console, 'log').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const job = { lane, env: {}, steps: [
        { name: 'Verify isolated CI runner', id: 'ci-isolation', run: `node scripts/ci-runner-preflight.mjs --lane ${lane}`, env: {} },
        { name: 'Start ephemeral Supabase and replay migrations', id: 'supabase-start', run: 'supabase start -x analytics,edge-runtime,functions,imgproxy,inbucket,mailpit,meta,realtime,studio,vector', env: {} },
        { name: 'A database contract', run: 'do-not-execute-real-contract', env: {} },
        { name: 'Stop ephemeral database', if: "always() && steps.ci-isolation.outcome == 'success' && steps.supabase-start.outcome != 'skipped'", run: 'supabase stop --no-backup', env: {} },
      ] }
      const execute = async (script: string, _cwd: string, _env: unknown, _child: unknown, path: string) => {
        calls.push(script)
        writeFileSync(path, 'fake executor receipt\n', { mode: 0o600 })
        if (mode === 'refusal' && script.startsWith('node ')) return 1
        if (mode === 'exception' && script.startsWith('supabase start ')) throw new Error('fake startup exception')
        if (mode === 'unconfirmed-group' && script === 'do-not-execute-real-contract') throw new CiProcessGroupError()
        if (mode === 'partial-start' && script.startsWith('supabase start ')) return 1
        if (mode === 'interrupted' && script.startsWith('supabase start ')) interrupted = true
        if (mode === 'cleanup-failure' && script.startsWith('supabase stop ')) return 1
        return 0
      }
      try {
        const run = runLane(job, directory, directory, {}, { execute, interrupted: () => interrupted })
        if (mode === 'exception') await expect(run).rejects.toThrow('fake startup exception')
        else if (mode === 'unconfirmed-group') await expect(run).rejects.toThrow('CI process group did not stop')
        else expect(await run).toBe(['refusal', 'partial-start', 'cleanup-failure'].includes(mode))
        if (mode === 'refusal') expect(calls).toEqual([`node scripts/ci-runner-preflight.mjs --lane ${lane}`])
        else if (mode === 'unconfirmed-group') expect(calls).not.toContain('supabase stop --no-backup')
        else expect(calls.at(-1)).toBe('supabase stop --no-backup')
        if (['refusal', 'partial-start', 'exception', 'interrupted'].includes(mode)) expect(calls).not.toContain('do-not-execute-real-contract')
      } finally {
        log.mockRestore(); error.mockRestore()
        rmSync(directory, { recursive: true, force: true })
      }
    },
  )
})
