#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const jobsByLane = {
  'test-build': 'test-and-build',
  database: 'architecture-database-contracts',
  'database-lifecycle': 'architecture-database-contracts-lifecycle',
  'test-owner-sdk': 'contextual-test-owner-sdk',
  'test-owner-sdk-lifecycle': 'contextual-test-owner-sdk-lifecycle',
  browser: 'browser-experience-matrix',
  'browser-dark': 'browser-experience-dark',
  'browser-pattern-dark': 'browser-pattern-lab-dark',
}
const browserCommands = {
  browser: 'node scripts/ci-browser-light-partitions.mjs',
  'browser-dark': 'node scripts/ci-browser-dark-partitions.mjs',
  'browser-pattern-dark': 'pnpm e2e:ci --project=pattern-lab-desktop-dark --project=pattern-lab-mobile-dark',
}
// Hosted sharding is an exact reviewed profile, never an expression evaluator.
// Local browser coverage always uses the complete serial partition wrapper.
const hostedLightName = "    name: ${{ matrix.shard == 0 && 'Browser Experience Matrix' || format('Browser Experience Matrix (light shard {0})', matrix.shard) }}"
const hostedLightMetadata = [
  "    continue-on-error: ${{ matrix.advisory }}",
  "    strategy:",
  "      fail-fast: false",
  "      matrix: >-",
  "        ${{ fromJSON(",
  "          needs.classify-changes.outputs.light_browser_mode == 'parallel' &&",
  "          '{\"include\":[{\"shard\":1,\"advisory\":false},{\"shard\":2,\"advisory\":false}]}' ||",
  "          needs.classify-changes.outputs.light_browser_mode == 'shadow' &&",
  "          '{\"include\":[{\"shard\":0,\"advisory\":false},{\"shard\":1,\"advisory\":true},{\"shard\":2,\"advisory\":true}]}' ||",
  "          '{\"include\":[{\"shard\":0,\"advisory\":false}]}') }}",
  "    outputs:",
  "      serial_receipt: >-",
  "        ${{ matrix.shard == 0 && steps.browser-contracts.outcome == 'success' &&",
  "           steps.browser-stop-db.outcome == 'success' && steps.supabase-registry-cleanup.outcome == 'success' &&",
  "           format('{0}:{1}:{2}:0', github.run_id, github.sha, needs.classify-changes.outputs.light_browser_mode) || '' }}",
  "      shard_one_receipt: >-",
  "        ${{ matrix.shard == 1 && steps.browser-contracts.outcome == 'success' &&",
  "           steps.browser-stop-db.outcome == 'success' && steps.supabase-registry-cleanup.outcome == 'success' &&",
  "           format('{0}:{1}:{2}:1', github.run_id, github.sha, needs.classify-changes.outputs.light_browser_mode) || '' }}",
  "      shard_two_receipt: >-",
  "        ${{ matrix.shard == 2 && steps.browser-contracts.outcome == 'success' &&",
  "           steps.browser-stop-db.outcome == 'success' && steps.supabase-registry-cleanup.outcome == 'success' &&",
  "           format('{0}:{1}:{2}:2', github.run_id, github.sha, needs.classify-changes.outputs.light_browser_mode) || '' }}"
]
const hostedLightCommand = "node scripts/ci-browser-light-partitions.mjs ${{ matrix.shard != 0 && format('--shard={0}', matrix.shard) || '' }}"
const hostedLightUpload = "${{ matrix.shard == 0 && 'browser-experience-matrix-failure' || format('browser-experience-matrix-shard-{0}-failure', matrix.shard) }}"
const historicalLightCommand = 'pnpm e2e:ci --project=chromium-desktop --project=chromium-mobile-light --project=pattern-lab-desktop-light --project=pattern-lab-mobile-light'
const historicalDarkCommand = 'pnpm e2e:ci --project=chromium-desktop-dark --project=chromium-mobile-dark --project=pattern-lab-desktop-dark --project=pattern-lab-mobile-dark'
const isBrowserLane = lane => ['browser', 'browser-dark', 'browser-pattern-dark'].includes(lane)
const ownerProofs = [
  ['detail', 'Verify isolated contextual Test owner-detail SDK reads'],
  ['list', 'Verify isolated contextual Test owner-list SDK reads'],
  ['draft-get', 'Verify isolated contextual Test owner-draft GET transactions'],
  ['draft-save', 'Verify isolated contextual Test owner-draft save transactions'],
  ['create', 'Verify isolated contextual Test owner creation transactions'],
  ['pristine-discard', 'Verify isolated contextual pristine Test draft discard transactions'],
  ['publication', 'Verify isolated contextual Test owner publication transactions'],
]
const lifecycleProofs = new Set(['draft-get', 'pristine-discard', 'publication'])
const actions = new Set(['actions/checkout@v7', 'actions/setup-node@v6', 'pnpm/action-setup@v6',
  'supabase/setup-cli@v1', 'actions/cache@v6', 'actions/upload-artifact@v7'])
const summaryNames = new Set(['Summarize dependency setup evidence', 'Summarize browser setup evidence'])
const registryLoginName = 'Authenticate Supabase image pulls'
const registryCleanupName = 'Remove Supabase registry credentials'
const registryLoginCommand = 'node scripts/ci-supabase-registry-auth.mjs login'
const registryCleanupCommand = 'node scripts/ci-supabase-registry-auth.mjs cleanup'
const selector = "needs.classify-changes.outputs.run_test_build == 'true'"
const cleanupCondition = "always() && steps.ci-isolation.outcome == 'success' && steps.supabase-start.outcome != 'skipped'"
const startCommand = 'supabase start -x analytics,edge-runtime,functions,imgproxy,inbucket,mailpit,meta,realtime,studio,vector'
const diagnosticUploadCondition = "failure() && steps.failure-diagnostics.outcome == 'success'"
const conditions = new Set([selector, 'always()', 'success()', 'failure()', diagnosticUploadCondition, `failure() && ${selector}`, cleanupCondition])
const actionOptions = {
  'actions/checkout@v7': ['fetch-depth'],
  'actions/setup-node@v6': ['node-version'],
  'pnpm/action-setup@v6': ['version'],
  'supabase/setup-cli@v1': ['version'],
  'actions/cache@v6': ['path', 'key', 'restore-keys'],
  'actions/upload-artifact@v7': ['name', 'path', 'retention-days', 'if-no-files-found'],
}

export function parseArguments(argv) {
  const args = { lane: 'all', ref: null, dryRun: false, acknowledged: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--') continue
    if (value === '--lane') args.lane = argv[++index]
    else if (value === '--ref') args.ref = argv[++index]
    else if (value === '--dry-run') args.dryRun = true
    else if (value === '--ack=DISPOSABLE_CI_DATABASE') args.acknowledged = true
    else throw new Error(`Unknown argument: ${value}`)
  }
  if (!Object.hasOwn(jobsByLane, args.lane) && args.lane !== 'all') throw new Error('Use --lane test-build|database|database-lifecycle|test-owner-sdk|test-owner-sdk-lifecycle|browser|browser-dark|browser-pattern-dark|all.')
  if (args.ref !== null && args.ref !== 'HEAD' && !/^[a-f0-9]{40}$/.test(args.ref ?? '')) throw new Error('--ref requires HEAD or a full lowercase 40-character commit SHA.')
  return args
}

