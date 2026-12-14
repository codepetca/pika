import { measure } from './measure'
import { pathToFileURL } from 'node:url'
import { suggestTestOpenResponseGradesBatch } from '@/lib/ai-test-grading'
import { buildAiSanitizationContext } from '@/lib/ai-sanitization'
import { assertAIOutboundEnabled } from '@/lib/ai-outbound-gate'
import { practiceQuestions } from './questions'
import { practiceCases, readSyntheticInk, verifiedInk, type PracticeCase, type Reading } from './read'
import { agreeOnWriting, decideMark } from './review'

type Grade = { responseId: string; score: number; feedback: string }
type Outcome = { id: string; transcript?: string } & (
  | { status: 'review'; reason: string }
  | { status: 'suggestion' | 'blank'; score: number; feedback: string }
)

export function triage(item: PracticeCase, reads: Reading[], grades: Grade[]): Outcome {
  const { id, language, question, minGray } = item
  const writing = agreeOnWriting(language, reads[0], reads[1], minGray)
  if ('reason' in writing) return { id, status: 'review', reason: writing.reason }
  if ('blank' in writing) return { id, status: 'blank', score: 0, feedback: 'No answer written.' }
  const base = { id, transcript: writing.text }
  const matching = grades.filter(grade => grade.responseId === id)
  if (matching.length !== 2) return { ...base, status: 'review', reason: 'Check incomplete grade' }
  const grade = decideMark(practiceQuestions[language][question].maxPoints, matching[0], matching[1])
  if ('reason' in grade) return { ...base, status: 'review', ...grade }
  return { ...base, status: 'suggestion', ...grade }
}

async function gradeGroup(items: PracticeCase[], reads: Map<string, Reading[]>) {
  const { language, question } = items[0]
  const spec = practiceQuestions[language][question]
  const responses = items.flatMap(({ id, minGray }) => {
    const pair = reads.get(id) ?? []
    const writing = agreeOnWriting(language, pair[0], pair[1], minGray)
    return 'text' in writing ? [{ responseId: id, responseText: writing.text }] : []
  })
  if (!responses.length) return []
  const grades: Grade[] = []
  for (const order of [responses, [...responses].reverse()]) {
    assertAIOutboundEnabled()
    const results = await suggestTestOpenResponseGradesBatch({
      ...spec,
      testTitle: language === 'java' ? 'Unit 5 Practice Test: Arrays' : 'Python Proficiency Practice Test (Units 9-11)',
      answerKey: spec.answerKey + ' Give partial credit for correct logic. Ignore minor syntax slips when the intent is clear and avoid penalizing a single mistake twice.',
      promptProfile: 'manual', responseMonospace: true,
      scoreBuckets: Array.from({ length: spec.maxPoints + 1 }, (_, i) => i),
      sanitizationContext: buildAiSanitizationContext([]), // Fixed synthetic corpus has no roster.
      responses: order, requestTimeoutMs: 90000,
    })
    if (results.length !== responses.length || responses.some(row =>
      results.filter(result => result.responseId === row.responseId).length !== 1)) {
      throw new Error('Unmatched response')
    }
    grades.push(...results)
  }
  return grades
}

/** Offline fixtures only. Stop spending on the first failure, preserve previous groups. */
export async function pilot(split: PracticeCase['split']) {
  const items = practiceCases().filter(item => item.split === split)
  for (const item of items) verifiedInk(item.id)
  const reads = new Map<string, Reading[]>()
  const grades: Grade[] = []
  let failed = false
  try {
    for (const language of ['java', 'python'] as const) {
      for (const question of [6, 7] as const) {
        const group = items.filter(item => item.language === language && item.question === question)
        for (const { id } of group) {
          reads.set(id, [await readSyntheticInk(id, 0), await readSyntheticInk(id, 1)])
        }
        grades.push(...await gradeGroup(group, reads))
      }
    }
  } catch {
    failed = true
  }
  const results = items.map(item => triage(item, reads.get(item.id) ?? [], grades))
  return { split, failed, results }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [split, flag] = process.argv.slice(2)
  if (process.argv.length !== 4 || flag !== '--run' ||
      (split !== 'development' && split !== 'holdout' && split !== 'challenge')) {
    console.error('Choose development, holdout or challenge followed by --run (paid synthetic evaluation).')
    process.exitCode = 2
  } else {
    pilot(split).then(report => {
      console.log(JSON.stringify({ ...report, metrics: measure(report) }, null, 2))
      if (report.failed) process.exitCode = 1
    }).catch(() => {
      console.error('Synthetic handwriting evaluation stopped.')
      process.exitCode = 1
    })
  }
}
