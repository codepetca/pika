#!/usr/bin/env node

import { execFileSync, spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { classifyChangedPaths } from './classify-ci-changes.mjs'
import { printIntentContext } from './intent-context.mjs'

// Optional --max-workers <positive integer> limits Vitest only; omission keeps its default.
function parseArguments(argv) {
  const args = { base: 'origin/main', targetBranch: 'main', dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--') continue
    else if (value === '--base') args.base = argv[++index]
    else if (value === '--target') args.targetBranch = argv[++index]
    else if (value === '--dry-run') args.dryRun = true
    else if (value === '--max-workers') {
      const workers = argv[++index]
      if (args.maxWorkers !== undefined || !/^[1-9]\d*$/.test(workers ?? '') || !Number.isSafeInteger(Number(workers))) {
        throw new Error('--max-workers requires one positive integer value')
      }
      args.maxWorkers = workers
    }
    else throw new Error(`Unknown argument: ${value}`)
  }
  return args
}

let logDirectory
let checkNumber = 0

function run(command, args, dryRun, label) {
  if (dryRun) {
    console.log(`\n$ ${[command, ...args].map((value) => JSON.stringify(value)).join(' ')}`)
    return
  }
  if (!logDirectory) {
    logDirectory = mkdtempSync(join(tmpdir(), 'pika-focused-'))
    console.log(`Full check logs: ${logDirectory}`)
  }
  const logPath = join(logDirectory, `${++checkNumber}.log`)
  const fd = openSync(logPath, 'w', 0o600)
  const started = performance.now()
  console.log(`Checking ${label}…`)
  try {
    execFileSync(command, args, { stdio: ['ignore', fd, fd] })
  } catch (error) {
    console.error(readFileSync(logPath, 'utf8'))
    throw error
  } finally {
    closeSync(fd)
  }
  const output = readFileSync(logPath, 'utf8').replace(/\x1b\[[0-9;]*m/g, '')
  const summary = output.split('\n').filter((line) => /^\s*(Test Files|Tests)\s/.test(line))
  console.log(`PASS ${label} (${((performance.now() - started) / 1000).toFixed(1)}s)`)
  if (summary.length) console.log(summary.map((line) => line.trim()).join('\n'))
}

// Catch known conflicts during the cheap preview, then recheck when a queued
// job starts. Never stage working files or merge into the developer's checkout.
function checkIntegration(base) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  const unresolved = git('diff', '--name-only', '--diff-filter=U')
  if (unresolved) throw new Error('Resolve merge conflicts before focused checks:\n' + unresolved)
  const target = git('rev-parse', '--verify', '--end-of-options', `${base}^{commit}`)
  const fork = git('merge-base', 'HEAD', target)
  if (target === fork) return
  // Allow verification of an already resolved, staged merge before commit.
  const pending = spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { encoding: 'utf8' })
  if (pending.status === 0 && pending.stdout.trim() === target) return
  const merge = spawnSync('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', target, 'HEAD'], { encoding: 'utf8' })
  if (merge.status === 1) {
    throw new Error('Resolve merge conflicts before focused checks:\n' + merge.stdout.trim().split('\n').slice(1).join('\n'))
  }
  if (merge.status !== 0) throw new Error('Cannot preview the Git merge: ' + (merge.error?.message ?? merge.stderr))
  const upstream = new Set(git('diff', '--name-only', fork, target).split('\n'))
  const overlap = git('diff', '--name-only', 'HEAD').split('\n').filter(path => path && upstream.has(path))
  if (overlap.length) console.warn('Check uncommitted edits also changed upstream before queueing:\n' + overlap.join('\n'))
}

function readChangedPaths(base) {
  const committed = execFileSync(
    'git',
    ['diff', '--no-renames', '--name-only', '--diff-filter=ACMRD', `${base}...HEAD`],
    { encoding: 'utf8' },
  )
  const workingTree = execFileSync(
    'git',
    ['diff', '--no-renames', '--name-only', '--diff-filter=ACMRD', 'HEAD'],
    { encoding: 'utf8' },
  )
  const untracked = execFileSync(
    'git',
    ['ls-files', '--others', '--exclude-standard'],
    { encoding: 'utf8' },
  )
  return [...new Set(
    `${committed}\n${workingTree}\n${untracked}`
      .split('\n')
      .map((path) => path.trim())
      .filter(Boolean),
  )].sort()
}