function scalar(value) {
  if (!value || /^[|>&*!{[]/.test(value)) throw new Error(`Unsupported YAML scalar: ${value}`)
  if (value.startsWith('"')) return JSON.parse(value)
  if (value.startsWith("'")) {
    if (!value.endsWith("'")) throw new Error('Unterminated YAML scalar.')
    return value.slice(1, -1).replaceAll("''", "'")
  }
  return value
}

function literalEnvironment(lines, indent) {
  const env = {}
  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const match = line.match(new RegExp(`^ {${indent}}([A-Z][A-Z0-9_]*): (.+)$`))
    if (!match || match[2].includes('${{')) throw new Error(`Unsupported CI environment entry: ${line.trim()}`)
    if (match[1] in env) throw new Error(`Duplicate CI environment entry: ${match[1]}`)
    env[match[1]] = scalar(match[2])
  }
  return env
}

function parseStep(lines, hostedLight = false) {
  const first = lines[0].match(/^      - name: (.+)$/)
  if (!first) throw new Error('Every local CI step must have a name.')
  const step = { name: scalar(first[1]), env: {}, with: {} }
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const property = line.match(/^        ([a-z-]+):(?: (.*))?$/)
    if (!property || !['id', 'shell', 'if', 'run', 'uses', 'env', 'with'].includes(property[1])) {
      throw new Error(`Unsupported CI step property in ${step.name}: ${line.trim()}`)
    }
    const [, key, value] = property
    if (key === 'env' && step.githubOnlyRegistry === 'login') throw new Error('Duplicate Supabase registry credential environment.')
    if ((key !== 'env' && key !== 'with' && key in step) || ((key === 'env' || key === 'with') && Object.keys(step[key]).length)) throw new Error(`Duplicate ${key} in ${step.name}.`)
    if (key === 'run' && value === '|') {
      const body = []
      while (index + 1 < lines.length && (/^ {10}/.test(lines[index + 1]) || !lines[index + 1].trim())) {
        const bodyLine = lines[++index]
        body.push(bodyLine.trim() ? bodyLine.slice(10) : '')
      }
      step.run = body.join('\n').trimEnd()
    } else if (key === 'env' || key === 'with') {
      if (value) throw new Error(`Inline ${key} is unsupported in ${step.name}.`)
      const body = []
      while (index + 1 < lines.length && (/^ {10}/.test(lines[index + 1]) || !lines[index + 1].trim())) body.push(lines[++index])
      if (key === 'env' && step.name === registryLoginName) {
        // The workflow token is never imported or evaluated by a local run.
        if (body.filter(line => line.trim()).join('\n') !== '          SUPABASE_CI_GHCR_TOKEN: ${{ github.token }}') throw new Error('Unsupported Supabase registry credential expression.')
        step.githubOnlyRegistry = 'login'
      } else if (key === 'env') step.env = literalEnvironment(body, 10)
      else {
        // Action configuration is never executed locally. Preserve it for pinned
        // tool-version validation and report each action as an explicit override.
        let block = false
        for (const entry of body) {
          if (!entry.trim() || entry.trimStart().startsWith('#')) continue
          const match = entry.match(/^          ([a-z-]+): (.+)$/)
          if (match) {
            if (match[1] in step.with) throw new Error(`Duplicate action option in ${step.name}.`)
            step.with[match[1]] = match[2]
            block = match[2] === '|' && ['path', 'restore-keys'].includes(match[1])
            if (/^[|>]/.test(match[2]) && !block) throw new Error(`Unsupported action block in ${step.name}.`)
          } else if (!block || !/^ {12}\S/.test(entry)) throw new Error(`Unsupported action configuration in ${step.name}.`)
        }
      }
    } else step[key] = key === 'run' ? value : scalar(value)
  }
  if (Boolean(step.run) === Boolean(step.uses)) throw new Error(`${step.name} must contain exactly one run or uses.`)
  if (step.shell && step.shell !== 'bash') throw new Error(`Unsupported shell in ${step.name}.`)
  if (step.if && !conditions.has(step.if)) throw new Error(`Unsupported condition in ${step.name}: ${step.if}`)
  if (step.uses && !actions.has(step.uses)) throw new Error(`Unsupported action: ${step.uses}`)
  if (step.uses && Object.keys(step.with).some(key => !actionOptions[step.uses].includes(key))) throw new Error(`Unsupported action option in ${step.name}.`)
  if (step.uses === 'actions/setup-node@v6' && scalar(step.with['node-version']) !== '24') throw new Error('Local CI supports only the pinned Node 24 setup.')
  if (step.uses === 'pnpm/action-setup@v6' && scalar(step.with.version) !== '10.25.0') throw new Error('Local CI supports only pnpm 10.25.0.')
  if (step.uses === 'supabase/setup-cli@v1' && scalar(step.with.version) !== '2.103.0') throw new Error('Local CI supports only Supabase 2.103.0.')
  if (hostedLight && step.name === 'Run combined browser contracts' && step.run === hostedLightCommand) {
    step.run = browserCommands.browser
    step.localOverride = 'Hosted light shards run locally as the complete serial browser partition inventory.'
  }
  if (hostedLight && step.name === 'Upload bounded failure diagnostics' && step.uses === 'actions/upload-artifact@v7'
    && step.with.name === hostedLightUpload) step.with.name = 'browser-experience-matrix-failure'
  if (step.run?.includes('${{')) {
    if (!summaryNames.has(step.name) || step.run.replace(/\$\{\{ steps\.[a-z-]+\.outputs\.cache-hit \}\}/g, '').includes('${{')) throw new Error(`Unsupported run interpolation in ${step.name}.`)
    step.localOverride = 'Cache setup summary is emitted locally without GitHub cache evidence.'
    step.run = step.run.replace(/\$\{\{ steps\.[a-z-]+\.outputs\.cache-hit \}\}/g, 'unavailable (local setup)')
  }
  if (step.name === registryCleanupName) step.githubOnlyRegistry = 'cleanup'
  return step
}

