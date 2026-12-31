#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Keep each top-level describe together, including any serial or beforeAll hooks.
// Each Playwright invocation owns a fresh server and repeats project setup.
const projects = ['chromium-desktop', 'chromium-mobile-light', 'pattern-lab-desktop-light', 'pattern-lab-mobile-light']
const shardPartitionIds = [[1, 3, 5], [2, 4, 6, 7]]
let verifyOnly = false, shard = null
for (const arg of process.argv.slice(2)) {
  if (arg === '--verify-only' && !verifyOnly) verifyOnly = true
  else if (/^--shard=[12]$/.test(arg) && shard === null) shard = Number(arg.at(-1))
  else throw new Error('Unexpected arguments: use --verify-only and/or one --shard=1 or --shard=2')
}
const flags = projects.map(project => `--project=${project}`)
const script = JSON.parse(readFileSync('package.json', 'utf8')).scripts['e2e:ci'].split(/\s+/)
const temp = mkdtempSync(join(tmpdir(), 'pika-browser-light-'))

function list(extra = [], selectedFlags = flags) {
  const result = spawnSync('pnpm', ['exec', ...script, ...selectedFlags, '--list', '--reporter=json', ...extra],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: { ...process.env, CI: 'true' } })
  if (result.status !== 0) throw new Error(`Playwright inventory failed: ${result.stderr}`)
  return JSON.parse(result.stdout)
}
function rows(inventory) {
  const result = []
  function visit(suite, titles = [], group = null) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const path = [...titles, spec.title]
        const identity = JSON.stringify([test.projectName, spec.file, spec.line, spec.column, ...path])
        result.push({ project: test.projectName, file: spec.file, line: spec.line, path, identity,
          group: JSON.stringify([spec.file, group ?? spec.title]) })
      }
    }
    for (const child of suite.suites ?? []) visit(child, [...titles, child.title], group ?? child.title)
  }
  for (const file of inventory.suites ?? []) visit(file)
  if (!result.length || new Set(result.map(row => row.identity)).size !== result.length) throw new Error('Empty or duplicate inventory')
  return result
}
function same(actual, expected) {
  return actual.length === expected.length && [...actual].sort().every((value, i) => value === [...expected].sort()[i])
}
try {
  const full = rows(list())
  const setup = full.filter(row => row.project === 'setup').map(row => row.identity)
  const tests = full.filter(row => row.project !== 'setup')
  if (!setup.length || !projects.every(project => tests.some(row => row.project === project)) || tests.some(row => !projects.includes(row.project))) throw new Error('Unexpected light project inventory')
  // Playwright only adds setup dependencies for projects that declare them.
  const setupByProject = new Map(projects.map(project => {
    const selected = rows(list([], [`--project=${project}`]))
    const selectedTests = selected.filter(row => row.project !== 'setup')
    if (!same(selectedTests.map(row => row.identity), tests.filter(row => row.project === project).map(row => row.identity))) throw new Error(`Unexpected ${project} inventory`)
    const projectSetup = selected.filter(row => row.project === 'setup').map(row => row.identity)
    if (projectSetup.some(identity => !setup.includes(identity))) throw new Error(`Unexpected ${project} setup`)
    return [project, projectSetup]
  }))
  const groups = new Map()
  for (const row of tests) {
    if ([row.file, ...row.path].some(part => /[>›\r\n]/.test(part))) throw new Error('Ambiguous Playwright test-list title')
    if (!groups.has(row.group)) groups.set(row.group, [])
    groups.get(row.group).push(row)
  }
  // The lifecycle suite compiles many distinct routes. Keep it on a fresh
  // server, away from the experience matrix and the Pattern Lab suites.
  const grouped = [...groups.values()].sort((a, b) => a[0].file.localeCompare(b[0].file) || Math.min(...a.map(row => row.line)) - Math.min(...b.map(row => row.line)))
  const lifecycleFile = 'test-lifecycle-ci.spec.ts'
  const lifecycleStart = grouped.findIndex(group => group[0].file === lifecycleFile)
  const lifecycleEnd = grouped.findLastIndex(group => group[0].file === lifecycleFile) + 1
  if (lifecycleStart < 1 || lifecycleEnd >= grouped.length || grouped.slice(lifecycleStart, lifecycleEnd).some(group => group[0].file !== lifecycleFile)) throw new Error('Missing or fragmented lifecycle inventory')
  function balance(segment, count) {
    const partitions = Array.from({ length: count }, () => [])
    let remaining = segment.reduce((sum, group) => sum + group.length, 0), index = 0
    for (const group of segment) {
      if (index < count - 1 && partitions[index].length && partitions[index].length >= remaining / (count - index)) {
        remaining -= partitions[index].length
        index++
      }
      partitions[index].push(...group)
    }
    return partitions
  }
  const partitions = [
    ...balance(grouped.slice(0, lifecycleStart), 4),
    grouped.slice(lifecycleStart, lifecycleEnd).flat(),
    ...balance(grouped.slice(lifecycleEnd), 2),
  ]
  if (partitions.some(part => !part.length)) throw new Error('Empty light partition')
  const allPartitionIds = partitions.map((_, i) => i + 1)
  if (partitions.length !== 7 || !same(shardPartitionIds.flat(), allPartitionIds)) throw new Error('Light shard partition union mismatch')
  const selectedPartitionIds = shard === null ? allPartitionIds : shardPartitionIds[shard - 1]
  const seen = []
  const paths = partitions.map((partition, i) => {
    const path = join(temp, `part-${i + 1}.txt`)
    writeFileSync(path, partition.map(row => `[${row.project}] > ${row.file} > ${row.path.join(' > ')}`).join('\n') + '\n')
    const selected = rows(list([`--test-list=${path}`]))
    const expectedSetup = [...new Set(partition.flatMap(row => setupByProject.get(row.project)))]
    if (!same(selected.map(row => row.identity), [...expectedSetup, ...partition.map(row => row.identity)])) throw new Error(`Partition ${i + 1} inventory mismatch`)
    seen.push(...selected.filter(row => row.project !== 'setup').map(row => row.identity))
    return path
  })
  if (!same(seen, tests.map(row => row.identity))) throw new Error('Light partition union mismatch')
  console.log(`Verified ${tests.length} light project tests in partitions of ${partitions.map(part => part.length).join(', ')}; required setup repeats for each partition; lifecycle runs alone.`)
  // Sorted canonical identities include setup; selected test counts exclude its repetitions.
  console.log(`BROWSER_LIGHT_INVENTORY ${JSON.stringify({
    version: 1,
    inventorySha256: createHash('sha256').update(JSON.stringify(full.map(row => row.identity).sort())).digest('hex'),
    totalTestCount: tests.length,
    selectedTestCount: selectedPartitionIds.reduce((sum, id) => sum + partitions[id - 1].length, 0),
    partitionIds: selectedPartitionIds,
    partitionTestCounts: selectedPartitionIds.map(id => partitions[id - 1].length),
  })}`)
  if (!verifyOnly) for (const [index, path] of paths.entries()) {
    if (!selectedPartitionIds.includes(index + 1)) continue
    console.log(`Running light partition ${index + 1}/${paths.length}`)
    const partition = partitions[index]
    const includesGroup = title => partition.some(row => row.file === 'experience-matrix.spec.ts' && row.path[0] === title)
    const fixtures = []
    if (partition.some(row => row.file === 'account-menu-hydration.ui-pattern-lab.spec.ts')) fixtures.push('menu')
    if (includesGroup('student Grades continuity')) fixtures.push('grades')
    if (includesGroup('Teacher settings clipboard feedback')) fixtures.push('settings')
    const result = spawnSync('pnpm', ['exec', ...script, ...flags, `--test-list=${path}`], {
      stdio: 'inherit', env: { ...process.env, PIKA_WARM_BROWSER_FIXTURES: fixtures.join(',') },
    })
    if (result.status !== 0) throw new Error(`Light partition ${index + 1} failed${result.signal ? ` (${result.signal})` : ''}`)
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
