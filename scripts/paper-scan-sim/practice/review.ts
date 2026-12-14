import { sanitizeAiText } from '@/lib/ai-sanitization'
import type { Language, Reading } from './read'

type Mark = { score: number; feedback: string }
type Hold = { reason: string }

// Never "fix" submitted code. Compare two independent observations, preserving
// quoted strings, token boundaries, operators, line breaks and Python blocks.
function signature(language: Language, text: string): string {
  const levels = [0]
  const lines = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const indent = line.length - line.trimStart().length
    if (language === 'python') {
      if (indent > levels[levels.length - 1]) levels.push(indent)
      else while (indent < levels[levels.length - 1]) levels.pop()
      if (levels[levels.length - 1] !== indent || lines.length === 0 && indent !== 0) return ''
    }
    // An empty loop or if body is meaningful. Only forgive the terminal
    // punctuation of a standalone return expression.
    const trimmed = line.trim()
    const code = language === 'java' && /^return\s+[^;]+;$/.test(trimmed)
      ? trimmed.slice(0, -1) : trimmed
    const tokens = code.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\d+\.\d+|\w+|[+*/%<>!=&|^:~-]+|\S/g)
    if (!tokens || tokens.includes('"') || tokens.includes("'")) return ''
    lines.push([levels.length, tokens])
  }
  return JSON.stringify(lines)
}

export function agreeOnWriting(language: Language, a?: Reading, b?: Reading, minGray?: number): { text: string } | { blank: true } | Hold {
  if (!a || !b) return { reason: 'Missing reading' }
  if (a.status === 'blank' && b.status === 'blank') {
    // Only calibrated for these pinned black-on-white synthetic sheets.
    if (!a.text && !b.text && minGray !== undefined && minGray >= 150 && minGray <= 255) return { blank: true }
    return { reason: 'Confirm blank' }
  }
  if (minGray !== undefined && minGray >= 150) return { reason: 'Check faint writing' }
  if ([a, b].some(r => r.status !== 'clear' || !r.text.trim() || r.text.includes('\t'))) {
    return { reason: 'Unclear writing' }
  }
  const first = signature(language, a.text)
  if (!first || first !== signature(language, b.text)) return { reason: 'Readings differ' }
  if (sanitizeAiText(a.text) !== a.text) return { reason: 'Privacy filter changes code' }
  return { text: a.text }
}

export function decideMark(max: number, a?: Mark, b?: Mark): Mark | Hold {
  if (!a || !b || [a, b].some(m => !Number.isInteger(m.score) || m.score < 0 ||
    m.score > max || !m.feedback.trim())) return { reason: 'Check incomplete grade' }
  if (a.score !== b.score) return { reason: 'Scores differ' }
  if (a.score === 0) return { reason: 'Check partial credit' }
  return { score: a.score, feedback: a.feedback }
}