// Reviewed ordered proof-name inventories, not copies of executable scripts.
// Intentional additions/renames/repartitioning update counts/digests after review.
// Historical combined DB layouts retain their own commands and established
// sentinels; today's inventories apply only to the explicit split layout.
const databaseProofInventories = {
  database: [
    [53, 'c1a9b76baedff767805250f8e2ede044ba1392cf3b40b783fde091044d287d39'],
    [54, 'aea74c33146c7771e669396cf7cd0efcc06034c2d3ab61b9df6a14687c3f966b'],
    [55, '29551a6970c5d118eb2e8c3b4d6f5643b0e0113b968b3fb9297eb64c636770de'],
    [56, '3e0abee1c3953d8d6a0e15b432939ed285ccb19778f8b1af5ae10e7c072208d5'],
    [57, '0a8b62544755aa4dd9054fcde3adfeaf7cfcb0907f14eb35620d0a8b3f0aa7fc'],
    [58, '37efaac2973b745db90ea9d5372950f8bb3f38a26e04f5ead7e503dabb9bed6a'],
    [59, '512a95b3d8cacefb2bb3393b9c133d449c9f5876ece6fba8be93873515bfbb19'],
    [60, '74065e76b06b13856adf72c0b9af011d9c3a3ecfdada991c4b91a8535f64e368'],
    [61, 'aa87e79d84589a8e1b5ded37393558652f95d9fdec3c59a1dfeab12e82db5e45'],
    [62, '05547e347dc1c22da6ea8013e361f236b1617f3eca4e64fb6b9b0c783f685d8f'],
    [63, 'af0b5bfaf89b750d29ef409d9b1c4a053bdbf231dd514ab8627bf53d1b25f54c'],
    [64, 'd8e8fdbd037f7cb20440875c07f655e40e92a47da68ad1c137b8d9dae7eb88af'],
    [65, 'e41654a88e63ea9377a6dc9cb0440c1abc0274865301c1de132ce7e4df0b20b1'],
    [66, '66f0bddd65397a37299003d0cf4cf436979096a276f325697a0323e77f48aba3'],
  ],
  'database-lifecycle': [[87, 'dab18713ccb8d6d6a4d57df1cad467c19d8baa31d6eda88d98a8d410aa97bb18']],
}
function databaseProofs(job) {
  const start = job.steps.findIndex(step => step.id === 'supabase-start')
  const stop = job.steps.findIndex(step => step.run === 'supabase stop --no-backup')
  if (start < 0 || stop <= start) throw new Error('Missing database proof boundaries.')
  return job.steps.slice(start + 1, stop)
}
function validateDatabaseInventory(jobs) {
  const primary = jobs[jobsByLane.database]
  if (!primary) throw new Error('Missing canonical database job.')
  const grantsName = 'Verify explicit server-only Data API grants without automatic defaults'
  const grantsCommand = 'bash scripts/check-data-api-grants-database.sh'
  const grantsPolicy = 'pnpm run check:data-api-migrations'
  const grantsSteps = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === grantsName || step.run?.includes(grantsCommand) || step.run?.includes(grantsPolicy)).map(step => ({ job, step })))
  if (grantsSteps.length && (grantsSteps.length !== 2 || grantsSteps.some(({ job, step }) => job !== primary || step.if)
    || grantsSteps.filter(({ step }) => step.run === grantsPolicy).length !== 1
    || grantsSteps.filter(({ step }) => step.name === grantsName && step.run === grantsCommand && databaseProofs(primary).includes(step)).length !== 1)) {
    throw new Error('Canonical explicit Data API grant proofs are missing, duplicated or changed.')
  }
  const notificationName = 'Verify student notification counts and execution privileges'
  const notificationScript = 'scripts/check-student-notification-counts.sql'
  const notificationCommand = `[[ "$(docker inspect supabase_db_pika --format '{{ index .Config.Labels "com.supabase.cli.project" }}')" == 'pika' ]]
docker port supabase_db_pika 5432/tcp | grep -Eq ':54322[[:space:]]*$'
docker exec -i supabase_db_pika psql -U postgres -d postgres -XqAt -v ON_ERROR_STOP=1 < scripts/check-student-notification-counts.sql`
  const notifications = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === notificationName || step.run?.includes(notificationScript)).map(step => ({ job, step })))
  if (notifications.length && (notifications.length !== 1 || notifications.some(({ job, step }) =>
    job !== primary || step.if || step.name !== notificationName || step.run !== notificationCommand
    || !databaseProofs(primary).includes(step)))) {
    throw new Error('Canonical student notification database proof is duplicated or changed.')
  }
  const repoLightDraftName = 'Verify RepoLight late submissions and private drafts'
  const repoLightDraftScript = 'scripts/check-repolight-late-draft-database.sql'
  const repoLightDraftCommand = notificationCommand.replace(notificationScript, repoLightDraftScript)
  const repoLightDraftSteps = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === repoLightDraftName || step.run?.includes(repoLightDraftScript)).map(step => ({ job, step })))
  if (repoLightDraftSteps.length && (repoLightDraftSteps.length !== 1 || repoLightDraftSteps.some(({ job, step }) =>
    job !== primary || step.if || step.name !== repoLightDraftName || step.run !== repoLightDraftCommand
    || !databaseProofs(primary).includes(step)))) {
    throw new Error('Canonical RepoLight late-draft database proof is duplicated or changed.')
  }
  const membershipName = 'Verify current-membership attendance allocation and retained delivery'
  const membershipCommand = 'bash scripts/check-attendance-membership-adoption-database.sh'
  const membershipSteps = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === membershipName || step.run?.includes(membershipCommand)).map(step => ({ job, step })))
  if (membershipSteps.length && (membershipSteps.length !== 1 || membershipSteps.some(({ job, step }) =>
    job !== primary || step.if || step.name !== membershipName || step.run !== membershipCommand
    || !databaseProofs(primary).includes(step)))) {
    throw new Error('Canonical attendance membership proof is duplicated or changed.')
  }
  const secondary = jobs[jobsByLane['database-lifecycle']]
  const homeVisibilityName = 'Verify personal joined classroom home visibility and concurrency'
  const homeVisibilityCommand = 'bash scripts/check-classroom-home-visibility-database.sh'
  const homeVisibilitySteps = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === homeVisibilityName || step.run?.includes(homeVisibilityCommand)).map(step => ({ job, step })))
  if (homeVisibilitySteps.length && (homeVisibilitySteps.length !== 1 || homeVisibilitySteps.some(({ job, step }) =>
    job !== primary || step.if || step.name !== homeVisibilityName || step.run !== homeVisibilityCommand
    || !databaseProofs(primary).includes(step)))) {
    throw new Error('Canonical personal home visibility proof is duplicated or changed.')
  }
  if (secondary) {
    for (const lane of ['database', 'database-lifecycle']) {
      const job = jobs[jobsByLane[lane]], proofs = databaseProofs(job)
      const namesDigest = createHash('sha256').update(JSON.stringify(proofs.map(step => step.name))).digest('hex')
      if (job.id !== jobsByLane[lane] || job.lane !== lane
        || !databaseProofInventories[lane].some(([count, digest]) => proofs.length === count && namesDigest === digest)
        || proofs.some(step => !step.run || step.uses || step.if)) {
        throw new Error(`Canonical ${lane} database proof inventory is incomplete, reordered or changed.`)
      }
    }
  } else {
    // Daily Log exists in supported generations and rejects a truncated split
    // prefix even if all new markers were erased. The earlier pre-SDK generation
    // predates both member-list/reorder; it still retains all seven SDK proofs.
    const proofs = databaseProofs(primary)
    const pair = [
      ['Verify isolated contextual Test member-list SDK reads', 'scripts/check-contextual-test-member-list-lifecycle.ts'],
      ['Verify isolated contextual Test owner reorder transactions', 'scripts/check-contextual-test-owner-reorder-lifecycle.ts'],
    ]
    const pairRequired = Boolean(jobs[jobsByLane['test-owner-sdk']])
      || pair.some(([name, script]) => primary.steps.some(step => step.name === name || step.run?.includes(script)))
    const sentinels = [
      ...(pairRequired ? pair : []),
      ['Verify contextual Daily Log save atomicity and privileges', 'scripts/check-contextual-daily-log-save-database.sh'],
    ]
    let previous = -1
    for (const [name, script] of sentinels) {
      const matches = primary.steps.filter(step => step.name === name || step.run?.includes(script))
      const index = proofs.indexOf(matches[0])
      if (matches.length !== 1 || matches[0].name !== name || !matches[0].run?.includes(script)
        || matches[0].if || index <= previous) throw new Error('Incomplete historical combined database proof inventory.')
      previous = index
    }
  }
  // The pre-attendance inventories remain exact historical profiles. When the
  // new proof is present, its one literal command belongs to the primary lane.
  const attendanceName = 'Verify contextual owner attendance policy snapshot and privileges'
  const attendanceScript = 'scripts/check-contextual-attendance-policy-database.sh'
  const attendance = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === attendanceName || step.run?.includes(attendanceScript)).map(step => ({ job, step })))
  if (attendance.length && (attendance.length !== 1 || attendance[0].job !== primary
    || attendance[0].step.name !== attendanceName || attendance[0].step.run !== `bash ${attendanceScript}`
    || attendance[0].step.if || !databaseProofs(primary).includes(attendance[0].step))) {
    throw new Error('Canonical attendance database proof is missing, duplicated or changed.')
  }
  const writeName = 'Verify contextual owner attendance policy writes and revocation fences'
  const writeScript = 'scripts/check-contextual-attendance-policy-write-database.sh'
  const writes = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === writeName || step.run?.includes(writeScript)).map(step => ({ job, step })))
  if (writes.length && (writes.length !== 1 || writes[0].job !== primary
    || writes[0].step.name !== writeName || writes[0].step.run !== `bash ${writeScript}`
    || writes[0].step.if || !databaseProofs(primary).includes(writes[0].step))) {
    throw new Error('Canonical attendance write database proof is missing, duplicated or changed.')
  }
  const sessionName = 'Verify contextual owner attendance session snapshot and privileges'
  const sessionScript = 'scripts/check-contextual-attendance-session-database.sh'
  const sessions = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === sessionName || step.run?.includes(sessionScript)).map(step => ({ job, step })))
  if (sessions.length && (sessions.length !== 1 || sessions[0].job !== primary
    || sessions[0].step.name !== sessionName || sessions[0].step.run !== `bash ${sessionScript}`
    || sessions[0].step.if || !databaseProofs(primary).includes(sessions[0].step))) {
    throw new Error('Canonical attendance session database proof is missing, duplicated or changed.')
  }
  const reportName = 'Verify contextual owner Daily Log attendance report snapshot and privileges'
  const reportScript = 'scripts/check-contextual-attendance-report-database.sh'
  const reports = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === reportName || step.run?.includes(reportScript)).map(step => ({ job, step })))
  if (reports.length && (reports.length !== 1 || reports[0].job !== primary
    || reports[0].step.name !== reportName || reports[0].step.run !== `bash ${reportScript}`
    || reports[0].step.if || !databaseProofs(primary).includes(reports[0].step))) {
    throw new Error('Canonical attendance report database proof is missing, duplicated or changed.')
  }
  const classroomOrderName = 'Verify contextual owner classroom list reorder transactions and privileges'
  const classroomOrderScript = 'scripts/check-contextual-classroom-list-reorder-database.sh'
  const classroomOrders = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === classroomOrderName || step.run?.includes(classroomOrderScript)).map(step => ({ job, step })))
  if (classroomOrders.length && (classroomOrders.length !== 1 || classroomOrders[0].job !== primary
    || classroomOrders[0].step.name !== classroomOrderName || classroomOrders[0].step.run !== `bash ${classroomOrderScript}`
    || classroomOrders[0].step.if || !databaseProofs(primary).includes(classroomOrders[0].step))) {
    throw new Error('Canonical classroom reorder database proof is missing, duplicated or changed.')
  }
  const guidanceName = 'Verify contextual owner frozen classroom authoring guidance and privileges'
  const guidanceScript = 'scripts/check-contextual-classroom-authoring-guidance-database.sh'
  const guidance = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === guidanceName || step.run?.includes(guidanceScript)).map(step => ({ job, step })))
  if (guidance.length && (guidance.length !== 1 || guidance[0].job !== primary
    || guidance[0].step.name !== guidanceName || guidance[0].step.run !== `bash ${guidanceScript}`
    || guidance[0].step.if || !databaseProofs(primary).includes(guidance[0].step))) {
    throw new Error('Canonical classroom authoring guidance database proof is missing, duplicated or changed.')
  }
  const previewName = 'Verify contextual dual-owner classroom guidance preview and privileges'
  const previewScript = 'scripts/check-contextual-classroom-guidance-preview-database.sh'
  const previews = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === previewName || step.run?.includes(previewScript)).map(step => ({ job, step })))
  if (previews.length && (previews.length !== 1 || previews[0].job !== primary
    || previews[0].step.name !== previewName || previews[0].step.run !== `bash ${previewScript}`
    || previews[0].step.if || !databaseProofs(primary).includes(previews[0].step))) {
    throw new Error('Canonical classroom guidance preview database proof is missing, duplicated or changed.')
  }
  const adoptionName = 'Verify contextual atomic classroom guidance adoption and privileges'
  const adoptionScript = 'scripts/check-contextual-classroom-guidance-adoption-database.sh'
  const adoptions = Object.values(jobs).flatMap(job => job.steps
    .filter(step => step.name === adoptionName || step.run?.includes(adoptionScript)).map(step => ({ job, step })))
  if (adoptions.length && (adoptions.length !== 1 || adoptions[0].job !== primary
    || adoptions[0].step.name !== adoptionName || adoptions[0].step.run !== `bash ${adoptionScript}`
    || adoptions[0].step.if || !databaseProofs(primary).includes(adoptions[0].step))) {
    throw new Error('Canonical classroom guidance adoption database proof is missing, duplicated or changed.')
  }
}

