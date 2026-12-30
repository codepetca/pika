// Emit read-only test SQL for a disposable database with the Pika schema.
// Use its column types, but supply every input row here, including private rows.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./classroom-activity-review.sql', import.meta.url), 'utf8')
const relations = new Set(source.match(/\b(?:public|private)\.\w+/g))
assert.ok(relations.size > 0)
const id = "'00000000-0000-4000-8000-000000000001'::uuid"
const room = { classroom_id: id }
const test = { ...room, id, status: "'closed'" }
const returnedDoc = { id, assignment_id: id, is_submitted: 'false', submitted_at: 'today-91', returned_at: 'today-90' }
const marker = { assignment_doc_id: id, trigger: "'submit'", created_at: 'today-91' }
const cases = [
  ['empty', null, { classrooms: null, classroom_archive_revisions: null, entries: null }],
  ['unknown term', 'insufficientEvidence', { classrooms: { end_date: 'null' } }],
  ['no activity record', 'insufficientEvidence', { entries: null }],
  ['no revision', 'insufficientEvidence', { classroom_archive_revisions: null }],
  ['future clock', 'insufficientEvidence', { entries: { updated_at: 'today+1' } }],
  ['archive', 'alreadyArchived', { classrooms: { archived_at: 'today' } }],
  ['school break', 'inTerm', { classrooms: { end_date: 'today' } }],
  ['term just ended', 'recentChange', { classrooms: { end_date: 'today-1' } }],
  ['break ended last month', 'review14', { classrooms: { end_date: 'today-30' } }],
  ['yesterday’s lesson', 'recentChange', { lesson_plans: { ...room, date: 'today-1' } }],
  ['class day', 'review14', { class_days: { ...room, is_class_day: 'true', date: 'today-14' } }],
  ['deadline elapsed', 'recentChange', { assignments: { ...room, due_at: 'today-1' } }],
  ['test date', 'review14', { tests: { ...test, test_date: 'today-55' } }],
  ...[
    ['today+1', 'scheduledOrPending'],
    ['today-13', 'recentChange'],
    ['today-14', 'review14'],
    ['today-59', 'review14'],
    ['today-60', 'review60'],
  ].map(([day, expected]) => [`Material calendar ${day}`, expected, {
    classwork_materials: { ...room, posted_on: day, released_at: 'today-95', is_draft: 'false' },
  }]),
  ['released', 'recentChange', { classwork_materials: { ...room, released_at: 'today-2' } }],
  ['feedback draft since return', 'scheduledOrPending', {
    assignments: { ...room, id },
    assignment_docs: {
      assignment_id: id, is_submitted: 'true', submitted_at: 'today-91',
      returned_at: 'today-90', teacher_feedback_draft_updated_at: 'today-85',
    },
  }],
  ...[
    ['resubmitted after return', 'scheduledOrPending', { submitted_at: 'today-80' }],
    ['reviewed resubmission', 'scheduledOrPending', { submitted_at: 'today-80', graded_at: 'today-79' }],
    ['feedback alone after resubmission', 'scheduledOrPending', {
      submitted_at: 'today-80', feedback_returned_at: 'today-79',
    }],
    ['unknown submission date', 'scheduledOrPending', { submitted_at: 'null' }],
    ['resubmitted after teacher clearance', 'scheduledOrPending', {
      submitted_at: 'today-75', teacher_cleared_at: 'today-80',
    }],
    ['cleared after resubmission', 'review60', { submitted_at: 'today-80', teacher_cleared_at: 'today-75' }],
    ['returned after resubmission', 'review60', { submitted_at: 'today-80', returned_at: 'today-75' }],
    ['same time as return', 'review60', { submitted_at: 'today-90' }],
    ['same millisecond as return', 'review60', { submitted_at: "today-90 + interval '999 microseconds'" }],
    ['next millisecond after return', 'scheduledOrPending', { submitted_at: "today-90 + interval '1 millisecond'" }],
    ['invalid submission time', 'scheduledOrPending', { submitted_at: "'-infinity'::timestamptz" }],
    ['cleared without a recorded return', 'scheduledOrPending', {
      submitted_at: 'today-80', returned_at: 'null', teacher_cleared_at: 'today-75',
    }],
    ['recent resubmission', 'recentChange', { submitted_at: 'today-1' }],
  ].map(([label, expected, fields]) => [label, expected, {
    assignments: { ...room, id },
    assignment_docs: { assignment_id: id, is_submitted: 'true', returned_at: 'today-90', ...fields },
  }]),
  ...[
    ['reopened by full return', 'review60', {}],
    ['returned with missing history', 'scheduledOrPending', { assignment_doc_history: null }],
    ['returned with stale history', 'scheduledOrPending', {
      assignment_doc_history: { ...marker, created_at: 'today-95' },
    }],
    ['returned with a later save', 'scheduledOrPending', {
      assignment_doc_history: [marker, { ...marker, trigger: "'autosave'", created_at: 'today-81' }],
    }],
    ['returned with an attachment requirement', 'scheduledOrPending', {
      assignment_submission_requirements: { assignment_id: id },
    }],
    ['missing work returned', 'scheduledOrPending', { assignment_docs: { ...returnedDoc, submitted_at: 'null' } }],
    ['recently reopened', 'recentChange', { assignment_docs: { ...returnedDoc, returned_at: 'today-1' } }],
  ].map(([label, expected, changes]) => [label, expected, {
    assignments: { ...room, id }, assignment_docs: returnedDoc, assignment_doc_history: marker, ...changes,
  }]),
  ['recent deletion', 'recentChange', { classroom_archive_revisions: { updated_at: 'today' } }],
  ['recent edit', 'recentChange', { entries: { updated_at: 'today-13' } }],
  ['two weeks', 'review14', { entries: { updated_at: 'today-14' } }],
  ['59 days since last mutation', 'review14', { classroom_archive_revisions: { updated_at: 'today-59' } }],
  ['60 days', 'review60', { entries: { updated_at: 'today-60' } }],
  ['class site', 'reviewOperations', { classrooms: { actual_site_published: 'true' } }],
  ['integration', 'reviewOperations', { attendance_window_policies: room }],
  ['purge fence', 'reviewOperations', { student_purge_fences: room }],
  ['paper', 'reviewPaper', { tests: test, paper_test_forms: { test_id: id } }],
  ['fresh scan', 'recentChange', { tests: test, paper_scan_batches: { test_id: id, updated_at: 'today' } }],
  ['completed draft', 'review60', { classwork_authoring_drafts: { ...room, completed_action: "'apply'" } }],
  ...Object.entries({
    today: { assignments: { ...room, due_at: 'today' } },
    announced: { announcements: { ...room, posted_on: 'today+1' } },
    shifted: { classwork_materials: { ...room, released_at: 'today+1' } },
    surveyOpening: { surveys: { ...room, status: "'closed'", opens_at: 'today+2' } },
    queued: { assignments: { ...room, id }, assignment_ai_grading_runs: { assignment_id: id, status: "'queued'" } },
    schedule: { class_days: { ...room, is_class_day: 'true', date: 'today+1' } },
    lesson: { lesson_plans: { ...room, date: 'today' } },
    survey: { surveys: { ...room, status: "'active'" } },
    grade: { gradebook_item_scores: room },
    report: { report_cards: room },
    draft: { classwork_authoring_drafts: { ...room, content: "jsonb_build_object('private',true)" } },
    assessment: { assessment_drafts: room },
    assignment: { assignments: { ...room, id }, assignment_docs: { assignment_id: id, is_submitted: 'false' } },
    release: { billing_assignment_release_intents: { ...room, state: "'suppressed'" } },
    attempt: { tests: test, test_attempts: { test_id: id, is_submitted: 'false' } },
    makeup: { tests: test, test_student_availability: { test_id: id, state: "'open'" } },
    grading: { tests: test, test_ai_grading_runs: { test_id: id, status: "'running'" } },
  }).map(([label, rows]) => [label, 'scheduledOrPending', rows]),
]

