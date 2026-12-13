import { spawnSync } from 'node:child_process'
import { release } from 'node:os'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { PAPER_SCAN_MAX_BYTES } from '@/lib/paper-scan'
import { measurePilot, type PilotBooklet } from './measure'
import { readPilotScan } from './read'

const fixture = fileURLToPath(new URL('./fixture/', import.meta.url))
const booklet = z.union([z.literal(1), z.literal(2)])
const labelsSchema = z.object({
  writing: z.array(z.object({
    booklet, question: z.union([z.literal(46), z.literal(47), z.literal(48)]),
    language: z.enum(['java', 'python']), text: z.string().max(5000), note: z.string().max(2000),
  }).strict()).max(6),
  bubbles: z.array(z.object({
    booklet, question: z.number().int().min(1).max(45),
    mark: z.enum(['A', 'B', 'C', 'D', 'blank', 'double', 'erasure']),
  }).strict()).max(90),
}).strict()

function readInput(path: string, limit: number) {
  const info = statSync(path)
  if (!info.isFile() || info.size < 1 || info.size > limit) throw new Error(`Invalid file or unsupported size: ${basename(path)}`)
  const bytes = readFileSync(path)
  if (bytes.length > limit) throw new Error('Input exceeded its size limit.')
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
}

const help = `pnpm benchmark:paper-copier [--set development|holdout] [--vision] [--json]
  Defaults to the fixed synthetic scan and development booklet (01).
  --set holdout       Evaluate booklet 02 separately after freezing the reader.
  --scan FILE         Use a local, shuffled pilot PDF; requires --labels FILE.
  --labels FILE       Locally verified labels for the actual marks in the supplied scan.
  --vision            Add on-device macOS Vision handwriting transcription.
  --json              Include per-answer candidates, references, and input digests.
  No provider calls or Pika grade writes.`

export async function runBenchmark(args: string[]) {
  const { values } = parseArgs({ args, options: {
    set: { type: 'string', default: 'development' },
    scan: { type: 'string' }, labels: { type: 'string' },
    vision: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean' },
  } })
  if (values.help) { console.log(help); return }
  if (values.set !== 'development' && values.set !== 'holdout') throw new Error('Choose development or holdout.')
  if (Boolean(values.scan) !== Boolean(values.labels)) throw new Error('Supply --scan and --labels together. Check the labels against the handwriting first.')
  const selected: PilotBooklet[] = [values.set === 'development' ? 1 : 2]
  const input = readInput(values.scan ?? resolve(fixture, 'simulated.pdf'), PAPER_SCAN_MAX_BYTES)
  if (!values.scan && input.sha256 !== '408fcbfcab70fc3161f0d96d5693e3d12c90b08916b42b8ee817948113c910a7') {
    throw new Error('The frozen copier replay has changed.')
  }
  const observations = await readPilotScan(new File([Uint8Array.from(input.bytes)], 'pilot.pdf', { type: 'application/pdf' }), {
    vision: Boolean(values.vision), booklets: selected,
  })
  // The reader has finished producing its candidates before the answer labels are opened.
  const truth = readInput(values.labels ?? resolve(fixture, 'labels.json'), 256 * 1024)
  if (!values.labels && truth.sha256 !== '9f33ffe0af2cde72bab8f7a95dbc49ee89419f1999ede742f73eed9221ff60fa') {
    throw new Error('The frozen copier labels have changed.')
  }
  const labels = labelsSchema.parse(JSON.parse(truth.bytes.toString('utf8')))
  const result = measurePilot(labels, observations, selected, Boolean(values.vision))
  const source = values.scan ? 'supplied' : 'synthetic'
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: fixture, encoding: 'utf8' })
  const changes = spawnSync('git', ['status', '--porcelain'], { cwd: fixture, encoding: 'utf8' })
  const environment = {
    revision: revision.status === 0 ? revision.stdout.trim() : null,
    worktreeModified: changes.status === 0 ? changes.stdout.length !== 0 : null,
    platform: process.platform, osRelease: release(), nodeVersion: process.version,
  }
  if (values.json) {
    console.log(JSON.stringify({
      source, partition: values.set, scanSha256: input.sha256, labelsSha256: truth.sha256,
      environment, diagnostics: observations.diagnostics, ...result,
    }, null, 2))
  } else {
    console.log(`${source} scan · ${values.set} · ${observations.pages.length} pages`)
    const { missingPages, duplicatePages, unknownPages, rosterReviewBooklets } = result.intake
    console.log(`Intake: ${missingPages} missing, ${duplicatePages} extra copies, ${unknownPages} unidentified pages; ${rosterReviewBooklets} roster decisions.`)
    for (const { booklet, workload } of result.booklets) {
      console.log(`Booklet ${booklet} MC: ${workload.mcShadowSingles} apparent singles, ${workload.wrongShadowSingles} unsafe or wrong; ${workload.mcReview} rows for review (${workload.mcUnavailable} unavailable).`)
      if (values.vision) {
        console.log(`Handwriting: ${workload.rawExactWriting}/${workload.rawObservedWriting} exact on raw crops; ${workload.contrastExactWriting}/${workload.contrastObservedWriting} exact after contrast processing.`)
      }
      console.log(`Written answers requiring confirmation: ${workload.writingReview}. Grades saved: 0.`)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runBenchmark(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : 'Paper copier benchmark failed.')
    process.exitCode = 1
  })
}