export function extractWorkflow(source) {
  const boundedEvidence = source.includes('ci-diagnostics.mjs')
  const lines = source.split(/\r?\n/)
  const optionalAppearanceProof = lines.includes('  appearance-classify:')
  const jobSelector = name => {
    const check = `needs.classify-changes.outputs.run_${name} == 'true'`
    return optionalAppearanceProof
      ? `    if: \${{ !cancelled() && needs.classify-changes.result == 'success' && ${check} }}`
      : `    if: ${check}`
  }
  const environmentHeaders = lines.map((line, index) => /^env:/.test(line) ? index : -1).filter(index => index !== -1)
  let workflowEnv = {}
  if (environmentHeaders.length) {
    const start = environmentHeaders[0]
    if (environmentHeaders.length !== 1 || lines[start] !== 'env:') throw new Error('Unsupported workflow environment.')
    let end = start + 1
    while (end < lines.length && !/^\S/.test(lines[end])) end += 1
    workflowEnv = literalEnvironment(lines.slice(start + 1, end), 2)
    if (Object.keys(workflowEnv).length !== 1 || !['public.ecr.aws', 'ghcr.io'].includes(workflowEnv.SUPABASE_INTERNAL_IMAGE_REGISTRY)) {
      throw new Error('Unsupported workflow environment; expected the pinned Supabase image registry.')
    }
  }
  const split = lines.includes(`  ${jobsByLane['test-owner-sdk']}:`)
  const sdkPartitioned = lines.includes(`  ${jobsByLane['test-owner-sdk-lifecycle']}:`)
  const databaseSplit = lines.includes(`  ${jobsByLane['database-lifecycle']}:`)
  if (!databaseSplit && /architecture-database-contracts-lifecycle|DATABASE_LIFECYCLE_RESULT|--lane database-lifecycle/.test(source)) throw new Error('Missing or renamed canonical database lifecycle job in partitioned workflow.')
  const lightPartitioned = source.includes('# Light inventory is validated before any partition executes.')
  const browserSplit = lines.includes(`  ${jobsByLane['browser-dark']}:`)
  const browserPatternSplit = lines.includes(`  ${jobsByLane['browser-pattern-dark']}:`)
  // Historical reviewed commits retain all seven proofs in the original job.
  // A damaged split workflow must never silently become a legacy plan.
  if (!split && /contextual-test-owner-sdk|TEST_OWNER_SDK_RESULT/.test(source)) throw new Error('Missing or renamed canonical SDK job in split workflow.')
  if (!sdkPartitioned && /contextual-test-owner-sdk-lifecycle|TEST_OWNER_SDK_LIFECYCLE_RESULT/.test(source)) throw new Error('Missing or renamed canonical SDK lifecycle job in partitioned workflow.')
  if (sdkPartitioned && !split) throw new Error('Missing canonical primary SDK job in partitioned workflow.')
  if (!browserSplit && /browser-experience-dark|BROWSER_DARK_RESULT|pnpm e2e:ci --project=/.test(source)) throw new Error('Missing or renamed canonical dark browser job in split workflow.')
  if (!browserPatternSplit && /browser-pattern-lab-dark|BROWSER_PATTERN_DARK_RESULT|--lane browser-pattern-dark/.test(source)) throw new Error('Missing or renamed canonical Pattern Lab dark browser job in family-partitioned workflow.')
  if (browserPatternSplit && !browserSplit) throw new Error('Missing canonical Experience dark browser job in family-partitioned workflow.')
  const jobs = {}
  for (const [lane, id] of Object.entries(jobsByLane)) {
    if (!databaseSplit && lane === 'database-lifecycle') continue
    if (!split && lane === 'test-owner-sdk') continue
    if (!sdkPartitioned && lane === 'test-owner-sdk-lifecycle') continue
    if (!browserSplit && lane === 'browser-dark') continue
    if (!browserPatternSplit && lane === 'browser-pattern-dark') continue
    const starts = lines.map((line, index) => line === `  ${id}:` ? index : -1).filter(index => index !== -1)
    if (starts.length !== 1) throw new Error(`Missing or duplicate canonical job: ${id}`)
    const start = starts[0] + 1
    let end = start
    while (end < lines.length && !/^  [a-z][a-z-]*:$/.test(lines[end])) end += 1
    const body = lines.slice(start, end)
    const stepsIndex = body.findIndex(line => line === '    steps:')
    if (stepsIndex === -1) throw new Error(`Missing steps in ${id}.`)
    const header = body.slice(0, stepsIndex)
    const hostedLight = lane === 'browser' && header.includes(hostedLightName)
    const hostedMetadataIndexes = new Set()
    if (hostedLight) {
      const metadataStart = header.indexOf(hostedLightMetadata[0])
      if (header.filter(line => line.startsWith('    name:')).length !== 1 || metadataStart < 0
        || hostedLightMetadata.some((line, index) => header[metadataStart + index] !== line)
        || body.filter(line => line === `        run: ${hostedLightCommand}`).length !== 1
        || body.filter(line => line === `          name: ${hostedLightUpload}`).length !== 1) {
        throw new Error('Canonical hosted light browser shard profile changed.')
      }
      for (let index = 0; index < hostedLightMetadata.length; index += 1) hostedMetadataIndexes.add(metadataStart + index)
    }
    const permissionHeaders = header.map((line, index) => line === '    permissions:' ? index : -1).filter(index => index !== -1)
    const permissions = {}
    if (permissionHeaders.length) {
      if (permissionHeaders.length !== 1) throw new Error('Duplicate CI registry permissions.')
      const index = permissionHeaders[0]
      if (header[index + 1] !== '      contents: read' || header[index + 2] !== '      packages: read'
        || /^ {6}\S/.test(header[index + 3] ?? '')) throw new Error('Supabase registry permissions must be read-only and exact.')
      Object.assign(permissions, { contents: 'read', packages: 'read' })
    }
    for (const [index, line] of header.entries()) {
      if (hostedMetadataIndexes.has(index) || (hostedLight && line === hostedLightName)) continue
      if (line.startsWith('    name:') && line.includes('${{')) throw new Error('Unsupported canonical job name interpolation.')
      if (permissionHeaders.length && index > permissionHeaders[0] && index <= permissionHeaders[0] + 2) continue
      if (!line.trim() || line.trimStart().startsWith('#') || /^ {6}[A-Z][A-Z0-9_]*:/.test(line)) continue
      if (line.startsWith('    permissions:') && line !== '    permissions:') throw new Error('Unsupported inline CI permissions.')
      if (!/^    (?:name|needs|if|runs-on|timeout-minutes|env|permissions):/.test(line)) throw new Error(`Unsupported canonical job property in ${id}: ${line.trim()}`)
    }
    if (databaseSplit && ['database', 'database-lifecycle'].includes(lane)) {
      const header = body.slice(0, stepsIndex)
      const required = ['    needs: classify-changes', jobSelector('database'), '    timeout-minutes: 90',
        lane === 'database-lifecycle' && !boundedEvidence ? '    runs-on: ubuntu-latest' : '    runs-on: ${{ fromJSON(needs.classify-changes.outputs.heavy_runner) }}']
      if (required.some(line => header.filter(value => value === line).length !== 1) || header.includes('    env:')) throw new Error(`Canonical ${lane} database job topology changed.`)
    }
    if (isBrowserLane(lane)) {
      const header = body.slice(0, stepsIndex)
      const required = ['    needs: classify-changes', jobSelector('browser'), '    timeout-minutes: 90',
        lane === 'browser' || boundedEvidence ? '    runs-on: ${{ fromJSON(needs.classify-changes.outputs.heavy_runner) }}' : '    runs-on: ubuntu-latest']
      if (required.some(line => header.filter(value => value === line).length !== 1)) throw new Error(`Canonical ${lane} browser job topology changed.`)
    }
    if (boundedEvidence && header.filter(line => line === '    runs-on: ${{ fromJSON(needs.classify-changes.outputs.heavy_runner) }}').length !== 1) throw new Error(`Canonical ${lane} heavy compute routing changed.`)
    const envIndex = body.slice(0, stepsIndex).findIndex(line => line === '    env:')
    const jobEnv = envIndex === -1 ? {} : literalEnvironment(body.slice(envIndex + 1, stepsIndex), 6)
    if (Object.hasOwn(jobEnv, 'SUPABASE_INTERNAL_IMAGE_REGISTRY')) throw new Error('Job cannot override the shared Supabase image registry.')
    const env = { ...workflowEnv, ...jobEnv }
    const steps = []
    let chunk = []
    for (const line of body.slice(stepsIndex + 1)) {
      if (/^      - /.test(line)) {
        if (chunk.length) steps.push(parseStep(chunk, hostedLight))
        chunk = [line]
      } else if (chunk.length) chunk.push(line)
      else if (line.trim() && !line.trimStart().startsWith('#')) throw new Error(`Unsupported steps syntax in ${id}.`)
    }
    if (chunk.length) steps.push(parseStep(chunk, hostedLight))
    if (!steps.length) throw new Error(`No steps in ${id}.`)
    if (steps.some(step => Object.hasOwn(step.env, 'SUPABASE_INTERNAL_IMAGE_REGISTRY'))) throw new Error('Step cannot override the shared Supabase image registry.')
    jobs[id] = { id, lane, env, permissions, steps }
    if (hostedLight) {
      for (const [name, receiptId] of [['Run combined browser contracts', 'browser-contracts'],
        ['Stop ephemeral database', 'browser-stop-db'], [registryCleanupName, 'supabase-registry-cleanup']]) {
        const matches = steps.filter(step => step.name === name || step.id === receiptId)
        if (matches.length !== 1 || matches[0].name !== name || matches[0].id !== receiptId) {
          throw new Error('Canonical hosted light browser receipt step binding changed.')
        }
      }
    }
    if (boundedEvidence) validateDiagnosticPolicy(jobs[id], true)
    validateLaneSafety(jobs[id])
  }
  validateDatabaseInventory(jobs)
  if (databaseSplit) {
    const gate = source.split('  pr-gate:\n')[1] ?? ''
    for (const line of ['      - architecture-database-contracts-lifecycle',
      '          DATABASE_LIFECYCLE_RESULT: ${{ needs.architecture-database-contracts-lifecycle.result }}',
      '          if [[ "$DATABASE_REQUIRED" == "true" && "$DATABASE_LIFECYCLE_RESULT" != "success" ]]; then']) {
      if (gate.split('\n').filter(value => value === line).length !== 1) throw new Error('Canonical database lifecycle gate closure changed.')
    }
  }
  for (const [profile, name] of ownerProofs) {
    const proofOwner = sdkPartitioned && lifecycleProofs.has(profile) ? jobsByLane['test-owner-sdk-lifecycle']
      : split ? jobsByLane['test-owner-sdk'] : jobsByLane.database
    const script = `scripts/check-contextual-test-owner-${profile}-lifecycle.ts`
    const matches = Object.values(jobs).flatMap(job => job.steps
      .filter(step => step.name === name || step.run?.includes(script)).map(step => ({ job, step })))
    const variable = `test_owner_${profile.replaceAll('-', '_')}`
    const step = matches[0]?.step
    const owner = jobs[proofOwner]
    if (matches.length !== 1 || matches[0].job.id !== proofOwner || step.name !== name || step.if
      || owner.steps.indexOf(step) <= owner.steps.findIndex(value => value.id === 'supabase-start')
      || owner.steps.indexOf(step) >= owner.steps.findIndex(value => value.run === 'supabase stop --no-backup')
      || source.split(script).length !== 3 || step.run?.split(script).length !== 3
      || !step.run?.includes(`${script} --reviewed-head "$${variable}_head" --mode normal`)
      || !step.run.includes(`for ${variable}_mode in after-fixture before-capture; do`)
      || !step.run.includes(`${script} --reviewed-head "$${variable}_head" --mode "$${variable}_mode"`)
      || !step.run.includes(`[[ "$${variable}_status" -eq 1 ]] || exit 1`)
      || !step.run.includes(`[[ "$(wc -l < "$${variable}_log" | tr -d ' ')" -eq 2 ]] || exit 1`)
      || !step.run.includes(`grep -Fx "FAIL forced isolated test-owner-${profile} lifecycle: \${${variable}_mode}."`)
      || !step.run.includes(`grep -Fx 'PASS isolated test-owner-${profile} exact teardown and unchanged canonical baseline.'`)) {
      throw new Error(`Canonical ${sdkPartitioned ? 'partitioned' : split ? 'split' : 'legacy'} SDK proof inventory is incomplete or changed: ${profile}`)
    }
  }
  for (const lane of split ? ['test-owner-sdk', ...(sdkPartitioned ? ['test-owner-sdk-lifecycle'] : [])] : []) {
    const expectedProfiles = sdkPartitioned ? ownerProofs.filter(([profile]) => lifecycleProofs.has(profile) === (lane === 'test-owner-sdk-lifecycle')).length : ownerProofs.length
    if (jobs[jobsByLane[lane]].steps.filter(step => step.run?.includes('--reviewed-head')).length !== expectedProfiles) {
      throw new Error(`Canonical ${lane} SDK proof inventory has unexpected profiles.`)
    }
  }
  // Never accept a partial partition as the historical combined browser lane.
  const browserLanes = ['browser', ...(browserSplit ? ['browser-dark'] : []), ...(browserPatternSplit ? ['browser-pattern-dark'] : [])]
  for (const lane of browserLanes) {
    const commands = jobs[jobsByLane[lane]].steps.filter(step => /\bpnpm e2e:ci\b|\bci-browser-(?:dark|light)-partitions\.mjs\b/.test(step.run ?? ''))
    const expected = !browserSplit ? 'pnpm e2e:ci'
      : lane === 'browser-dark' && !browserPatternSplit ? historicalDarkCommand
        : lane === 'browser' && !lightPartitioned ? historicalLightCommand : browserCommands[lane]
    if (commands.length !== 1 || commands[0].if || commands[0].run !== expected) {
      throw new Error(`Canonical ${lane} browser coverage command is missing or changed.`)
    }
  }
  // Every supported browser generation retains its exact selected-evidence gate.
  const gate = source.split('  pr-gate:\n')[1] ?? ''
  for (const line of ['    name: PR Gate', '    if: >-', '      always() &&',
    "      (github.event_name == 'workflow_dispatch' || github.event.pull_request.draft == false)", boundedEvidence ? `    runs-on: \${{ fromJSON(needs.classify-changes.result == 'success' && needs.classify-changes.outputs.heavy_runner || '["ubuntu-latest"]') }}` : '    runs-on: ubuntu-latest']) {
    if (gate.split('\n').filter(value => value === line).length !== 1) throw new Error('Canonical browser PR gate routing changed.')
  }
  if (lines.includes(hostedLightName)) {
    for (const [name, expression] of [
      ['LIGHT_BROWSER_MODE', 'needs.classify-changes.outputs.light_browser_mode'],
      ['LIGHT_BROWSER_SERIAL_RECEIPT', 'needs.browser-experience-matrix.outputs.serial_receipt'],
      ['LIGHT_BROWSER_SHARD_ONE_RECEIPT', 'needs.browser-experience-matrix.outputs.shard_one_receipt'],
      ['LIGHT_BROWSER_SHARD_TWO_RECEIPT', 'needs.browser-experience-matrix.outputs.shard_two_receipt'],
    ]) {
      const entries = gate.split('\n').filter(line => line.startsWith(`          ${name}:`))
      if (entries.length !== 1 || entries[0] !== `          ${name}: \${{ ${expression} }}`) {
        throw new Error('Canonical hosted light browser gate receipt binding changed.')
      }
    }
  }
  for (const lane of browserLanes) {
    const id = jobsByLane[lane]
    const variable = { browser: 'BROWSER_RESULT', 'browser-dark': 'BROWSER_DARK_RESULT', 'browser-pattern-dark': 'BROWSER_PATTERN_DARK_RESULT' }[lane]
    const guard = `          if [[ "$BROWSER_REQUIRED" == "true" && "$${variable}" != "success" ]]; then`
    for (const line of [`      - ${id}`, `          ${variable}: \${{ needs.${id}.result }}`, guard]) {
      if (gate.split('\n').filter(value => value === line).length !== 1) throw new Error(`Canonical ${lane} browser gate closure changed.`)
    }
    const label = { browser: 'Browser Experience Matrix', 'browser-dark': 'Browser Experience Matrix Dark', 'browser-pattern-dark': 'Browser Pattern Lab Dark' }[lane]
    const failureBlock = `${guard}\n            echo "${label} was required but ended: $${variable}"\n            exit 1\n          fi\n`
    if (gate.split(failureBlock).length !== 2) throw new Error(`Canonical ${lane} browser gate failure block changed.`)
  }
  return jobs
}