function isTestFile(path) {
  return /^tests\/.+\.(?:test|spec)\.[jt]sx?$/.test(path)
}

// Script launchers are not related inputs unless a test imports them as modules.
// Vitest still owns the final dependency graph and test selection.
function directlyImportedScriptSources() {
  const sources = new Set()
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) visit(path)
      else if (isTestFile(path)) {
        const content = readFileSync(path, 'utf8')
        const imports = content.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)
        for (const [, specifier] of imports) {
          if (!specifier.startsWith('.')) continue
          sources.add(resolve(dirname(path), specifier).replace(/\.(?:[cm]?[jt]sx?)$/, ''))
        }
      }
    }
  }
  try { visit('tests') } catch (error) { if (error.code !== 'ENOENT') throw error }
  return sources
}

function relatedSourcesFor(paths) {
  const scripts = paths.filter((path) => /^scripts\/.+\.(?:[cm]?[jt]sx?)$/.test(path))
  const importedScripts = scripts.length ? directlyImportedScriptSources() : new Set()
  return paths.filter((path) => /^src\/.+\.[jt]sx?$/.test(path) ||
    (scripts.includes(path) && importedScripts.has(resolve(path).replace(/\.(?:[cm]?[jt]sx?)$/, ''))))
}

// Keep package.json as the single workflow-test inventory. Reject commands we
// cannot faithfully combine instead of silently dropping flags or shell steps.
function workflowTestFiles() {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const [command, mode, ...files] = (pkg.scripts?.['check:workflow'] ?? '').trim().split(/\s+/)
  if (command !== 'vitest' || mode !== 'run' || files.length === 0 || !files.every(isTestFile)) {
    throw new Error('check:workflow must be "vitest run" followed by explicit test paths; update the focused runner if its command changes.')
  }
  return files
}

try {
  const args = parseArguments(process.argv.slice(2))
  checkIntegration(args.base)
  const paths = readChangedPaths(args.base)
  const classification = classifyChangedPaths(paths, { targetBranch: args.targetBranch })
  // The worker reads the title and JSON first in previews. During execution
  // it captures results from the title, excluding advisory paths like error.tsx.
  if (!args.dryRun) printIntentContext(paths)
  console.log(`Focused checks: ${classification.mode} (${paths.length} changed paths)`)
  if (args.dryRun) {
    console.log(JSON.stringify(classification, null, 2))
    printIntentContext(paths)
  }

  const changedTests = classification.runTestBuild ? paths.filter(isTestFile) : []
  const relatedSources = classification.runTestBuild ? relatedSourcesFor(paths) : []
  // Migration-profile consumers load SQL from disk, outside Vitest's static
  // import graph. Include their existing closed-profile suite on SQL changes,
  // including removals, rather than waiting for native CI to reject the chain.
  const migrationTests = classification.runTestBuild && paths.some(path => /^supabase\/migrations\/[^/]+\.sql$/.test(path))
    ? ['tests/unit/contextual-test-reviewed-gradebook-profile.test.ts'] : []
  const testInputs = [...new Set([...workflowTestFiles(), ...changedTests, ...migrationTests, ...relatedSources])]
  // Vitest related includes a test when the input is either that test itself
  // or one of its imports. Each project/specification is therefore run once.
  const testMode = relatedSources.length ? ['related', '--run'] : ['run']
  const workerArgs = args.maxWorkers === undefined ? [] : ['--maxWorkers', args.maxWorkers]
  run('pnpm', ['exec', 'vitest', ...testMode, ...testInputs, '--reporter=dot', ...workerArgs], args.dryRun, 'workflow and affected tests')

  if (classification.runTestBuild) {
    run('pnpm', ['run', 'check:architecture'], args.dryRun, 'architecture')
    if (classification.runBrowser) {
      run('pnpm', ['run', 'check:ui-policy'], args.dryRun, 'UI policy')
      run('pnpm', ['run', 'check:design-policy'], args.dryRun, 'design policy')
    }
    run('pnpm', ['exec', 'tsc', '--noEmit'], args.dryRun, 'TypeScript')
    run('pnpm', ['run', 'lint'], args.dryRun, 'lint')
  }

  if (classification.runDatabase) {
    console.log('\nDatabase contracts are selected for final CI. Run the exact focused database harness locally when the changed migration or server contract names one.')
  }
  if (classification.runBrowser) {
    console.log('\nBrowser contracts are selected for final CI. UI changes still require the repository visual-verification workflow before review.')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
