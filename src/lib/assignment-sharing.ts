import {
  normalizeAssignmentSubmissionRequirementDrafts,
  type AssignmentSubmissionRequirementDraft as Requirement,
} from '@/lib/assignment-submission-requirements'
import { proposeLessonEdit } from '@/lib/propose-lesson-edit'

export type ShareContent = {
  title: string
  instructions_markdown: string
  submission_requirements: Requirement[]
}
export type ShareTarget = ShareContent & {
  id: string
  classroom_id: string
  section: string
  due_at: string
  revision: string
  is_draft: boolean
  submitted: number
  total: number
  locked: boolean
  hasDraft: boolean
}
export type SharePreview = { section: string; targets: ShareTarget[] }

function clean(requirements: Requirement[]) {
  return normalizeAssignmentSubmissionRequirementDrafts(requirements)
    .map(({ id, ...row }, position) => ({ ...row, position, ...(id ? { id } : {}) }))
}

function key(requirement: Requirement) {
  const { type, label, instructions, required, validation_policy_json } = requirement
  return JSON.stringify([type, label, instructions, required, validation_policy_json])
}

function same(left: Requirement[], right: Requirement[]) {
  return left.length === right.length && left.every((row, i) => key(row) === key(right[i]))
}

function withoutId(row: Requirement) {
  const copy = { ...row }
  delete copy.id
  return copy
}

// Only transplant existing IDs through an unambiguous correspondence. If the
// lists differ, carry edits through unique matches while preserving local extras.
function proposeRequirements(before: Requirement[], after: Requirement[], current: Requirement[]) {
  if (same(before, after)) return current
  if (same(before, current)) {
    return after.map((row, position) => {
      const index = row.id ? before.findIndex(old => old.id === row.id && old.type === row.type) : -1
      const id = current[index]?.id
      return { ...withoutId(row), position, ...(id ? { id } : {}) }
    })
  }
  const preserved = current.map(local => {
    const matches = (row: Requirement) => key(row) === key(local)
    const old = before.find(matches)
    if (!old?.id || before.filter(matches).length !== 1 || current.filter(matches).length !== 1) return local
    const edited = after.find(row => row.id === old.id && row.type === old.type)
    return edited ? { ...edited, id: local.id } : local
  })
  const additions = after.filter(row => !before.some(old => old.id === row.id && !!row.id)
    && !current.some(local => key(local) === key(row)))
  return [...preserved, ...additions.map(withoutId)].map((row, position) => ({ ...row, position }))
}

// Preserve local notes and context. If a changed line cannot be located
// exactly once, leave the target intact for the teacher to edit in Compare.
function suggestText(before: string, after: string, current: string) {
  if (before === current || after === current) return after
  if (before === after) return current
  const lines = before.split('\n')
  const next = after.split('\n')
  if (next.length !== lines.length || lines.length > 1000) return proposeLessonEdit(before, after, current)
  const edits: { at: number; old: string; replacement: string }[] = []
  for (let i = 0; i < lines.length; i++) {
    const old = lines[i]
    if (old === next[i]) continue
    // A section may prefix a numbered task with its own directions.
    const prefix = old.match(/^\s*(?:\d+\.|[-*])\s+/)?.[0] ?? ''
    const needle = next[i].startsWith(prefix) ? old.slice(prefix.length) : old
    const replacement = needle === old ? next[i] : next[i].slice(prefix.length)
    if (!replacement.trim() || needle.trim().length < 6 || before.indexOf(needle) !== before.lastIndexOf(needle)) return current
    const at = current.indexOf(needle)
    if (at < 0 || current.lastIndexOf(needle) !== at || edits.length >= 50) return current
    edits.push({ at, old: needle, replacement })
  }
  let result = current
  let boundary = current.length
  for (const { at, old, replacement } of edits.sort((a, b) => b.at - a.at)) {
    if (at + old.length > boundary) return current
    result = result.slice(0, at) + replacement + result.slice(at + old.length)
    boundary = at
  }
  return result
}

export function planAssignmentShare(before: ShareContent, after: ShareContent, target: ShareTarget) {
  const old = clean(before.submission_requirements)
  const next = clean(after.submission_requirements)
  const local = clean(target.submission_requirements)
  const titleChanged = before.title !== after.title
  const instructionsChanged = before.instructions_markdown !== after.instructions_markdown
  const requirementsChanged = !same(old, next)
  const proposed: ShareContent = {
    title: titleChanged && target.title === before.title ? after.title : target.title,
    instructions_markdown: suggestText(before.instructions_markdown, after.instructions_markdown, target.instructions_markdown),
    submission_requirements: proposeRequirements(old, next, local),
  }
  const originalLines = new Set(before.instructions_markdown.split('\n').map(line => line.trim()))
  const changedLines = after.instructions_markdown.split('\n').filter(line => line.trim() && !originalLines.has(line.trim()))
  const followUp: ShareContent = {
    title: target.title.slice(0, 480) + ' · Follow-up',
    instructions_markdown: changedLines.join('\n'),
    submission_requirements: next.filter(row => !old.some(previous => key(row) === key(previous))
      && !local.some(previous => key(row) === key(previous))).map((row, position) => ({ ...withoutId(row), position })),
  }
  if (!followUp.instructions_markdown && followUp.submission_requirements.length) {
    followUp.instructions_markdown = followUp.submission_requirements.map(row =>
      [row.label, row.instructions].filter(Boolean).join(' — ')).join('\n')
  }
  const changed = (titleChanged && target.title !== after.title) ||
    (instructionsChanged && target.instructions_markdown !== after.instructions_markdown) ||
    (requirementsChanged && !same(local, next))
  const matches = before.title === target.title && before.instructions_markdown === target.instructions_markdown && same(old, local)
  return { changed, matches, proposed, followUp, requirementsChanged, titleChanged, instructionsChanged }
}