export function selectPlan(jobs, lane) {
  if (!Object.hasOwn(jobsByLane, lane) && lane !== 'all') throw new Error('Unknown CI lane.')
  validateDatabaseInventory(jobs)
  const databaseSplit = Boolean(jobs[jobsByLane['database-lifecycle']])
  if (lane === 'database-lifecycle' && !databaseSplit) throw new Error('The selected historical workflow has no separate database-lifecycle lane; use --lane database.')
  // Keep database and SDK aliases complete; all local jobs stay serial, with
  // guarded startup/cleanup on the same dedicated disposable daemon.
  const split = Boolean(jobs[jobsByLane['test-owner-sdk']])
  const sdkPartitioned = Boolean(jobs[jobsByLane['test-owner-sdk-lifecycle']])
  const browserSplit = Boolean(jobs[jobsByLane['browser-dark']])
  const browserPatternSplit = Boolean(jobs[jobsByLane['browser-pattern-dark']])
  if (lane === 'test-owner-sdk' && !split) throw new Error('The selected historical workflow has no separate test-owner-sdk lane; use --lane database.')
  if (lane === 'test-owner-sdk-lifecycle' && !sdkPartitioned) throw new Error('The selected historical workflow has no separate test-owner-sdk-lifecycle lane; use --lane test-owner-sdk or database.')
  if (lane === 'browser-dark' && !browserSplit) throw new Error('The selected historical workflow has no separate browser-dark lane; use --lane browser.')
  if (lane === 'browser-pattern-dark' && !browserPatternSplit) throw new Error('The selected historical workflow has no separate browser-pattern-dark lane; use --lane browser-dark or browser.')
  const sdkLanes = split ? ['test-owner-sdk', ...(sdkPartitioned ? ['test-owner-sdk-lifecycle'] : [])] : []
  const lanes = lane === 'all' ? Object.keys(jobsByLane).filter(value => jobs[jobsByLane[value]])
    : lane === 'database' ? ['database', ...(databaseSplit ? ['database-lifecycle'] : []), ...sdkLanes]
      : lane === 'test-owner-sdk' ? sdkLanes
        : lane === 'browser' && browserSplit ? ['browser', 'browser-dark', ...(browserPatternSplit ? ['browser-pattern-dark'] : [])]
          : lane === 'browser-dark' && browserPatternSplit ? ['browser-dark', 'browser-pattern-dark'] : [lane]
  const plan = lanes.map(value => jobs[jobsByLane[value]])
  if (plan.some((job, index) => !job || job.id !== jobsByLane[lanes[index]] || job.lane !== lanes[index]) || new Set(plan.map(job => job.id)).size !== plan.length) throw new Error('Incomplete or duplicate canonical local CI plan.')
  return plan
}

