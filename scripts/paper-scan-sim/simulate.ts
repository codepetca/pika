import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readPaperScan } from '@/lib/paper-scan-read'
import { buildPaperScanReview } from '@/lib/paper-scan'
import { readIcs3cMultipleChoice, registerIcs3cFromQr, type MultipleChoiceRead } from './multiple-choice'
import { writingCrop, WRITING_CASES, preparePencilCrop, runLocalVision, transcribeLines, type HandwritingCrop } from './handwriting'

const directory = dirname(fileURLToPath(import.meta.url))
const checksum = '33c05a8628959be70401fb97b2214b19f6ed6268927bca2a5a6888ff6a3cde26'
const form = 'xz7FOxz6SjzU'
const context = {
  forms: [{ code: form, copies: 2, pageCount: 3 }],
  roster: [{ id: 'fixture-mara', name: 'Mara Bellamy' }, { id: 'fixture-elliot', name: 'Elliot Navarro' }],
}
interface Answer {
  question: number
  observable: 'filled' | 'blank' | 'double' | 'light' | 'erased'
  intended: string | null
  additional_mark: string | null
}
interface Truth {
  shuffle_order: { booklet: string; page: number }[]
  booklets: Record<string, { multiple_choice: Answer[]; written: Record<string, { transcription: string }> }>
}
function displayCode(booklet: number) { return '7MP4-' + String(booklet).padStart(2, '0') }