for (const [label, expected, changes] of cases) {
  const rows = {
    classrooms: { id, start_date: 'today-365', end_date: 'today-100', created_at: 'today-365', updated_at: 'today-100' },
    classroom_archive_revisions: { ...room, updated_at: 'today-90' },
    entries: { ...room, updated_at: 'today-90' },
  }
  for (const [name, patch] of Object.entries(changes)) {
    rows[name] = Array.isArray(patch) ? patch : patch && { ...rows[name], ...patch }
  }
  const fixtures = ['dates as (select (statement_timestamp() at time zone \'America/Toronto\')::date today)']
  const query = source.replace(/\b(?:public|private)\.\w+/g, relation => relation.replace('.', '_'))
  for (const relation of relations) {
    const [, table] = relation.split('.')
    const name = relation.replace('.', '_')
    const records = [rows[table]].flat().filter(Boolean)
    const selects = records.map(row => {
      const values = Object.entries(row).map(([k, v]) => `'${k}',${v}`).join(',')
      return `select (jsonb_populate_record(null::${relation},jsonb_build_object(${values}))).* from dates`
    })
    fixtures.push(`${name} as (${selects.join(' union all ') || `select * from ${relation} where false`})`)
    delete rows[table]
  }
  assert.deepEqual(Object.keys(rows), [], label)
  assert.ok(query.includes('with clock as (') && query.endsWith('from clock;\nrollback;\n'))
  const buckets = expected ? `jsonb_build_object('${expected}',1)` : "'{}'::jsonb"
  const check = `from clock)
select 1 / case when report = jsonb_build_object('asOf',today,'automaticPauses',0,
  'classrooms',${expected ? 1 : 0},'buckets',${buckets}) then 1 else 0 end as passed
from result cross join dates;
rollback;`
  console.log(`-- ${label}\n` + query
    .replace('with clock as (', `with ${fixtures.join(',\n')}, result(report) as (with clock as (`)
    .replace('from clock;\nrollback;\n', check))
}