function validateDiagnosticPolicy(job, required = false) {
  const bounded = job.steps.filter(step => step.run?.includes('ci-diagnostics.mjs') || step.id === 'failure-diagnostics' || step.name?.includes('bounded failure diagnostics'))
  if (!required && !bounded.length) return // Reviewed historical workflows keep their original local storage behavior.
  const expected = job.lane === 'test-build' || isBrowserLane(job.lane)
  const prepare = bounded.find(step => step.name === 'Prepare bounded failure diagnostics')
  const uploads = job.steps.filter(step => step.uses === 'actions/upload-artifact@v7')
  if (expected) {
    const upload = uploads[0]
    const condition = job.lane === 'test-build' ? `failure() && ${selector}` : 'failure()'
    if (!prepare || prepare.id !== 'failure-diagnostics' || prepare.if !== condition || prepare.run !== 'node scripts/ci-diagnostics.mjs collect'
      || prepare.shell || Object.keys(prepare.env).length || Object.keys(prepare.with).length
      || uploads.length !== 1 || upload.name !== 'Upload bounded failure diagnostics' || upload.if !== diagnosticUploadCondition
      || upload.shell || upload.id || Object.keys(upload.env).length || job.steps.indexOf(upload) !== job.steps.indexOf(prepare) + 1
      || JSON.stringify(upload.with) !== JSON.stringify({ name: `${job.id}-failure`, path: 'ci-failure-diagnostics/', 'retention-days': '1', 'if-no-files-found': 'ignore' })) {
      throw new Error(`Canonical ${job.lane} bounded failure diagnostics changed.`)
    }
  } else if (uploads.length || prepare) throw new Error('Database proof jobs must not upload artifacts.')
  for (const step of bounded.filter(step => step !== prepare && step.uses !== 'actions/upload-artifact@v7')) {
    if (step.name !== 'Summarize sanitized Test proof timings' || step.run !== 'node scripts/ci-diagnostics.mjs proof-summary' || step.if !== 'always()'
      || !['database', 'test-owner-sdk'].includes(job.lane) || step.id || step.shell || Object.keys(step.env).length || Object.keys(step.with).length) throw new Error('Canonical bounded proof summary changed.')
  }
}