export async function simulate(vision: boolean) {
  const bytes = readFileSync(resolve(directory, 'fixture/scan.pdf'))
  if (createHash('sha256').update(bytes).digest('hex') !== checksum) throw new Error('Scan differs from the frozen simulation fixture.')
  const optical = new Map<number, MultipleChoiceRead>()
  const crops: HandwritingCrop[] = []
  const evidence = await readPaperScan(new File([Uint8Array.from(bytes)], 'scan.pdf', { type: 'application/pdf' }), undefined, observation => {
    const [, code, copy, page, count] = observation.barcode.split('|')
    const book = Number(copy)
    if (code !== form || ![1, 2].includes(book) || count !== '3' || !observation.qrCorners) return
    if (page === '1') {
      const registration = registerIcs3cFromQr(observation.pixels, observation.qrCorners)
      optical.set(book, registration ? readIcs3cMultipleChoice(observation.pixels, registration) : { alignment: 'unsupported', readings: [] })
    } else if (vision) {
      const questions = page === '2' ? [46, 47] : page === '3' ? [48] : []
      for (const q of questions) for (const style of WRITING_CASES) crops.push(writingCrop(observation.pixels, book, q, style))
    }
  })
  const intake = buildPaperScanReview({ id: 'simulation', version: 1, pages: evidence, resolutions: [] }, context)
  const variants = crops.flatMap(crop => [crop, preparePencilCrop(crop)])
  const candidates = vision ? runLocalVision(variants, directory) : null

  // Ground truth enters only after both readers have produced their independent evidence.
  const truth: Truth = JSON.parse(readFileSync(resolve(directory, 'fixture/truth.json'), 'utf8'))
  const failures: string[] = []
  for (const [i, expected] of truth.shuffle_order.entries()) {
    const [, copy] = expected.booklet.split('-')
    if (evidence[i]?.barcode !== ['P1', form, copy.padStart(3, '0'), expected.page, 3].join('|')) failures.push(`Unrecovered or incorrect page at ordinal ${i + 1}`)
  }
  if (intake.pageCount !== truth.shuffle_order.length || intake.booklets.length !== 2 || intake.unassigned.length) failures.push('Incomplete booklet grouping')
  const multipleChoice = Object.entries(truth.booklets).map(([booklet, key]) => {
    const observation = optical.get(Number(booklet.split('-')[1]))
    const readings = observation?.readings ?? []
    if (observation?.alignment !== 'verified' || readings.length !== key.multiple_choice.length) failures.push(`${booklet}: incomplete MC registration`)
    let correctAgainstTestKey = 0, safeSinglesCorrectAgainstTestKey = 0
    const rows = readings.map((r, i) => {
      const expected = key.multiple_choice[i]
      const letter = r.selectedOption === null ? null : 'ABCD'[r.selectedOption]
      if (r.question !== expected.question) failures.push(`${booklet}/${i+1}: wrong row`)
      if (letter !== null && letter === 'ABCD'[r.question % 4]) {
        correctAgainstTestKey++
        if (expected.observable !== 'erased' && expected.observable !== 'double') safeSinglesCorrectAgainstTestKey++
      }
      const shouldReview = expected.observable === 'erased' || expected.observable === 'double'
      const expectedDouble = [expected.intended, expected.additional_mark].sort().join(',')
      const detectedDouble = r.markedOptions.map(option => 'ABCD'[option]).sort().join(',')
      const correct = expected.observable === 'double' ? r.state === 'multiple' && detectedDouble === expectedDouble
        : expected.observable === 'erased' ? r.selectedOption === null && r.state !== 'blank'
        : expected.observable === 'blank' ? r.state === 'blank' : r.state === 'single' && letter === expected.intended
      // Track known erasures separately. A missing, ambiguous or new confidently-wrong single still fails.
      if (!correct && !(expected.observable === 'erased' && r.state === 'single' && letter === expected.intended)) {
        failures.push(`${booklet}/${r.question}: ${r.state} ${letter ?? ''}; expected ${expected.observable}`)
      }
      return { question: r.question, state: r.state, selection: letter, markedOptions: r.markedOptions.map(option => 'ABCD'[option]), darkness: r.darkness, expectedState: expected.observable, unsafeSingle: shouldReview && r.selectedOption !== null }
    })
    return { booklet, alignment: observation?.alignment ?? 'unsupported', correctAgainstTestKey, safeSinglesCorrectAgainstTestKey, rows }
  })
  const writing = variants.map(crop => {
    const [book, q, style, processing = 'raw'] = crop.id.split('/')
    const lines = candidates!.get(crop.id)!
    const candidate = transcribeLines(lines, crop.widthInPoints)
    const expected = truth.booklets[displayCode(Number(book))].written[q].transcription
    return { booklet: displayCode(Number(book)), question: Number(q), style, processing, candidate, expected,
      exact: style === 'blank' || style === 'ruled-blank' ? candidate === '' : candidate === expected,
      disposition: candidate ? 'confirm-transcription' : 'inspect-unreadable-or-blank' }
  })
  if (vision && writing.length !== 12 * WRITING_CASES.length) failures.push('Missing handwriting observations')
  if (writing.some(w => (w.style === 'blank' || w.style === 'ruled-blank') && w.candidate)) failures.push('OCR hallucinated an answer on a blank crop')
  let syntaxMatch: boolean[] = []
  if (vision) {
    const proc = spawnSync('python3', [resolve(directory, 'python-equivalence.py')], {
      input: JSON.stringify(writing.map(w => [w.candidate, w.style === 'blank' || w.style === 'ruled-blank' ? '' : w.expected])),
      encoding: 'utf8', timeout: 10_000,
    })
    if (proc.error || proc.status !== 0) throw new Error('Python 3 syntax comparison failed.')
    syntaxMatch = JSON.parse(proc.stdout)
    if (syntaxMatch.length !== writing.length) throw new Error('Incomplete syntax comparison.')
  }
  return { fixtureSha256: checksum, intake, multipleChoice, handwritingEngine: vision ? 'macOS Vision' : 'not run',
    writing: writing.map((w, i) => ({ ...w, syntaxMatch: syntaxMatch[i] })), failures }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.some(arg => !['--vision', '--json'].includes(arg))) throw new Error('Usage: pnpm simulate:paper-scan [--vision] [--json]')
  const run = await simulate(args.includes('--vision'))
  if (args.includes('--json')) console.log(JSON.stringify(run, null, 2))
  else {
    console.log(`Intake: ${run.intake.pageCount} pages, ${run.intake.booklets.length} booklets, ${run.intake.unassigned.length} unidentified pages, ${run.intake.booklets.filter(b => b.needsStudent).length} student matches to review.`)
    for (const book of run.multipleChoice) {
      const count = (state: string) => book.rows.filter(r => r.state === state).length
      console.log(`${book.booklet} simulated MC: ${book.correctAgainstTestKey} apparent keyed choices (${book.safeSinglesCorrectAgainstTestKey} excluding known unsafe erasures), ${count('single')} apparent single, ${count('blank')} blank, ${count('multiple')} multiple, ${count('uncertain')} uncertain, ${book.rows.filter(r => r.unsafeSingle).length} unsafe single.`)
    }
    if (run.writing.length) for (const style of WRITING_CASES) {
      for (const processing of ['raw', 'contrast']) {
        const cases = run.writing.filter(w => w.style === style && w.processing === processing)
        console.log(`Vision ${style} (${processing}): ${cases.filter(w => w.exact).length}/${cases.length} exact, ${cases.filter(w => w.syntaxMatch).length}/${cases.length} equivalent syntax. All candidates require review.`)
      }
    }
    console.log('Paper intake stages review. Simulation measurements do not create attempts, marks or returned results.')
    for (const failure of run.failures) console.error(failure)
  }
  if (run.failures.length) process.exitCode = 1
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
