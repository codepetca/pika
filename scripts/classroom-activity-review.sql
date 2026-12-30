-- On-demand operator counts only. No absence of activity authorizes a pause.
-- See docs/guidance/classroom-activity-review.md for coverage and exclusions.
begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';
set local timezone = 'America/Toronto';
-- Reject incomplete visibility under RLS instead of treating invisible rows as absent.
set local row_security = off;
set local search_path = pg_catalog;
with clock as (
  select statement_timestamp() as t, (statement_timestamp() at time zone 'America/Toronto')::date as today
),
-- Changes include background writes and deletions. Use them only as a veto.
rooms as materialized (
  select c.id, greatest(c.created_at::date, c.updated_at::date, v.updated_at::date, c.end_date) as changed,
    c.actual_site_published,
    case
      when c.archived_at is not null then 'alreadyArchived'
      when c.start_date is null or c.end_date is null or c.start_date > c.end_date
        or v.updated_at is null or greatest(c.created_at, c.updated_at, v.updated_at) > t
        then 'insufficientEvidence'
      when c.end_date >= today then 'inTerm'
      when greatest(c.created_at::date, c.updated_at::date, v.updated_at::date, c.end_date) > today - 14 then 'recentChange'
    end as early
  from public.classrooms c
  left join public.classroom_archive_revisions v on v.classroom_id = c.id
  cross join clock
),
-- Skip the detailed activity scan if every room was excluded above.
events as (
  select classroom_id, updated_at as ts from public.entries
  union all select classroom_id, updated_at from public.lesson_plans
  union all select classroom_id, updated_at from public.announcements
  union all select classroom_id, updated_at from public.classwork_materials
  union all select classroom_id, created_at from public.classroom_enrollments
  union all select classroom_id, updated_at from public.assignments
  union all select classroom_id, updated_at from public.tests
  union all select a.classroom_id,
    greatest(d.updated_at, d.viewed_at, d.feedback_returned_at, d.teacher_cleared_at,
      d.submitted_at, d.graded_at, d.returned_at, d.teacher_feedback_draft_updated_at)
    from public.assignment_docs d join public.assignments a on d.assignment_id = a.id
  union all select e.classroom_id, greatest(a.updated_at, a.submitted_at, a.returned_at)
    from public.test_attempts a join public.tests e on a.test_id = e.id
  union all select e.classroom_id, greatest(r.graded_at, r.submitted_at)
    from public.test_responses r join public.tests e on r.test_id = e.id
  union all select classroom_id, updated_at from public.classroom_roster
  union all select classroom_id, updated_at from public.gradebook_item_scores
  union all select classroom_id, updated_at from public.gradebook_items
  union all select classroom_id, updated_at from public.report_cards
  union all select c.classroom_id, r.updated_at
    from public.report_card_rows r join public.report_cards c on c.id = r.report_card_id
  union all select classroom_id, updated_at from public.surveys
  union all select s.classroom_id, greatest(r.updated_at, r.submitted_at)
    from public.survey_responses r join public.surveys s on s.id = r.survey_id
  union all select classroom_id, updated_at from public.classroom_resources
  union all select classroom_id, updated_at from public.lesson_plan_mutation_heads
  union all select e.classroom_id, f.contacted_at
    from public.teacher_follow_up_contacts f join public.classroom_enrollments e on e.id = f.enrollment_id
  union all select t.classroom_id, f.issued_at from private.paper_test_forms f join public.tests t on t.id = f.test_id
  union all select t.classroom_id, greatest(b.created_at, b.updated_at)
    from private.paper_scan_batches b join public.tests t on t.id = b.test_id
  union all select t.classroom_id, d.started_at from private.paper_writing_drafts d
    join private.paper_scan_batches b on b.id = d.batch_id join public.tests t on t.id = b.test_id
), latest as (
  select classroom_id, max(ts) as ts from events
  where exists (select 1 from rooms where early is null)
  group by classroom_id
), calendar as (
  -- A release may happen months after the last edit. Protect all of today,
  -- and start counting quiet days only after the latest scheduled date.
  select classroom_id, max(day) as last_day from (
    select classroom_id, date as day from public.class_days where is_class_day
    union all select classroom_id, date from public.lesson_plans
    union all select classroom_id, greatest(published_at::date, scheduled_for::date, posted_on)
      from public.announcements
    -- Calendar placement is independent of when a material becomes available.
    union all select classroom_id, greatest(released_at::date, posted_on) from public.classwork_materials
    union all select classroom_id, greatest(due_at, released_at)::date from public.assignments
    union all select classroom_id, test_date from public.tests
    union all select classroom_id, opens_at::date from public.surveys
    union all select classroom_id, class_date from public.attendance_day_schedules
  ) days
  where exists (select 1 from rooms where early is null)
  group by classroom_id
), protections as (
  select classroom_id from private.billing_assignment_release_intents
    where state = 'pending' or (state = 'suppressed' and owner_resolved_at is null)
  union all select a.classroom_id from public.assignment_docs d join public.assignments a on a.id = d.assignment_id
    join rooms candidate on candidate.id = a.classroom_id and candidate.early is null
    where d.is_submitted is null or d.returned_at is null
      -- A prior return can survive resubmission. Compare the latest full
      -- return at the same precision as the assignment list (migration 366).
      or d.submitted_at is null or not isfinite(d.submitted_at)
      or not isfinite(d.returned_at) or not isfinite(d.teacher_cleared_at) or not isfinite(d.graded_at)
      or date_trunc('milliseconds', d.submitted_at)
        > date_trunc('milliseconds', greatest(d.returned_at, d.teacher_cleared_at))
      or d.teacher_feedback_draft_updated_at > greatest(d.returned_at, d.feedback_returned_at)
      -- Full return reopens the document for editing. Require a submit marker
      -- and no later draft saves. Document history cannot rule out file edits.
      or (d.is_submitted is false and (
        exists (select 1 from public.assignment_submission_requirements req where req.assignment_id = a.id)
        or (select bool_and(h.trigger is not distinct from 'submit' and isfinite(h.created_at)
              and date_trunc('milliseconds', h.created_at) <= date_trunc('milliseconds', greatest(d.returned_at, d.teacher_cleared_at)))
            from public.assignment_doc_history h
            where h.assignment_doc_id = d.id and h.created_at >= d.submitted_at) is not true
      ))
  union all select classroom_id from public.tests where status in ('active', 'draft')
  union all select t.classroom_id from public.test_attempts a join public.tests t on a.test_id = t.id
    where a.is_submitted is not true or a.returned_at is null
  union all select t.classroom_id from public.test_student_availability a join public.tests t on a.test_id = t.id
    where a.state = 'open'
  union all select a.classroom_id
    from public.assignment_ai_grading_runs r join public.assignments a on r.assignment_id = a.id
    where r.status in ('queued', 'running')
  union all select t.classroom_id from public.test_ai_grading_runs r join public.tests t on r.test_id = t.id
    where r.status in ('queued', 'running')
  union all select classroom_id from public.surveys where status in ('active', 'draft')
  union all select classroom_id from private.classwork_authoring_drafts where content is not null
  union all select classroom_id from public.assessment_drafts
  union all select classroom_id from public.announcements where is_draft
  union all select classroom_id from public.assignments where is_draft
  union all select classroom_id from public.classwork_materials where is_draft
  union all select e.classroom_id from public.classroom_enrollments e
    join public.teacher_follow_up_drafts d on e.id = any(d.enrollment_ids)
  union all select classroom_id from public.report_cards where locked_at is null
  union all select classroom_id from public.gradebook_item_scores where returned_at is null
  union all select classroom_id
    from public.course_blueprint_editing_sessions, clock where status = 'ready' and expires_at >= t
  union all select p.room from public.course_blueprint_change_proposals x,
    lateral (values(x.source_classroom_id), (x.target_classroom_id)) p(room)
    where x.status not in ('applied', 'rejected')
  union all select p.room from public.course_blueprint_operations x,
    lateral (values(x.source_classroom_id), (x.result_classroom_id)) p(room)
    where x.status = 'running'
  union all select a.classroom_id
    from public.assignment_repo_review_runs r join public.assignments a on r.assignment_id = a.id
    where r.status in ('queued', 'running')
  union all select classroom_id
    from public.assignment_repolight_runs where status in ('queued', 'submitting', 'running')
), operational as (
  select classroom_id from public.attendance_window_policies
  union all select classroom_id from public.attendance_roster_mappings
  union all select classroom_id from public.attendance_occurrence_mappings
  union all select classroom_id
    from public.attendance_integration_outbox where status in ('pending', 'processing', 'non_retryable')
  union all select classroom_id from private.pal_membership_outbox where delivery_stopped_at is null
  union all select classroom_id from private.repolight_subject_bindings where state <> 'erased'
  union all select classroom_id from private.repolight_decommission_intents where status <> 'completed'
  union all select classroom_id from private.removed_student_cleanup_jobs where status <> 'completed'
  union all select classroom_id from public.managed_storage_objects where status not in ('ready', 'deleted')
  union all select classroom_id from public.classroom_archive_operations where status <> 'completed'
  union all select classroom_id from public.classroom_archive_source_object_cleanup where status <> 'deleted'
  union all select classroom_id from public.classroom_purge_fences
  union all select classroom_id from public.cold_classroom_purge_fences
  union all select classroom_id from public.student_purge_fences
), paper as (
  select t.classroom_id from private.paper_test_forms f join public.tests t on t.id = f.test_id
  union all select t.classroom_id from private.paper_scan_batches s join public.tests t on t.id = s.test_id
), exclusions as (
  -- Collapse once per room. A class can have multiple reasons to leave it alone.
  select classroom_id, min(priority) as priority
  from (
    select classroom_id, 1 as priority from protections
    union all select classroom_id, 2 from operational
    union all select classroom_id, 3 from paper
  ) reasons
  where exists (select 1 from rooms where early is null)
  group by classroom_id
), classified as (
  select case
    when r.early is not null then r.early
    when l.ts is null or l.ts > t then 'insufficientEvidence'
    when l.ts::date > today - 14 then 'recentChange'
    when d.last_day >= today or e.priority = 1 then 'scheduledOrPending'
    when d.last_day > today - 14 then 'recentChange'
    when e.priority = 2 or r.actual_site_published then 'reviewOperations'
    when e.priority = 3 then 'reviewPaper'
    when greatest(r.changed, l.ts::date, d.last_day) <= today - 60 then 'review60'
    else 'review14'
  end as category
  from rooms r
  left join latest l on l.classroom_id = r.id
  left join exclusions e on e.classroom_id = r.id
  left join calendar d on d.classroom_id = r.id
  cross join clock
), counts as (
  select category, count(*) as n from classified group by category
)
select jsonb_build_object(
  'asOf', today,
  'automaticPauses', 0,
  'classrooms', (select count(*) from rooms),
  'buckets', coalesce((select jsonb_object_agg(category, n) from counts), '{}'::jsonb)
)
from clock;
rollback;