export function validateLaneSafety(job) {
  validateDiagnosticPolicy(job)
  const preflight = job.steps.filter(step => step.id === 'ci-isolation' || step.name === 'Verify isolated CI runner')
  if (preflight.length !== 1 || preflight[0].id !== 'ci-isolation' || preflight[0].if || preflight[0].run !== `node scripts/ci-runner-preflight.mjs --lane ${job.lane}`) throw new Error(`Canonical ${job.lane} preflight is missing or changed.`)
  const registrySteps = job.steps.filter(step => step.githubOnlyRegistry || step.name === registryLoginName || step.name === registryCleanupName
    || ['supabase-registry-auth', 'supabase-registry-cleanup'].includes(step.id) || step.run?.includes('ci-supabase-registry-auth.mjs'))
  const authenticated = job.lane !== 'test-build' && job.env.SUPABASE_INTERNAL_IMAGE_REGISTRY === 'ghcr.io'
  const permissions = job.permissions ?? {}
  if (!authenticated && (registrySteps.length || Object.keys(permissions).length)) throw new Error('Registry credentials require the exact authenticated Supabase plan.')
  if (job.lane === 'test-build') return
  const starts = job.steps.filter(step => step.id === 'supabase-start' || /\bsupabase\s+start\b/.test(step.run ?? ''))
  const stops = job.steps.filter(step => /\bsupabase\s+stop\b/.test(step.run ?? ''))
  if (starts.length !== 1 || starts[0].id !== 'supabase-start' || starts[0].if || starts[0].run !== startCommand || stops.length !== 1 || stops[0].run !== 'supabase stop --no-backup' || stops[0].if !== cleanupCondition) throw new Error(`Canonical ${job.lane} startup or cleanup changed; update the local safety contract.`)
  const login = registrySteps.find(step => step.name === registryLoginName)
  const cleanup = registrySteps.find(step => step.name === registryCleanupName)
  if (authenticated && (Object.keys(permissions).length !== 2 || permissions.contents !== 'read' || permissions.packages !== 'read'
    || registrySteps.length !== 2 || !login || !cleanup
    || login.id !== 'supabase-registry-auth' || login.run !== registryLoginCommand || login.githubOnlyRegistry !== 'login' || login.if || login.shell
    || cleanup.id !== 'supabase-registry-cleanup' || cleanup.run !== registryCleanupCommand || cleanup.githubOnlyRegistry !== 'cleanup' || cleanup.if !== 'always()' || cleanup.shell
    || Object.keys(login.env).length || Object.keys(cleanup.env).length || Object.keys(login.with).length || Object.keys(cleanup.with).length
    || job.steps.indexOf(login) <= job.steps.indexOf(preflight[0]) || job.steps.indexOf(login) !== job.steps.indexOf(starts[0]) - 1
    || job.steps.indexOf(cleanup) !== job.steps.indexOf(stops[0]) + 1)) throw new Error(`Canonical ${job.lane} registry authentication/cleanup changed.`)
  if (job.steps.indexOf(preflight[0]) >= job.steps.indexOf(starts[0]) || job.steps.indexOf(starts[0]) >= job.steps.indexOf(stops[0]) || job.steps.some((step, index) => index > job.steps.indexOf(stops[0]) && step.run && step !== cleanup && step.name !== 'Summarize sanitized Test proof timings')) throw new Error(`Canonical ${job.lane} preflight/start/cleanup order changed.`)
}

export function shouldRun(condition, failed, outcomes = {}) {
  if (condition && !conditions.has(condition)) throw new Error(`Unsupported condition: ${condition}`)
  if (condition === 'always()') return true
  if (condition === cleanupCondition) return outcomes['ci-isolation'] === 'success' && ['success', 'failure'].includes(outcomes['supabase-start'])
  if (condition === diagnosticUploadCondition) return failed && outcomes['failure-diagnostics'] === 'success'
  if (condition === 'failure()' || condition === `failure() && ${selector}`) return failed
  return !failed
}

export function localEnvironment(input) {
  // No provider credentials, NODE_OPTIONS, env-file inputs, or developer app
  // settings may cross into the disposable checkout. Docker connection settings
  // select the dedicated daemon whose empty resource inventory preflight checks.
  const allowed = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'USER', 'LOGNAME', 'SHELL',
    'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH',
    'PNPM_HOME', 'NVM_BIN', 'NVM_DIR', 'VOLTA_HOME', 'ASDF_DIR', 'ASDF_DATA_DIR',
    'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'LANG', 'LC_ALL']
  return { ...Object.fromEntries(allowed.filter(key => typeof input[key] === 'string').map(key => [key, input[key]])),
    CI: 'true', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
}

function command(binary, args, cwd, env) {
  return execFileSync(binary, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function stripEnvironmentFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === '.git') continue
    const path = join(directory, entry.name)
    if (entry.name.startsWith('.env') && entry.name !== '.env.example') rmSync(path, { force: true, recursive: entry.isDirectory() })
    else if (entry.isDirectory()) stripEnvironmentFiles(path)
  }
}

export function importedEnvironment(path) {
  const env = {}
  for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/)
    if (!match || !['STORE_PATH', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY'].includes(match[1]) || match[2].includes('\r') || match[1] in env) throw new Error('Unsupported local GITHUB_ENV entry.')
    env[match[1]] = match[2]
  }
  return env
}

export class CiProcessGroupError extends Error {
  constructor() {
    super('CI process group did not stop; inspect the dedicated VM before retrying')
  }
}

