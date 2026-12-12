import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { release } from 'node:os'
import type { TestGradingProvenance } from '@/lib/grading/contracts'
import { pathToFileURL } from 'node:url'
import { suggestTestOpenResponseGrade, TestAiGradingError } from '@/lib/ai-test-grading'
import { buildAiSanitizationContext } from '@/lib/ai-sanitization'
import { WRITING_CASES, type WritingCase } from './handwriting'
import { assertAIOutboundEnabled } from '@/lib/ai-outbound-gate'

const FIXTURE_HASH = '8270ca5bc7d3f9605472bd64f225a90bb08a911eda89638cac6e8bbb9708953d'
const fixtureUrl = new URL('./fixture/truth.json', import.meta.url)
const booklets = ['7MP4-01', '7MP4-02'] as const
const questions = [46, 47, 48] as const
const rubrics = {
  46: { maxPoints: 5, questionText: 'Write a Python function that doubles an integer.', answerKey: 'Synthetic rubric: up to 5 marks for a function that returns twice the input for all integers; award partial credit for a relevant approach that falls short.' },
  47: { maxPoints: 5, questionText: 'Write a Python function that tests whether a number is odd.', answerKey: 'Synthetic rubric: up to 5 marks for a function correctly determining oddness for integers; award partial credit for a relevant approach that falls short.' },
  48: { maxPoints: 10, questionText: 'Write a program that prints the sum of the odd numbers from 1 to 10.', answerKey: 'Synthetic rubric: up to 10 marks for a program that calculates and prints the sum of the odd integers from 1 through 10, namely 25; award partial credit for a relevant approach that falls short.' },
} as const

type Result = { submission: string; question: number; maxPoints: number } & (
  | { status: 'suggestion'; score: number; comment: string; provider: string; model: string; provenance: TestGradingProvenance; candidate: string; candidateSha256: string; inputFixtureSha256: string }
  | { status: 'error' | 'not_attempted'; reason: string }
)

/** Fixed fixture and fixed rubrics only. This function never accepts a path or text. */
export async function gradeSynthetic(source: 'reference' | 'ocr', style: WritingCase = 'original', processing: 'raw' | 'contrast' = 'raw'): Promise<Result[]> {
  const bytes = readFileSync(fixtureUrl)
  if (createHash('sha256').update(bytes).digest('hex') !== FIXTURE_HASH) throw new Error('Synthetic fixture integrity check failed')
  const fixture = JSON.parse(bytes.toString('utf8')) as {
    booklets: Record<string, { identity: { first: string; last: string }; written: Record<string, { transcription: string }> }>
  }
  const roster = booklets.map(book => ({ firstName: fixture.booklets[book].identity.first, lastName: fixture.booklets[book].identity.last }))
  const sanitizationContext = buildAiSanitizationContext(roster)
  const texts = new Map<string, string>()
  let inputFixtureSha256 = FIXTURE_HASH
  if (source === 'ocr') {
    const { simulate } = await import('./simulate')
    const run = await simulate(true)
    if (run.failures.length) throw new Error('Scan evidence failed validation; no OCR candidates will be graded.')
    inputFixtureSha256 = run.fixtureSha256
    for (const reading of run.writing) {
      if (reading.style === style && reading.processing === processing) texts.set(reading.booklet + '/' + reading.question, reading.candidate)
    }
  } else if (source === 'reference') {
    for (const booklet of booklets) for (const q of questions) {
      texts.set(booklet + '/' + q, fixture.booklets[booklet].written[String(q)].transcription)
    }
  } else {
    throw new Error('Unknown synthetic grading input.')
  }
  const results: Result[] = []
  let stopped = false
  for (const [index, booklet] of booklets.entries()) for (const question of questions) {
    const { questionText, maxPoints, answerKey } = rubrics[question]
    const base = { submission: `synthetic-${index + 1}`, question, maxPoints }
    if (stopped) { results.push({ ...base, status: 'not_attempted', reason: 'Stopped after earlier error' }); continue }
    const responseText = texts.get(booklet + '/' + question)
    if (!responseText?.trim()) {
      results.push({ ...base, status: 'not_attempted', reason: 'No readable response' })
      continue
    }
    try {
      assertAIOutboundEnabled()
      const suggestion = await suggestTestOpenResponseGrade({
        testTitle: 'Synthetic ICS3C paper-scan evaluation', questionText, maxPoints, answerKey,
        responseText,
        responseMonospace: true, promptProfile: 'manual', sanitizationContext,
      })
      results.push({ ...base, status: 'suggestion', score: suggestion.score, comment: suggestion.feedback,
        provider: suggestion.provenance.provider, model: suggestion.model, provenance: suggestion.provenance,
        candidate: responseText, candidateSha256: createHash('sha256').update(responseText).digest('hex'), inputFixtureSha256 })
    } catch (error) {
      // Do not print provider-controlled messages or any response content.
      const reason = error instanceof TestAiGradingError ? error.kind : 'unavailable_or_stopped'
      results.push({ ...base, status: 'error', reason })
      stopped = true
    }
  }
  return results
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [source, flag, style = 'original', processing = 'raw'] = process.argv.slice(2)
  const validStyle = WRITING_CASES.find(s => s === style)
  if ((source !== 'reference' && source !== 'ocr') || flag !== '--run' ||
      process.argv.length > (source === 'reference' ? 4 : 6) || !validStyle ||
      (processing !== 'raw' && processing !== 'contrast')) {
    console.error(`Usage: grade-synthetic.ts reference --run | ocr --run [${WRITING_CASES.join('|')}] [raw|contrast]`)
    process.exitCode = 2
  } else {
    gradeSynthetic(source, validStyle, processing).then(results => {
      console.log(JSON.stringify({ input: source, style, processing, reader: source === 'ocr' ? { engine: 'macOS Vision', darwinRelease: release() } : null,
        referenceSha256: FIXTURE_HASH, rubric: rubrics, results }, null, 2))
      if (results.some(result => result.status === 'error')) process.exitCode = 1
    }).catch(error => {
      console.error('Synthetic evaluation failed:', error instanceof Error ? error.message : 'unknown error')
      process.exitCode = 1
    })
  }
}
