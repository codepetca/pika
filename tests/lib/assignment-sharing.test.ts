import { describe, expect, it } from 'vitest'
import { planAssignmentShare, type ShareContent, type ShareTarget } from '@/lib/assignment-sharing'

const instructions = 'Trace table\n1. Trace three guesses.\n2. Record the hint.'
const original: ShareContent = {
  title: 'Loop challenges', instructions_markdown: instructions,
  submission_requirements: [{ id: 'p3', type: 'repo_link', label: 'Repository' }],
}
const edited = { ...original, instructions_markdown: 'Trace table\n1. Trace five guesses.\n2. Record the hint and guesses left.' }
const target: ShareTarget = {
  ...original, id: 'assignment', classroom_id: 'room', section: 'P5 ICS3U', revision: 'target-revision',
  due_at: '2027-04-09', submitted: 0, total: 26, locked: false, hasDraft: false, is_draft: false,
  submission_requirements: [{ ...original.submission_requirements[0], id: 'p5' }],
}

describe('shared assignment proposals', () => {
  it('copies content without crossing classroom IDs, deadlines or release state', () => {
    const plan = planAssignmentShare(original, edited, target)
    expect(plan.matches).toBe(true)
    expect(plan.proposed).toEqual({ ...edited, submission_requirements: [expect.objectContaining({ id: 'p5' })] })
    expect(planAssignmentShare(original, original, target).changed).toBe(false)
    expect(planAssignmentShare(original, edited, { ...target, ...edited }).changed).toBe(false)
  })

  it('preserves local lines, titles, inline edits and extra attachments during review', () => {
    const local = { ...target, title: 'Pairs', instructions_markdown: instructions.replace('1. ', '1. Work in pairs. ') + '\nSwitch roles.',
      submission_requirements: [...target.submission_requirements, { id: 'local', type: 'image' as const }] }
    const plan = planAssignmentShare(original, edited, local)
    expect(plan.matches).toBe(false)
    expect(plan.proposed.instructions_markdown).toBe(edited.instructions_markdown.replace('1. ', '1. Work in pairs. ') + '\nSwitch roles.')
    expect(plan.proposed.title).toBe('Pairs')
    expect(plan.proposed.submission_requirements.map(row => row.id)).toEqual(['p5', 'local'])
  })

  it.each(['Trace three guesses.', 'Trace two guesses.'])('never guesses when a line is repeated or missing (%s)', text => {
    const local = text === 'Trace three guesses.' ? instructions + '\n' + text : instructions.replace('Trace three guesses.', text)
    const plan = planAssignmentShare(original, edited, { ...target, instructions_markdown: local })
    expect(plan.proposed.instructions_markdown).toBe(local)
    expect(plan.matches).toBe(false)
  })

  it('updates an unchanged shared requirement alongside a section-only one, preserving a local override', () => {
    const local = { ...target, submission_requirements: [...target.submission_requirements, { id: 'local', type: 'image' as const }] }
    const change = { ...original, submission_requirements: [{ ...original.submission_requirements[0], label: 'Project URL' }] }
    expect(planAssignmentShare(original, change, local).proposed.submission_requirements).toMatchObject([
      { id: 'p5', label: 'Project URL' }, { id: 'local', type: 'image' },
    ])
    const override = { ...target, submission_requirements: [{ ...target.submission_requirements[0], label: 'Partner URL' }] }
    expect(planAssignmentShare(original, change, override).proposed.submission_requirements[0].label).toBe('Partner URL')
  })

  it('removes and reorders matched requirements without dropping a local extra', () => {
    const image = { type: 'image' as const, label: 'Screen' }
    const source = { ...original, submission_requirements: [...original.submission_requirements, { ...image, id: 'second' }] }
    const local = { ...target, submission_requirements: [
      ...target.submission_requirements, { id: 'extra', type: 'link' as const }, { ...image, id: 'p5second' },
    ] }
    const ids = (rows: ShareContent['submission_requirements']) => planAssignmentShare(
      source, { ...source, submission_requirements: rows }, local).proposed.submission_requirements.map(row => row.id)
    expect(ids(source.submission_requirements.slice(1))).toEqual(['extra', 'p5second'])
    expect(ids([...source.submission_requirements].reverse())).toEqual(['p5second', 'extra', 'p5'])
  })

  it('uses child lineage for identical labels and leaves independent replacements intact', () => {
    const repo = original.submission_requirements[0]
    const source = { ...original, submission_requirements: [repo, { ...repo, id: 'other' }] }
    const change = { ...source, submission_requirements: [{ ...repo, label: 'Main' }, source.submission_requirements[1]] }
    const local = { ...target, submission_requirements: [{ ...repo, id: 'second' }, ...target.submission_requirements],
      requirementLinks: { p3: 'v:a', p5: 'v:a', other: 'v:b', second: 'v:b' } }
    const result = planAssignmentShare(source, change, local)
    expect(result.matches).toBe(false)
    expect(result.proposed.submission_requirements).toMatchObject([
      { id: 'second', label: 'Repository' }, { id: 'p5', label: 'Main' },
    ])
    const replacement = planAssignmentShare(source, change, { ...local, requirementLinks: { p3: 'v:a', other: 'v:b', second: 'v:b' } })
    expect(replacement.matches).toBe(false)
    expect(replacement.proposed.submission_requirements[1].label).toBe('Repository')
  })

  it('maps edited requirements to destination IDs and creates new IDs only on the server', () => {
    const change: ShareContent = { ...original, submission_requirements: [
      { type: 'image', label: 'Screenshot' }, { ...original.submission_requirements[0], label: 'Project' },
    ] }
    const plan = planAssignmentShare(original, change, target)
    expect(plan.proposed.submission_requirements[1]).toMatchObject({ id: 'p5', position: 1, label: 'Project' })
    expect(plan.proposed.submission_requirements[0].id).toBeUndefined()
    expect(plan.followUp.submission_requirements.every(row => !row.id)).toBe(true)
    expect(plan.followUp.instructions_markdown).toContain('Screenshot')
    expect(planAssignmentShare(original, edited, target).followUp.instructions_markdown).toEqual('1. Trace five guesses.\n2. Record the hint and guesses left.')
  })
})