async function terminateGroup(pid, graceMs) {
  const alive = () => {
    try { process.kill(-pid, 0); return true }
    catch (error) { return error.code !== 'ESRCH' }
  }
  const signal = value => { try { process.kill(-pid, value) } catch {} }
  signal('SIGTERM')
  const escalateAt = Date.now() + graceMs
  let escalated = false
  while (alive()) {
    if (!escalated && Date.now() >= escalateAt) { signal('SIGKILL'); escalated = true }
    if (Date.now() > escalateAt + 2_000) throw new CiProcessGroupError()
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

export async function executeStep(script, cwd, env, onChild, logPath, { terminationGraceMs = 10_000 } = {}) {
  return await new Promise((resolveStep, reject) => {
    const log = openSync(logPath, 'w', 0o600)
    const child = spawn('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script], { cwd, env, stdio: ['ignore', log, log], detached: true })
    let closed = false
    let termination
    let outcome = 128
    const finish = () => {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      closeSync(log)
      onChild(null)
    }
    const terminate = () => {
      if (closed || termination) return
      // Await the whole group, including descendants that outlive Bash. Never
      // clear escalation merely because the process-group leader exits.
      termination = terminateGroup(child.pid, terminationGraceMs).then(() => {
        finish()
        resolveStep(outcome === 0 ? 128 : outcome)
      }, error => {
        child.unref()
        finish()
        reject(error)
      })
    }
    const timeout = setTimeout(terminate, script === 'supabase stop --no-backup' ? 120_000 : 90 * 60_000)
    child.once('error', error => { finish(); reject(error) })
    child.once('exit', (code, signal) => {
      outcome = code === 0 ? 0 : code ?? (signal ? 128 : 1)
      if (!termination) { finish(); resolveStep(outcome) }
    })
    onChild(child, terminate)
  })
}

// The injectable executor makes refusal, partial startup and interruption
// behavior testable without invoking Docker, installing tools, or replaying SQL.
export async function runLane(job, checkout, temp, env, { execute = executeStep, interrupted = () => false, onChild = () => {} } = {}) {
  validateLaneSafety(job)
  let startedDatabase = false
  let stopSucceeded = false
  let laneFailed = false
  let cleanupSafe = true
  const outcomes = {}
  let laneEnv = { ...env, ...job.env, GITHUB_WORKSPACE: checkout, RUNNER_TEMP: temp }
  try {
    // The canonical workflow repeats this guard before its contracts. Locally,
    // also refuse an unsafe checkout/daemon before dependency install hooks run.
    if (interrupted()) return false
    const earlyLog = join(temp, `${job.lane}-early-preflight.log`)
    const earlyStatus = await execute(`node scripts/ci-runner-preflight.mjs --lane ${job.lane}`, checkout, laneEnv, onChild, earlyLog)
    if (earlyStatus !== 0) {
      console.error(`Local CI preflight refused ${job.lane}. Log: ${earlyLog}\n${readFileSync(earlyLog, 'utf8')}`)
      return true
    }
    rmSync(join(checkout, 'ci-failure-diagnostics'), { recursive: true, force: true })
    if (isBrowserLane(job.lane)) {
      // A setup failure must not label the preceding lane's reports as its own.
      // The runner uses a private disposable checkout; remove only browser output.
      for (const directory of ['playwright-report', 'test-results']) rmSync(join(checkout, directory), { recursive: true, force: true })
    }
    for (const [index, step] of job.steps.entries()) {
      if (interrupted() && step.run !== 'supabase stop --no-backup') { if (step.id) outcomes[step.id] = 'skipped'; continue }
      if (!shouldRun(step.if, laneFailed || interrupted(), outcomes)) { if (step.id) outcomes[step.id] = 'skipped'; continue }
      if (step.githubOnlyRegistry) {
        console.log(`Local setup override: ${step.name}; GitHub workflow credentials are not imported or executed locally.`)
        if (step.id) outcomes[step.id] = 'success'
        continue
      }
      if (step.uses) {
        console.log(`Local setup override: ${step.name}`)
        if (step.uses === 'actions/upload-artifact@v7' && isBrowserLane(job.lane) && step.with.path !== 'ci-failure-diagnostics/') {
          // The next serial partition overwrites Playwright's output directories.
          // Retain only the canonical diagnostics; never copy .auth or symlinks.
          const destination = join(temp, `${job.lane}-diagnostics`)
          mkdirSync(destination, { recursive: true, mode: 0o700 })
          for (const directory of ['playwright-report', 'test-results']) {
            const source = join(checkout, directory)
            if (existsSync(source)) cpSync(source, join(destination, directory), {
              recursive: true, filter: path => !lstatSync(path).isSymbolicLink(),
            })
          }
          console.log(`Local browser diagnostics: ${destination}`)
        }
        if (step.with.path === 'ci-failure-diagnostics/' && existsSync(join(checkout, 'ci-failure-diagnostics'))) {
          const destination = join(temp, `${job.lane}-diagnostics`)
          cpSync(join(checkout, 'ci-failure-diagnostics'), destination, { recursive: true, filter: path => !lstatSync(path).isSymbolicLink() })
          console.log(`Local bounded failure diagnostics: ${destination}`)
        }
        if (step.id) outcomes[step.id] = 'success'
        continue
      }
      if (step.localOverride) console.log(step.localOverride)
      const envFile = join(temp, `${job.lane}-${index}.env`)
      const summary = join(temp, `${job.lane}-${index}.summary.md`)
      writeFileSync(envFile, '', { mode: 0o600 })
      writeFileSync(summary, '', { mode: 0o600 })
      if (step.run === startCommand) {
        if (outcomes['ci-isolation'] !== 'success') throw new Error('Supabase start requires successful isolated-runner preflight.')
        startedDatabase = true
      }
      console.log(`\nRunning ${job.lane}: ${step.name}`)
      const log = join(temp, `${job.lane}-${index}.log`)
      const status = await execute(step.run, checkout, { ...laneEnv, ...step.env, GITHUB_ENV: envFile, GITHUB_STEP_SUMMARY: summary }, onChild, log)
      if (step.id) outcomes[step.id] = status === 0 ? 'success' : 'failure'
      if (step.run === 'supabase stop --no-backup') stopSucceeded = status === 0
      if (status !== 0) { laneFailed = true; console.error(`FAIL ${step.name} (status ${status}). Log: ${log}\n${readFileSync(log, 'utf8')}`) }
      else {
        console.log(`PASS ${step.name}. Log: ${log}`)
        laneEnv = { ...laneEnv, ...importedEnvironment(envFile) }
      }
    }
  } catch (error) {
    if (error instanceof CiProcessGroupError) cleanupSafe = false
    throw error
  } finally {
    if (startedDatabase && !stopSucceeded && !cleanupSafe) {
      console.error('A CI process group may still be running; no database cleanup was attempted. Inspect the dedicated VM.')
    }
    if (startedDatabase && !stopSucceeded && cleanupSafe) {
      console.log('Cleaning up the disposable Supabase stack started by this lane.')
      const status = await execute('supabase stop --no-backup', checkout, laneEnv, onChild, join(temp, `${job.lane}-cleanup.log`))
      if (status !== 0) { laneFailed = true; console.error('Disposable Supabase cleanup failed; inspect the retained receipts and dedicated daemon.') }
    }
  }
  return laneFailed
}

async function main() {
  const args = parseArguments(process.argv.slice(2))
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const env = localEnvironment(process.env)
  const sha = command('git', ['rev-parse', '--verify', `${args.ref ?? 'HEAD'}^{commit}`], root, env)
  if (!/^[a-f0-9]{40}$/.test(sha) || (args.ref && args.ref !== 'HEAD' && sha !== args.ref)) throw new Error('The exact commit could not be resolved.')
  const source = command('git', ['show', `${sha}:.github/workflows/ci.yml`], root, env)
  const plan = selectPlan(extractWorkflow(source), args.lane)
  const migrations = command('git', ['ls-tree', '-r', '--name-only', sha, '--', 'supabase/migrations'], root, env).split('\n').filter(Boolean).sort()
  console.log(`Local CI commit: ${sha}\nSource: canonical CI workflow at this commit\nLanes: ${plan.map(job => job.lane).join(', ')}`)
  for (const job of plan) {
    console.log(`\n${job.lane}:`)
    for (const step of job.steps) console.log(`- ${step.name}: ${step.uses ? `local override (${step.uses}); pinned tools verified, cache/artifact actions skipped` : step.localOverride ?? step.run}`)
  }
  const hasDatabase = plan.some(job => job.lane !== 'test-build')
  if (hasDatabase) {
    console.log(`\nComplete disposable migration replay (${migrations.length} files):\n${migrations.join('\n')}`)
    console.log('Database/browser lanes require a dedicated Linux VM and Docker daemon, with one runner and no developer resources.')
  }
  if (args.dryRun) return
  if (hasDatabase && !args.acknowledged) throw new Error('Review this exact commit and migration inventory, then repeat with --ack=DISPOSABLE_CI_DATABASE. No database was started.')
  if (hasDatabase && process.platform !== 'linux') throw new Error('Disposable database/browser CI requires Linux.')
  if (process.versions.node.split('.')[0] !== '24') throw new Error('Node 24 is required.')
  if (command('pnpm', ['--version'], root, env) !== '10.25.0') throw new Error('pnpm 10.25.0 is required.')
  if (hasDatabase && command('supabase', ['--version'], root, env) !== '2.103.0') throw new Error('Supabase CLI 2.103.0 is required.')
  const temp = mkdtempSync(join(tmpdir(), 'pika-ci-local-'))
  const checkout = join(temp, 'source')
  console.log(`\nLocal CI checkout and receipts: ${temp}`)
  command('git', ['-c', 'core.hooksPath=/dev/null', 'clone', '--no-hardlinks', '--no-checkout', '--', root, checkout], root, env)
  command('git', ['-c', 'core.hooksPath=/dev/null', 'checkout', '--detach', sha], checkout, env)
  stripEnvironmentFiles(checkout)
  let terminateChild = null
  let interrupted = false
  const interrupt = () => {
    interrupted = true
    terminateChild?.()
  }
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  let failed = false
  try {
    for (const job of plan) {
      if (failed || interrupted) break
      failed ||= await runLane(job, checkout, temp, env, {
        interrupted: () => interrupted,
        onChild: (child, terminate) => { terminateChild = child ? terminate : null },
      })
    }
    if (failed || interrupted) throw new Error(`Local CI ${interrupted ? 'interrupted' : 'failed'}. Receipts retained at ${temp}.`)
    console.log(`\nPASS canonical local CI for ${sha}. Receipts: ${temp}`)
  } finally {
    process.removeListener('SIGINT', interrupt)
    process.removeListener('SIGTERM', interrupt)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1 })
}
