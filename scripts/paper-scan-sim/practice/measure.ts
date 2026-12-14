import { readFileSync } from 'node:fs'
import { z } from 'zod'
import type { pilot } from './run'

// Evaluation only. The reader and grading paths have no dependency on these labels.
export function measure(report: Awaited<ReturnType<typeof pilot>>) {
  const labels = z.array(z.object({
    id: z.string(), score: z.number().int().nullable(), text: z.string().nullable(), reason: z.string(),
  })).parse(JSON.parse(readFileSync(new URL('reference.json', import.meta.url), 'utf8')))
  const held = report.results.filter(row => row.status === 'review')
  const accepted = report.results.filter(row => row.status !== 'review')
  const reference = (id: string) => {
    const label = labels.find(row => row.id === id)
    if (!label) throw new Error('Missing reference')
    return label
  }
  return {
    total: report.results.length,
    review: held.length,
    suggestions: accepted.filter(row => row.status === 'suggestion').length,
    blanks: accepted.filter(row => row.status === 'blank').length,
    missedAmbiguities: accepted.filter(row => reference(row.id).score === null).map(row => row.id),
    markDisagreements: accepted.filter(row => row.score !== reference(row.id).score).map(row => row.id),
    literalDifferences: accepted.filter(row =>
      row.status === 'suggestion' && row.transcript !== reference(row.id).text).map(row => row.id),
  }
}
