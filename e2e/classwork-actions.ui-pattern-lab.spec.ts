import { expect, test } from '@playwright/test'
import { mockTableShellReads, TABLE_CLASSROOM_ID } from './helpers/teacher-student-tables'

test('Classwork targets the inbox and reviews only selected graded work', async ({ page }, info) => {
  await page.addInitScript(theme => localStorage.setItem('theme', theme), info.project.metadata.theme as string)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockTableShellReads(page)
  const id = '30000000-0000-4000-8000-000000000014'
  const readyId = '30000000-0000-4000-8000-000000000015'
  const revision = '2026-03-02T17:00:00Z'
  const prior = '2026-03-01T17:00:00Z'
  const returned = new Set<string>()
  const posts: unknown[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const snapshot = (state: string) => page.screenshot({ path: info.outputPath(state + '.png'), animations: 'disabled' })
  const assignment = (key: string, title: string, review: number, resubmitted: number, ready: number) => ({
    id: key, title, classroom_id: TABLE_CLASSROOM_ID, is_draft: false,
    created_at: prior, updated_at: prior, released_at: prior, due_at: revision,
    stats: { total_students: 20, submitted: review + resubmitted + ready, late: 0,
      progress: { submitted: 3, review, resubmitted, ready, returned: 0 } },
  })
  const list = () => [
    assignment(id, 'Close reading', 1, 1, 1),
    assignment(readyId, 'Reading journal', 0, 0, 2 - returned.size),
    { ...assignment('future', 'Poetry reflection', 1, 0, 0), due_at: '2031-04-04T18:00:00Z' },
    assignment('done', 'Short story outline', 0, 0, 0),
  ]
  const students = (key: string) => ['Alex', 'Maya', 'Sam'].map((name, index) => {
    const graded = key === id ? index === 2 : index !== 2
    const studentId = '40000000-0000-4000-8000-00000000000' + (index + 1)
    return {
      student_id: studentId, student_first_name: name, student_last_name: 'Lee', student_email: name + '@example.invalid',
      status: graded ? 'graded' : 'submitted_on_time', artifacts: [],
      doc: key !== id && !graded ? null : {
        id: 'doc-' + index, student_id: studentId, assignment_id: key, updated_at: revision, is_submitted: true,
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text',
          text: 'The narrator calls the station a second kitchen. The metaphor makes a public place feel private.' }] }] },
        submitted_at: revision, ai_gradable: true, teacher_feedback_draft: 'Explain the metaphor.',
        graded_at: graded ? revision : null, returned_at: key === id && index === 1 ? prior : null,
        score_completion: graded ? 8 : null, score_thinking: graded ? 7 : null, score_workflow: graded ? 9 : null,
      },
    }
  })
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET') {
      posts.push(request.postDataJSON())
      if (path !== '/api/teacher/assignments/' + readyId + '/return') return route.abort()
      const ids: string[] = request.postDataJSON().student_ids
      for (const studentId of ids) returned.add(studentId)
      return route.fulfill({ json: { returned_student_ids: ids } })
    }
    if (path === '/api/teacher/assignments') return route.fulfill({ json: { assignments: list() } })
    if (path.endsWith('/surveys')) return route.fulfill({ json: { surveys: [] } })
    const item = list().find(a => path.startsWith('/api/teacher/assignments/' + a.id))
    if (!item) return route.fallback()
    const roster = students(item.id).filter(row => item.id !== readyId || !returned.has(row.student_id))
    const student = roster.find(row => path.endsWith('/students/' + row.student_id))
    if (student) return route.fulfill({ json: { assignment: item, doc: student.doc, feedback_entries: [],
      classroom: { id: TABLE_CLASSROOM_ID }, student: { id: student.student_id, name: student.student_first_name, email: student.student_email } } })
    return route.fulfill({ json: { assignment: item, students: roster, active_ai_grading_run: null } })
  })
  await page.goto('/e2e-fixtures/teacher-assignment-grading', { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('assignment-student-scroll-pane')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('pika-fixture-select-classwork', { detail: { assignmentId: null } })))
  const button = (name: RegExp | string) => page.getByRole('button', { name, exact: true })
  await expect(button(/Review 2 of 20 for/)).toBeVisible()
  await snapshot('classwork')
  // Model entering a remembered Classwork tab from the classroom list.
  await page.evaluate(() => {
    const here = window.location.href
    const state = window.history.state
    window.history.replaceState(state, '', '/classrooms')
    window.history.pushState(state, '', here)
  })
  await button(/Return 2 of 20 for/).click()
  await button('Review work').click()
  await expect(page.getByText(/The narrator calls/)).toBeVisible()
  await page.getByLabel('Thinking score', { exact: true }).fill('10')
  await page.getByLabel('Feedback', { exact: true }).fill('Well supported.')
  await snapshot('edit')
  await page.evaluate(() => window.history.back())
  await expect(page.getByText('Discard review edits?')).toBeVisible({ timeout: 5000 })
  await expect(page).toHaveURL(/teacher-assignment-grading/)
  await button('Cancel').click()
  await expect(page.getByLabel('Feedback', { exact: true })).toHaveValue('Well supported.')
  await expect(page.getByLabel('Thinking score', { exact: true })).toHaveValue('10')
  await button('Next student').click()
  await expect(page.getByLabel('Feedback', { exact: true })).toHaveValue('Explain the metaphor.')
  await page.getByLabel('Include in return').uncheck()
  await button('Done').click()
  await expect(page.getByText('27/30')).toBeVisible()
  await snapshot('recipients')
  expect(posts).toHaveLength(0)
  await button('Return 1').click()
  await expect(button(/Return 1 of 20 for/)).toBeVisible()
  const first = students(readyId)[0].student_id
  expect(posts).toEqual([{ student_ids: [first], revisions: { [first]: revision },
    edits: { [first]: { score_completion: 8, score_thinking: 10, score_workflow: 9, feedback: 'Well supported.' } } }])
  await button(/Return 1 of 20 for/).press('Enter')
  await button('Return 1').press('Enter')
  await expect(button(/Return 1 of 20 for/)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Classwork', exact: true })).toBeFocused()
  expect(posts[1]).toEqual({ student_ids: [students(readyId)[1].student_id],
    revisions: { [students(readyId)[1].student_id]: revision } })
  await button(/Review 2 of 20 for/).click()
  await expect(button('AI grade 2')).toBeEnabled()
  await expect(page.getByRole('checkbox', { name: /^Select Sam/ })).toHaveCount(0)
  await snapshot('inbox')
  await page.getByRole('checkbox', { name: /^Select Maya/ }).uncheck()
  await button('AI grade 1').click()
  await expect(page.getByText('AI grade 1 submission?')).toBeVisible()
  await button('Cancel').click()
  await button('All students').click()
  await expect(page.getByRole('checkbox', { name: /^Select Sam/ })).toBeVisible()
  expect(posts).toHaveLength(2)
  expect(errors).toEqual([])
})
