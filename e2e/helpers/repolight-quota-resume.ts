import { expect, type Page, type TestInfo } from '@playwright/test'
import fixture from '../../tests/unit/repolight/fixture.json'

export async function verifyRepoLightQuotaResume(page: Page, info: TestInfo) {
  const classroomId = '30000000-0000-4000-8000-000000000011'
  const assignmentId = '30000000-0000-4000-8000-000000000014'
  const runId = '30000000-0000-4000-8000-000000000015'
  const root = `/api/teacher/assignments/${assignmentId}`
  const revision = '2026-12-04T10:00:00Z'
  const resetsAt = '2026-12-05T00:00:00Z'
  const assignment = {
    id: assignmentId, classroom_id: classroomId, title: 'Repository analysis fixture',
    description: '', instructions_markdown: 'Publish your project source.', rich_instructions: null,
    due_at: null, position: 0, is_draft: false, released_at: revision, created_at: revision, updated_at: revision,
    created_by: '30000000-0000-4000-8000-000000000012',
    stats: { total_students: 3, submitted_count: 3, graded_count: 0, returned_count: 0 },
  }
  const students = [1, 2, 3].map(index => ({
    student_id: `30000000-0000-4000-8000-00000000002${index}`,
    student_email: `student${index}@example.invalid`, student_first_name: `Student ${index}`, student_last_name: 'Example',
    status: 'submitted_on_time', student_updated_at: revision, artifacts: [],
    doc: { submitted_at: revision, updated_at: revision, score_completion: null, score_thinking: null, score_workflow: null, graded_at: null, returned_at: null, feedback_returned_at: null },
  }))
  const [first, second, third] = students.map(student => student.student_id)
  const completed = { id: runId, status: 'completed', sourceCurrent: true, canAdvance: false, canImport: true, reportAvailable: true, errorCode: null, nextRetryAt: null }
  const dailyLimit = { ...completed, status: 'failed', canImport: false, reportAvailable: false, errorCode: 'repolight_daily_limit', quotaResetsAt: resetsAt }
  const source = { repositoryChoices: [], available: true, repositoryUrl: 'https://github.com/example/repo', githubUsername: 'sample-student', usernameProvenance: 'artifact', requirementId: null, period: null, periodDefaulted: false, notice: null }
  const report = {
    reportDigest: 'a'.repeat(64),
    bundle: { ...fixture.bundle, selection: { status: 'matched', requestedGithubLogin: 'sample-student', contributorId: 'github-sample-student', notice: null } },
    assignmentSummary: { scopeKey: 'contributor:github-sample-student', text: 'Project activity summary.', rulesVersion: '1.0.0' },
  }
  const checked: string[] = []
  const begun: string[] = []
  const imported: string[] = []
  let checksForQuota = 0
  let afterReload = false
  let releaseQuota!: () => void
  const quotaBoundary = new Promise<void>(resolve => { releaseQuota = resolve })

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    const id = url.pathname.split('/students/')[1]?.split('/')[0]
    let body: unknown = {}
    if (url.pathname === '/api/teacher/assignments') body = { assignments: [assignment] }
    else if (url.pathname === root) body = { assignment, students, active_ai_grading_run: null }
    else if (url.pathname.endsWith('/repolight/runs') && id) {
      if (route.request().method() === 'POST') {
        begun.push(id)
        if (id === second) await quotaBoundary
        body = { run: id === second ? dailyLimit : completed }
      } else if (url.searchParams.has('quota')) {
        checksForQuota++
        body = { state: 'ready', run: null, source, quota: { limit: 50, remaining: 1, resetsAt } }
      } else {
        const canReuse = url.searchParams.has('batch') && afterReload && id === second
        if (url.searchParams.has('batch')) checked.push(id)
        body = { state: 'ready', source, run: canReuse ? completed : null, ...(canReuse ? { canReuseSavedReport: true } : {}) }
      }
    } else if (url.pathname.endsWith('/report')) body = { run: completed, report }
    else if (url.pathname.endsWith('/import') && id) {
      imported.push(id)
      body = { imported: true, replayed: false, doc: { id: runId, assignment_id: assignmentId, student_id: id, updated_at: revision, teacher_feedback_draft: 'Project activity summary.', teacher_feedback_draft_updated_at: revision } }
    } else if (url.pathname === `${root}/students/${id}`) {
      const student = students.find(row => row.student_id === id)!
      body = { assignment, student: { id, email: student.student_email, name: `${student.student_first_name} Example` }, feedback_entries: [], doc: {
        assignment_id: assignmentId, student_id: id,
        updated_at: afterReload && id === third ? '2026-12-04T11:00:00Z' : revision,
        teacher_feedback_draft: '', teacher_feedback_draft_updated_at: null,
        feedback: null, feedback_returned_at: null, returned_at: null,
        ai_feedback_suggestion: null, ai_feedback_suggested_at: null,
      } }
    } else if (url.pathname.endsWith('/class-days')) body = { class_days: [] }
    else if (url.pathname === '/api/teacher/materials') body = { materials: [] }
    else if (url.pathname === '/api/teacher/surveys') body = { surveys: [] }
    await route.fulfill({ json: body })
  })

  const capture = async (state: string) => page.screenshot({ path: info.outputPath(`repolight-${state}.png`), animations: 'disabled' })
  await page.goto('/e2e-fixtures/teacher-assignment-grading', { waitUntil: 'domcontentloaded' })
  const selections = page.getByRole('checkbox', { name: /^Select Student/ })
  await expect(selections).toHaveCount(3)
  for (const selection of await selections.all()) await selection.check()
  const toolbar = page.getByRole('toolbar', { name: 'Assignment grading actions' })
  const actionTrigger = toolbar.getByRole('button', { name: 'Student actions for 3 selected' })
  await actionTrigger.click()
  await page.getByRole('menuitem', { name: 'Analyze repos for 3 students' }).click()
  const confirm = page.getByRole('dialog', { name: 'Analyze repos for 3 students?' })
  await expect(confirm.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  await expect(confirm).toContainText('1 of 50 daily analyses remaining.')
  expect(checksForQuota).toBe(1)
  expect(begun).toEqual([])
  await capture('confirm')
  await confirm.getByRole('button', { name: 'Analyze repos', exact: true }).click()

  const results = page.getByRole('dialog', { name: 'Repository analysis' })
  try {
    await expect(results).toContainText('Analyzing Student 2 Example')
    await expect(results).toContainText('Added to the private comment draft.')
    await capture('running')
  } finally {
    releaseQuota()
  }
  await expect(results).toContainText('2 students deferred.')
  await expect(results).toContainText('Daily analyses reset Fri, Dec 4')
  expect(checked).toEqual([first, second])
  expect(begun).toEqual([first, second])
  expect(imported).toEqual([first])
  await capture('deferred')

  await page.keyboard.press('Escape')
  await expect(results).toHaveCount(0)
  await page.reload({ waitUntil: 'domcontentloaded' })
  afterReload = true
  await expect(selections).toHaveCount(3)
  const more = page.getByRole('region', { name: 'Assignment actions' }).getByRole('button', { name: 'More actions', exact: true })
  await expect(more).toBeVisible()
  await more.click()
  await page.getByRole('menuitem', { name: 'Review deferred repository analysis' }).click()
  await expect(results).toContainText('2 students deferred.')
  await expect(results).toContainText('Student 2 Example')
  await expect(results).toContainText('Student 3 Example')
  expect(begun).toEqual([first, second])
  await capture('reopened')
  await results.getByRole('button', { name: 'Resume deferred rows' }).click()
  await expect(results).toContainText('Student work changed.')
  await expect(results.getByRole('button', { name: 'Resume deferred rows' })).toHaveCount(0)
  expect(checked).toEqual([first, second, second, third])
  expect(begun).toEqual([first, second])
  expect(imported).toEqual([first, second])
  await capture('resumed')
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
}
