/**
 * Unit tests for assignment utilities (src/lib/assignments.ts)
 * Tests assignment status calculation and formatting functions
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  canUnsubmitAssignmentDoc,
  calculateAssignmentStatus,
  calculateStudentAssignmentStatus,
  calculateAssignmentStats,
  getAssignmentStatusLabel,
  getAssignmentStatusBadgeClass,
  getAssignmentStatusIconClass,
  getAssignmentRubricState,
  getAssignmentFullReturnAt,
  getAssignmentReleaseState,
  hasDraftSavedGrade,
  isAssignmentAlreadyReturnedWithoutResubmission,
  isAssignmentLive,
  isAssignmentReturnable,
  isAssignmentScheduledForFuture,
  isAssignmentVisibleToStudents,
  hasAssignmentSubmissionContent,
  formatDueDate,
  isPastDue,
  formatAssignmentTiming,
  formatRelativeDueDate,
  sanitizeDocForStudent,
} from '@/lib/assignments'
import { createMockAssignment, createMockAssignmentDoc } from '../helpers/mocks'

describe('assignment utilities', () => {
  // Use fake timers for predictable date testing
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // ==========================================================================
  // calculateAssignmentStatus()
  // ==========================================================================

  describe('calculateAssignmentStatus', () => {
    it('should return "not_started" when doc is null', () => {
      vi.setSystemTime(new Date('2024-10-15T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })

      const status = calculateAssignmentStatus(assignment, null)

      expect(status).toBe('not_started')
    })

    it('should return "not_started" when doc is undefined', () => {
      vi.setSystemTime(new Date('2024-10-15T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })

      const status = calculateAssignmentStatus(assignment, undefined)

      expect(status).toBe('not_started')
    })

    it('should return "in_progress" when not submitted and before due date', () => {
      vi.setSystemTime(new Date('2024-10-15T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: null,
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('in_progress')
    })

    it('should return "in_progress" when not submitted and exactly at due date', () => {
      vi.setSystemTime(new Date('2024-10-20T23:59:59-04:00'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: null,
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('in_progress')
    })

    it('should return "in_progress_late" when not submitted and after due date', () => {
      vi.setSystemTime(new Date('2024-10-21T00:00:01-04:00'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: null,
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('in_progress_late')
    })

    it('should return "submitted_on_time" when submitted before due date', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z',
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('submitted_on_time')
    })

    it('should return "submitted_on_time" when submitted exactly at due date', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-20T23:59:59-04:00',
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('submitted_on_time')
    })

    it('should return "submitted_late" when submitted after due date', () => {
      vi.setSystemTime(new Date('2024-10-26T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-26T10:00:00Z',
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('submitted_late')
    })

    it('should handle timezone correctly (America/Toronto)', () => {
      vi.setSystemTime(new Date('2024-10-21T04:00:00Z')) // Midnight Toronto time
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: null,
      })

      const status = calculateAssignmentStatus(assignment, doc)

      // Should be late since we're past midnight Toronto time
      expect(status).toBe('in_progress_late')
    })

    it('should handle submission 1 second before deadline', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-20T23:59:58-04:00',
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('submitted_on_time')
    })

    it('should handle submission 1 second after deadline', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-21T00:00:00-04:00',
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('submitted_late')
    })

    it('should return "graded" when graded_at is set but not returned', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z',
        graded_at: '2024-10-21T10:00:00Z',
        graded_by: 'teacher',
        score_completion: 8,
        score_thinking: 7,
        score_workflow: 9,
        feedback: 'Good work',
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('graded')
    })

    it('should return "returned" when returned_at is set and not resubmitted', () => {
      vi.setSystemTime(new Date('2024-10-22T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: '2024-10-18T20:00:00Z',
        graded_at: '2024-10-21T10:00:00Z',
        returned_at: '2024-10-21T14:00:00Z',
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('returned')
    })

    it('should keep feedback-only returns in submitted status', () => {
      vi.setSystemTime(new Date('2024-10-22T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z',
        feedback_returned_at: '2024-10-21T14:00:00Z',
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('submitted_on_time')
    })

    it('should return "resubmitted" when returned and student submitted again after return', () => {
      vi.setSystemTime(new Date('2024-10-23T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-22T10:00:00Z', // After returned_at
        graded_at: '2024-10-21T10:00:00Z',
        returned_at: '2024-10-21T14:00:00Z',
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('resubmitted')
    })

    it('should return "resubmitted" when mailbox was fully cleared without returned_at and student submits again', () => {
      vi.setSystemTime(new Date('2024-10-23T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-22T10:00:00Z',
        teacher_cleared_at: '2024-10-21T14:00:00Z',
        returned_at: null,
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('resubmitted')
    })

    it('should use the latest full-return timestamp when teacher_cleared_at is newer than returned_at', () => {
      vi.setSystemTime(new Date('2024-10-23T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-22T10:00:00Z',
        returned_at: '2024-10-21T14:00:00Z',
        teacher_cleared_at: '2024-10-21T16:00:00Z',
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('resubmitted')
    })

    it('should return "returned" when returned and submitted_at is before returned_at', () => {
      vi.setSystemTime(new Date('2024-10-23T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z', // Before returned_at
        graded_at: '2024-10-21T10:00:00Z',
        returned_at: '2024-10-21T14:00:00Z',
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('returned')
    })

    it('should use the latest full-return timestamp when returned_at is newer than teacher_cleared_at', () => {
      vi.setSystemTime(new Date('2024-10-23T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-21T15:00:00Z',
        returned_at: '2024-10-21T17:00:00Z',
        teacher_cleared_at: '2024-10-21T14:00:00Z',
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('returned')
    })

    it('should prioritize "resubmitted" over "graded"', () => {
      vi.setSystemTime(new Date('2024-10-23T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-22T10:00:00Z',
        graded_at: '2024-10-21T10:00:00Z',
        returned_at: '2024-10-21T14:00:00Z',
        score_completion: 8,
        score_thinking: 7,
        score_workflow: 9,
      })

      // resubmitted takes priority over graded because returned_at is set + submitted after
      expect(calculateAssignmentStatus(assignment, doc)).toBe('resubmitted')
    })

    it('should show reopened ungraded work as in progress after a full return clear', () => {
      vi.setSystemTime(new Date('2024-10-22T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: '2024-10-21T10:00:00Z',
        teacher_cleared_at: '2024-10-21T14:00:00Z',
        returned_at: null,
      })

      expect(calculateAssignmentStatus(assignment, doc)).toBe('in_progress_late')
    })

    it('should return "graded" over "submitted" statuses', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z',
        graded_at: '2024-10-21T10:00:00Z',
      })

      // graded takes priority over submitted_on_time
      expect(calculateAssignmentStatus(assignment, doc)).toBe('graded')
    })

    it('should handle doc.is_submitted = true but submitted_at is null (fallback)', () => {
      vi.setSystemTime(new Date('2024-10-15T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: null,
      })

      const status = calculateAssignmentStatus(assignment, doc)

      // Fallback case - should return submitted_on_time
      expect(status).toBe('submitted_on_time')
    })

    it('should handle future timestamps correctly', () => {
      vi.setSystemTime(new Date('2024-10-15T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2025-10-20T23:59:59-04:00', // Far future
      })
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: null,
      })

      const status = calculateAssignmentStatus(assignment, doc)

      expect(status).toBe('in_progress')
    })
  })

  describe('calculateStudentAssignmentStatus', () => {
    it('keeps an unreturned AI grade private and shows the submission status', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z',
        graded_at: '2024-10-21T10:00:00Z',
        graded_by: 'ai',
      })

      expect(calculateStudentAssignmentStatus(assignment, doc)).toBe('submitted_on_time')
    })

    it('shows returned only after the teacher returns the work', () => {
      vi.setSystemTime(new Date('2024-10-22T12:00:00Z'))
      const assignment = createMockAssignment({
        due_at: '2024-10-20T23:59:59-04:00',
      })
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z',
        graded_at: '2024-10-21T10:00:00Z',
        graded_by: 'ai',
        returned_at: '2024-10-21T14:00:00Z',
      })

      expect(calculateStudentAssignmentStatus(assignment, doc)).toBe('returned')
    })
  })

  describe('hasAssignmentSubmissionContent', () => {
    it('allows pasted repo links in content to count as submittable work', () => {
      expect(hasAssignmentSubmissionContent({
        content: {
          type: 'doc',
          content: [{
            type: 'paragraph',
            content: [{ type: 'text', text: 'https://github.com/codepetca/pika-student' }],
          }],
        },
      })).toBe(true)
    })

    it('rejects docs with no written work', () => {
      expect(hasAssignmentSubmissionContent({
        content: { type: 'doc', content: [] },
      })).toBe(false)
    })
  })

  describe('assignment release state', () => {
    const now = new Date('2026-03-01T13:00:00.000Z')

    it('treats draft assignments as hidden regardless of release date', () => {
      const assignment = {
        is_draft: true,
        released_at: '2026-03-02T13:00:00.000Z',
      }

      expect(getAssignmentReleaseState(assignment, now)).toBe('draft')
      expect(isAssignmentVisibleToStudents(assignment, now)).toBe(false)
      expect(isAssignmentScheduledForFuture(assignment, now)).toBe(false)
      expect(isAssignmentLive(assignment, now)).toBe(false)
    })

    it('treats non-draft assignments with no release date as live', () => {
      const assignment = {
        is_draft: false,
        released_at: null,
      }

      expect(getAssignmentReleaseState(assignment, now)).toBe('live')
      expect(isAssignmentVisibleToStudents(assignment, now)).toBe(true)
      expect(isAssignmentScheduledForFuture(assignment, now)).toBe(false)
      expect(isAssignmentLive(assignment, now)).toBe(true)
    })

    it('treats non-draft assignments with a past release date as live', () => {
      const assignment = {
        is_draft: false,
        released_at: '2026-03-01T12:59:59.000Z',
      }

      expect(getAssignmentReleaseState(assignment, now)).toBe('live')
      expect(isAssignmentVisibleToStudents(assignment, now)).toBe(true)
      expect(isAssignmentScheduledForFuture(assignment, now)).toBe(false)
      expect(isAssignmentLive(assignment, now)).toBe(true)
    })

    it('treats non-draft assignments with a future release date as scheduled', () => {
      const assignment = {
        is_draft: false,
        released_at: '2026-03-01T13:00:01.000Z',
      }

      expect(getAssignmentReleaseState(assignment, now)).toBe('scheduled')
      expect(isAssignmentVisibleToStudents(assignment, now)).toBe(false)
      expect(isAssignmentScheduledForFuture(assignment, now)).toBe(true)
      expect(isAssignmentLive(assignment, now)).toBe(false)
    })

    it('uses the current time when release helpers omit the comparison date', () => {
      vi.setSystemTime(now)
      const assignment = {
        is_draft: false,
        released_at: '2026-03-01T13:00:01.000Z',
      }

      expect(getAssignmentReleaseState(assignment)).toBe('scheduled')
      expect(isAssignmentVisibleToStudents(assignment)).toBe(false)
      expect(isAssignmentScheduledForFuture(assignment)).toBe(true)
      expect(isAssignmentLive(assignment)).toBe(false)
    })

    it('falls back to current time when the comparison date is malformed', () => {
      vi.setSystemTime(now)
      const assignment = {
        is_draft: false,
        released_at: '2026-03-01T13:00:01.000Z',
      }

      expect(getAssignmentReleaseState(assignment, new Date('not-a-date'))).toBe('scheduled')
    })

    it('fails closed for non-draft assignments with malformed release dates', () => {
      const assignment = {
        is_draft: false,
        released_at: 'not-a-date',
      }

      expect(getAssignmentReleaseState(assignment, now)).toBe('scheduled')
      expect(isAssignmentVisibleToStudents(assignment, now)).toBe(false)
      expect(isAssignmentScheduledForFuture(assignment, now)).toBe(true)
      expect(isAssignmentLive(assignment, now)).toBe(false)
    })
  })

  describe('calculateAssignmentStats', () => {
    it('keeps participation steady across return, resubmission and regrading without counting a missing zero', () => {
      const first = '2026-10-01T13:00:00.000Z'
      const marked = '2026-10-01T14:00:00.000Z'
      const released = '2026-10-01T15:00:00.000Z'
      const second = '2026-10-02T13:00:00.000Z'
      const doc = { is_submitted: true, submitted_at: first, graded_at: marked, returned_at: null, teacher_cleared_at: null }
      const partial = { ...doc, score_completion: 0, score_thinking: 7, score_workflow: null }
      expect(calculateAssignmentStats(second, [partial], 1).progress).toMatchObject({ review: 1, ready: 0 })
      expect(calculateAssignmentStats(second, [{ ...partial, score_workflow: 0 }], 1).progress)
        .toMatchObject({ review: 0, ready: 1 })
      const returned = { ...doc, is_submitted: false, returned_at: released, teacher_cleared_at: released }
      const missing = { ...returned, submitted_at: null }
      const again = { ...returned, is_submitted: true, submitted_at: second }
      const ready = { submitted: 1, review: 0, resubmitted: 0, ready: 1, returned: 0 }
      expect(calculateAssignmentStats(second, [doc, missing], 2).progress).toEqual(ready)
      expect(calculateAssignmentStats(second, [returned, missing], 2).progress).toEqual({ ...ready, ready: 0, returned: 1 })
      expect(calculateAssignmentStats(second, [again, missing], 2).progress).toEqual({ ...ready, ready: 0, resubmitted: 1 })
      expect(calculateAssignmentStats(second, [{ ...again, graded_at: second }, missing], 2).progress).toEqual(ready)
    })

    it('counts only docs that still need to be returned', () => {
      const stats = calculateAssignmentStats(
        '2026-03-14T23:59:59.000Z',
        [
          {
            is_submitted: true,
            submitted_at: '2026-03-13T10:00:00.000Z',
            returned_at: null,
            teacher_cleared_at: null,
          },
          {
            is_submitted: true,
            submitted_at: '2026-03-13T11:00:00.000Z',
            returned_at: null,
            teacher_cleared_at: '2026-03-13T12:00:00.000Z',
          },
          {
            is_submitted: true,
            submitted_at: '2026-03-15T10:00:00.000Z',
            returned_at: null,
            teacher_cleared_at: '2026-03-14T08:00:00.000Z',
          },
          {
            is_submitted: false,
            submitted_at: '2026-03-12T10:00:00.000Z',
            returned_at: '2026-03-13T09:00:00.000Z',
            teacher_cleared_at: '2026-03-13T09:00:00.000Z',
          },
        ],
        31
      )

      expect(stats).toEqual({
        total_students: 31,
        submitted: 2,
        late: 1,
        progress: { submitted: 4, review: 1, resubmitted: 1, ready: 0, returned: 1 },
      })
    })

    it('treats submitted docs without submitted_at as awaiting return but not late', () => {
      const stats = calculateAssignmentStats(
        '2026-03-14T23:59:59.000Z',
        [
          {
            is_submitted: true,
            submitted_at: null,
            returned_at: null,
            teacher_cleared_at: null,
          },
        ],
        5
      )

      expect(stats).toEqual({
        total_students: 5,
        submitted: 1,
        late: 0,
        progress: { submitted: 1, review: 1, resubmitted: 0, ready: 0, returned: 0 },
      })
    })

    it('falls back to returned_at when mailbox clear tracking is not available yet', () => {
      const stats = calculateAssignmentStats(
        '2026-03-14T23:59:59.000Z',
        [
          {
            is_submitted: true,
            submitted_at: '2026-03-13T11:00:00.000Z',
            returned_at: null,
            teacher_cleared_at: null,
          },
          {
            is_submitted: true,
            submitted_at: '2026-03-15T10:00:00.000Z',
            returned_at: '2026-03-14T08:00:00.000Z',
            teacher_cleared_at: null,
          },
        ],
        25
      )

      expect(stats).toEqual({
        total_students: 25,
        submitted: 2,
        late: 1,
        progress: { submitted: 2, review: 1, resubmitted: 1, ready: 0, returned: 0 },
      })
    })

    it('does not treat feedback_returned_at as a clear signal before migration 053 is applied', () => {
      const stats = calculateAssignmentStats(
        '2026-03-24T23:59:59.000Z',
        [
          {
            is_submitted: true,
            submitted_at: '2026-03-23T16:27:46.54+00:00',
            returned_at: '2026-03-25T16:27:46.54+00:00',
            teacher_cleared_at: null,
          },
          {
            is_submitted: true,
            submitted_at: '2026-03-25T16:27:46.54+00:00',
            returned_at: null,
            teacher_cleared_at: null,
          },
        ],
        2
      )

      expect(stats).toEqual({
        total_students: 2,
        submitted: 1,
        late: 1,
        progress: { submitted: 2, review: 1, resubmitted: 0, ready: 0, returned: 1 },
      })
    })

    it('keeps late counts after work has been fully returned', () => {
      const stats = calculateAssignmentStats(
        '2026-03-24T23:59:59.000Z',
        [
          {
            is_submitted: false,
            submitted_at: '2026-03-25T16:27:46.54+00:00',
            returned_at: '2026-03-26T16:27:46.54+00:00',
            teacher_cleared_at: '2026-03-26T16:27:46.54+00:00',
          },
        ],
        2
      )

      expect(stats).toEqual({
        total_students: 2,
        submitted: 0,
        late: 1,
        progress: { submitted: 1, review: 0, resubmitted: 0, ready: 0, returned: 1 },
      })
    })
  })

  // ==========================================================================
  // getAssignmentStatusLabel()
  // ==========================================================================

  describe('getAssignmentStatusLabel', () => {
    it('should return "Not started" for not_started', () => {
      expect(getAssignmentStatusLabel('not_started')).toBe('Not started')
    })

    it('should return "In progress" for in_progress', () => {
      expect(getAssignmentStatusLabel('in_progress')).toBe('In progress')
    })

    it('should return "In progress (late)" for in_progress_late', () => {
      expect(getAssignmentStatusLabel('in_progress_late')).toBe('In progress (late)')
    })

    it('should return "Submitted" for submitted_on_time', () => {
      expect(getAssignmentStatusLabel('submitted_on_time')).toBe('Submitted')
    })

    it('should return "Submitted (late)" for submitted_late', () => {
      expect(getAssignmentStatusLabel('submitted_late')).toBe('Submitted (late)')
    })

    it('should return "Graded" for graded', () => {
      expect(getAssignmentStatusLabel('graded')).toBe('Graded')
    })

    it('should return "Returned" for returned', () => {
      expect(getAssignmentStatusLabel('returned')).toBe('Returned')
    })

    it('should return "Resubmitted" for resubmitted', () => {
      expect(getAssignmentStatusLabel('resubmitted')).toBe('Resubmitted')
    })

    it('should return "Unknown" for invalid status', () => {
      expect(getAssignmentStatusLabel('invalid_status' as any)).toBe('Unknown')
    })
  })

  // ==========================================================================
  // getAssignmentStatusBadgeClass()
  // ==========================================================================

  describe('getAssignmentStatusBadgeClass', () => {
    const rawPaletteUtilityPattern =
      /\b(?:bg|text)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

    it.each([
      ['not_started', 'bg-surface-2', 'text-text-muted'],
      ['in_progress', 'bg-warning-bg', 'text-warning'],
      ['in_progress_late', 'bg-warning-bg', 'text-warning'],
      ['submitted_on_time', 'bg-success-bg', 'text-success'],
      ['submitted_late', 'bg-warning-bg', 'text-warning'],
      ['graded', 'bg-success-bg', 'text-success'],
      ['returned', 'bg-info-bg', 'text-primary'],
      ['resubmitted', 'bg-warning-bg', 'text-warning'],
    ] as const)('returns semantic badge classes for %s', (status, bgClass, textClass) => {
      const classes = getAssignmentStatusBadgeClass(status)

      expect(classes).toContain('inline-flex')
      expect(classes).toContain('rounded-badge')
      expect(classes).toContain('px-2.5')
      expect(classes).toContain('text-xs')
      expect(classes).toContain('font-semibold')
      expect(classes).toContain(bgClass)
      expect(classes).toContain(textClass)
      expect(classes).not.toMatch(rawPaletteUtilityPattern)
    })

    it('defaults invalid statuses to the muted semantic badge', () => {
      const classes = getAssignmentStatusBadgeClass('invalid_status' as any)

      expect(classes).toContain('bg-surface-2')
      expect(classes).toContain('text-text-muted')
      expect(classes).not.toMatch(rawPaletteUtilityPattern)
    })
  })

  // ==========================================================================
  // getAssignmentStatusIconClass()
  // ==========================================================================

  describe('getAssignmentStatusIconClass', () => {
    const rawPaletteUtilityPattern =
      /\btext-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

    it.each([
      ['not_started', 'text-text-muted'],
      ['in_progress', 'text-warning'],
      ['in_progress_late', 'text-warning'],
      ['submitted_on_time', 'text-success'],
      ['submitted_late', 'text-success'],
      ['graded', 'text-success'],
      ['returned', 'text-primary'],
      ['resubmitted', 'text-warning'],
    ] as const)('returns semantic icon class for %s', (status, iconClass) => {
      const classes = getAssignmentStatusIconClass(status)

      expect(classes).toBe(iconClass)
      expect(classes).not.toMatch(rawPaletteUtilityPattern)
    })

    it('defaults invalid statuses to the muted semantic icon class', () => {
      const classes = getAssignmentStatusIconClass('invalid_status' as any)

      expect(classes).toBe('text-text-muted')
      expect(classes).not.toMatch(rawPaletteUtilityPattern)
    })
  })

  describe('assignment rubric helpers', () => {
    it('returns null rubric state for a missing doc', () => {
      expect(getAssignmentRubricState(null)).toBeNull()
      expect(isAssignmentReturnable(null)).toBe(false)
    })

    it('treats a fully blank rubric as returnable', () => {
      const doc = createMockAssignmentDoc({
        score_completion: null,
        score_thinking: null,
        score_workflow: null,
      })

      expect(getAssignmentRubricState(doc)).toBe('blank')
      expect(isAssignmentReturnable(doc)).toBe(true)
    })

    it('treats a fully completed rubric as returnable, including zeroes', () => {
      const doc = createMockAssignmentDoc({
        score_completion: 0,
        score_thinking: 0,
        score_workflow: 0,
      })

      expect(getAssignmentRubricState(doc)).toBe('complete')
      expect(isAssignmentReturnable(doc)).toBe(true)
    })

    it('treats partial rubric drafts as blocked from return', () => {
      const doc = createMockAssignmentDoc({
        score_completion: 8,
        score_thinking: null,
        score_workflow: 6,
      })

      expect(getAssignmentRubricState(doc)).toBe('partial')
      expect(isAssignmentReturnable(doc)).toBe(false)
    })
  })

  describe('assignment return helpers', () => {
    it('does not treat a missing doc as already returned', () => {
      expect(isAssignmentAlreadyReturnedWithoutResubmission(null)).toBe(false)
    })

    it('does not treat work without a return timestamp as already returned', () => {
      expect(isAssignmentAlreadyReturnedWithoutResubmission({
        is_submitted: true,
        submitted_at: '2026-04-20T12:00:00.000Z',
        returned_at: null,
        teacher_cleared_at: null,
      })).toBe(false)
    })

    it('uses the latest full-return timestamp', () => {
      expect(getAssignmentFullReturnAt({
        returned_at: '2026-04-20T12:00:00.000Z',
        teacher_cleared_at: '2026-04-20T13:00:00.000Z',
      })).toBe('2026-04-20T13:00:00.000Z')
    })

    it('treats returned work without a newer submission as already returned', () => {
      expect(isAssignmentAlreadyReturnedWithoutResubmission({
        is_submitted: false,
        submitted_at: '2026-04-20T12:00:00.000Z',
        returned_at: '2026-04-20T13:00:00.000Z',
        teacher_cleared_at: '2026-04-20T13:00:00.000Z',
      })).toBe(true)
    })

    it('does not treat resubmitted work as already returned', () => {
      expect(isAssignmentAlreadyReturnedWithoutResubmission({
        is_submitted: true,
        submitted_at: '2026-04-21T12:00:00.000Z',
        returned_at: '2026-04-20T13:00:00.000Z',
        teacher_cleared_at: '2026-04-20T13:00:00.000Z',
      })).toBe(false)
    })

    it('allows unsubmit before the first teacher return', () => {
      expect(canUnsubmitAssignmentDoc({
        is_submitted: true,
        submitted_at: '2026-04-20T12:00:00.000Z',
        returned_at: null,
        teacher_cleared_at: null,
      })).toBe(true)
    })

    it('allows unsubmit after a student resubmits returned work', () => {
      expect(canUnsubmitAssignmentDoc({
        is_submitted: true,
        submitted_at: '2026-04-21T12:00:00.000Z',
        returned_at: '2026-04-20T13:00:00.000Z',
        teacher_cleared_at: '2026-04-20T13:00:00.000Z',
      })).toBe(true)
    })

    it('blocks unsubmit when the teacher return is newer than the submission', () => {
      expect(canUnsubmitAssignmentDoc({
        is_submitted: true,
        submitted_at: '2026-04-20T12:00:00.000Z',
        returned_at: '2026-04-20T13:00:00.000Z',
        teacher_cleared_at: null,
      })).toBe(false)
    })

    it('blocks unsubmit when returned work has no submission timestamp', () => {
      expect(canUnsubmitAssignmentDoc({
        is_submitted: true,
        submitted_at: null,
        returned_at: '2026-04-20T13:00:00.000Z',
        teacher_cleared_at: null,
      })).toBe(false)
    })
  })

  // ==========================================================================
  // hasDraftSavedGrade()
  // ==========================================================================

  describe('hasDraftSavedGrade', () => {
    it('returns false when doc is null', () => {
      expect(hasDraftSavedGrade(null)).toBe(false)
    })

    it('returns false when no score fields are set', () => {
      const doc = createMockAssignmentDoc({
        graded_at: null,
        score_completion: null,
        score_thinking: null,
        score_workflow: null,
      })

      expect(hasDraftSavedGrade(doc)).toBe(false)
    })

    it('returns true when at least one score field is set and not graded', () => {
      const doc = createMockAssignmentDoc({
        graded_at: null,
        score_completion: 8,
        score_thinking: null,
        score_workflow: null,
      })

      expect(hasDraftSavedGrade(doc)).toBe(true)
    })

    it('treats zero as a saved draft score', () => {
      const doc = createMockAssignmentDoc({
        graded_at: null,
        score_completion: 0,
        score_thinking: null,
        score_workflow: null,
      })

      expect(hasDraftSavedGrade(doc)).toBe(true)
    })

    it('returns false once graded_at is present', () => {
      const doc = createMockAssignmentDoc({
        graded_at: '2026-03-10T14:00:00.000Z',
        score_completion: 8,
        score_thinking: 7,
        score_workflow: 9,
      })

      expect(hasDraftSavedGrade(doc)).toBe(false)
    })
  })

  // ==========================================================================
  // formatDueDate()
  // ==========================================================================

  describe('formatDueDate', () => {
    it('should format date in America/Toronto timezone', () => {
      const formatted = formatDueDate('2024-10-20T23:59:59-04:00')

      // Should include month and day (no year)
      expect(formatted).toMatch(/Oct|October/)
      expect(formatted).toMatch(/20/)
      expect(formatted).not.toMatch(/\b2024\b/)
    })

    it('should include day of week in formatted output', () => {
      const formatted = formatDueDate('2024-10-20T23:59:00-04:00')

      // Should include day of week (Sun)
      expect(formatted).toMatch(/Sun|Mon|Tue|Wed|Thu|Fri|Sat/)
    })

    it('should format dates without time', () => {
      const formatted = formatDueDate('2024-10-21T00:00:00-04:00')

      // Should NOT include time
      expect(formatted).not.toMatch(/\d{1,2}:\d{2}/)
      // Should include month and day (no year)
      expect(formatted).toMatch(/Oct/)
      expect(formatted).toMatch(/21/)
      expect(formatted).not.toMatch(/\b2024\b/)
    })

    it('should format consistently for different dates', () => {
      const formatted1 = formatDueDate('2024-01-15T10:30:00-05:00')
      const formatted2 = formatDueDate('2024-06-15T14:45:00-04:00')

      // Both should have similar format structure
      expect(typeof formatted1).toBe('string')
      expect(typeof formatted2).toBe('string')
      expect(formatted1.length).toBeGreaterThan(0)
      expect(formatted2.length).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // isPastDue()
  // ==========================================================================

  describe('isPastDue', () => {
    it('should return true when due date is in past', () => {
      vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))

      const result = isPastDue('2024-10-20T23:59:59-04:00')

      expect(result).toBe(true)
    })

    it('should return false when due date is in future', () => {
      vi.setSystemTime(new Date('2024-10-15T12:00:00Z'))

      const result = isPastDue('2024-10-20T23:59:59-04:00')

      expect(result).toBe(false)
    })

    it('should return false when due date is exactly now', () => {
      const now = '2024-10-20T23:59:59Z'
      vi.setSystemTime(new Date(now))

      const result = isPastDue(now)

      expect(result).toBe(false)
    })

    it('should handle timezone correctly', () => {
      vi.setSystemTime(new Date('2024-10-21T04:00:00Z')) // Midnight Toronto

      const result = isPastDue('2024-10-20T23:59:59-04:00')

      expect(result).toBe(true)
    })
  })

  // ==========================================================================
  // formatRelativeDueDate()
  // ==========================================================================

  describe('formatRelativeDueDate', () => {
    describe('future dates', () => {
      it('should return "Due in X days" for multiple days', () => {
        vi.setSystemTime(new Date('2024-10-15T12:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toMatch(/Due in \d+ days/)
      })

      it('uses Toronto calendar days even when the next midnight is less than an hour away', () => {
        vi.setSystemTime(new Date('2026-10-05T13:00:00Z'))
        expect(formatRelativeDueDate('2026-10-06T03:59:00Z')).toBe('Due in 15 hours')
        vi.setSystemTime(new Date('2026-10-06T03:59:00Z'))
        expect(formatRelativeDueDate('2026-10-06T04:01:00Z')).toBe('Due tomorrow')
      })

      it('should return "Due tomorrow" for next day', () => {
        vi.setSystemTime(new Date('2024-10-19T12:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toBe('Due tomorrow')
      })

      it('should return "Due in X hours" for same day', () => {
        vi.setSystemTime(new Date('2024-10-20T10:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T14:00:00Z')

        expect(result).toMatch(/Due in \d+ hours/)
      })

      it('should return "Due in 1 hour" for singular hour', () => {
        vi.setSystemTime(new Date('2024-10-20T12:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T13:00:00Z')

        expect(result).toBe('Due in 1 hour')
      })

      it('should return "Due in X minutes" for minutes', () => {
        vi.setSystemTime(new Date('2024-10-20T11:50:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toMatch(/Due in \d+ minutes/)
      })

      it('should return "Due now" for immediate', () => {
        vi.setSystemTime(new Date('2024-10-20T12:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:30Z')

        expect(result).toBe('Due now')
      })
    })

    describe('past dates', () => {
      it('should return "X days overdue" for past multiple days', () => {
        vi.setSystemTime(new Date('2024-10-25T12:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toMatch(/\d+ days overdue/)
      })

      it('should return "1 day overdue" for singular day past', () => {
        vi.setSystemTime(new Date('2024-10-21T12:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toBe('1 day overdue')
      })

      it('should return "X hours overdue" for hours past', () => {
        vi.setSystemTime(new Date('2024-10-20T14:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T10:00:00Z')

        expect(result).toMatch(/\d+ hours overdue/)
      })

      it('should return "1 hour overdue" for singular hour past', () => {
        vi.setSystemTime(new Date('2024-10-20T13:00:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toBe('1 hour overdue')
      })

      it('should return "X minutes overdue" for minutes past', () => {
        vi.setSystemTime(new Date('2024-10-20T12:10:00Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toMatch(/\d+ minutes overdue/)
      })

      it('should return "Just passed" for immediate past', () => {
        vi.setSystemTime(new Date('2024-10-20T12:00:30Z'))

        const result = formatRelativeDueDate('2024-10-20T12:00:00Z')

        expect(result).toBe('Just passed')
      })
    })
  })

  // ==========================================================================
  // formatAssignmentTiming()
  // ==========================================================================

  describe('formatAssignmentTiming', () => {
    it('keeps counting relative due time for unsubmitted work', () => {
      vi.setSystemTime(new Date('2024-10-25T12:00:00Z'))
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: null,
      })

      const result = formatAssignmentTiming('2024-10-20T12:00:00Z', doc)

      expect(result).toBe('5 days overdue')
    })

    it('freezes submitted on-time work instead of counting overdue days', () => {
      vi.setSystemTime(new Date('2024-10-25T12:00:00Z'))
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-18T12:00:00Z',
      })

      const result = formatAssignmentTiming('2024-10-20T12:00:00Z', doc)

      expect(result).toBe('Submitted on time')
    })

    it('freezes submitted late work at the submission timestamp', () => {
      vi.setSystemTime(new Date('2024-10-25T12:00:00Z'))
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-21T12:00:00Z',
      })

      const result = formatAssignmentTiming('2024-10-20T12:00:00Z', doc)

      expect(result).toBe('Submitted 1 day late')
    })

    it('freezes returned late work at the original submission timestamp', () => {
      vi.setSystemTime(new Date('2024-10-25T12:00:00Z'))
      const doc = createMockAssignmentDoc({
        is_submitted: false,
        submitted_at: '2024-10-21T12:00:00Z',
        returned_at: '2024-10-22T12:00:00Z',
      })

      const result = formatAssignmentTiming('2024-10-20T12:00:00Z', doc)

      expect(result).toBe('Submitted 1 day late')
    })

    it('shows multiple days late for older late submissions', () => {
      vi.setSystemTime(new Date('2024-10-25T12:00:00Z'))
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-23T12:00:00Z',
      })

      const result = formatAssignmentTiming('2024-10-20T12:00:00Z', doc)

      expect(result).toBe('Submitted 3 days late')
    })

    it('shows singular and plural hour late durations', () => {
      const oneHourLate = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-20T13:00:00Z',
      })
      const twoHoursLate = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-20T14:00:00Z',
      })

      expect(formatAssignmentTiming('2024-10-20T12:00:00Z', oneHourLate)).toBe('Submitted 1 hour late')
      expect(formatAssignmentTiming('2024-10-20T12:00:00Z', twoHoursLate)).toBe('Submitted 2 hours late')
    })

    it('shows minute and immediate late durations', () => {
      const minutesLate = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-20T12:02:00Z',
      })
      const justAfterDue = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: '2024-10-20T12:00:30Z',
      })

      expect(formatAssignmentTiming('2024-10-20T12:00:00Z', minutesLate)).toBe('Submitted 2 minutes late')
      expect(formatAssignmentTiming('2024-10-20T12:00:00Z', justAfterDue)).toBe('Submitted just after due')
    })

    it('handles submitted docs that are missing submitted_at', () => {
      vi.setSystemTime(new Date('2024-10-25T12:00:00Z'))
      const doc = createMockAssignmentDoc({
        is_submitted: true,
        submitted_at: null,
      })

      const result = formatAssignmentTiming('2024-10-20T12:00:00Z', doc)

      expect(result).toBe('Submitted')
    })
  })

  // ==========================================================================
  // sanitizeDocForStudent()
  // ==========================================================================

  describe('sanitizeDocForStudent', () => {
    it('should preserve returned grade fields while stripping draft-only fields', () => {
      const doc = createMockAssignmentDoc({
        score_completion: 8,
        score_thinking: 7,
        score_workflow: 9,
        feedback: 'Good work',
        teacher_feedback_draft: 'Do not show this draft',
        teacher_feedback_draft_updated_at: '2024-10-21T11:00:00Z',
        ai_feedback_suggestion: 'Suggested feedback',
        ai_feedback_suggested_at: '2024-10-21T11:30:00Z',
        ai_feedback_model: 'gpt-5-nano',
        graded_at: '2024-10-21T10:00:00Z',
        graded_by: 'teacher',
        returned_at: '2024-10-21T14:00:00Z',
      })

      const result = sanitizeDocForStudent(doc)

      expect(result.score_completion).toBe(8)
      expect(result.score_thinking).toBe(7)
      expect(result.score_workflow).toBe(9)
      expect(result.feedback).toBe('Good work')
      expect(result.graded_at).toBe('2024-10-21T10:00:00Z')
      expect(result.graded_by).toBe('teacher')
      expect(result.returned_at).toBe('2024-10-21T14:00:00Z')
      expect(result.teacher_feedback_draft).toBeNull()
      expect(result.teacher_feedback_draft_updated_at).toBeNull()
      expect(result.ai_feedback_suggestion).toBeNull()
      expect(result.ai_feedback_suggested_at).toBeNull()
      expect(result.ai_feedback_model).toBeNull()
    })

    it('should strip all grade fields when returned_at is null', () => {
      const doc = createMockAssignmentDoc({
        score_completion: 8,
        score_thinking: 7,
        score_workflow: 9,
        feedback: 'Good work',
        graded_at: '2024-10-21T10:00:00Z',
        graded_by: 'teacher',
        returned_at: null,
      })

      const result = sanitizeDocForStudent(doc)

      expect(result.score_completion).toBeNull()
      expect(result.score_thinking).toBeNull()
      expect(result.score_workflow).toBeNull()
      expect(result.feedback).toBeNull()
      expect(result.graded_at).toBeNull()
      expect(result.graded_by).toBeNull()
      expect(result.returned_at).toBeNull()
    })

    it('should preserve non-grade fields when stripping', () => {
      const doc = createMockAssignmentDoc({
        id: 'doc-42',
        is_submitted: true,
        submitted_at: '2024-10-18T20:00:00Z',
        score_completion: 8,
        graded_at: '2024-10-21T10:00:00Z',
        returned_at: null,
      })

      const result = sanitizeDocForStudent(doc)

      expect(result.id).toBe('doc-42')
      expect(result.is_submitted).toBe(true)
      expect(result.submitted_at).toBe('2024-10-18T20:00:00Z')
      expect(result.score_completion).toBeNull()
    })

    it('should not mutate the original doc', () => {
      const doc = createMockAssignmentDoc({
        score_completion: 8,
        graded_at: '2024-10-21T10:00:00Z',
        returned_at: null,
      })

      sanitizeDocForStudent(doc)

      // Original should still have grades
      expect(doc.score_completion).toBe(8)
      expect(doc.graded_at).toBe('2024-10-21T10:00:00Z')
    })

    it('should handle doc with no grade fields set (all null)', () => {
      const doc = createMockAssignmentDoc()

      const result = sanitizeDocForStudent(doc)

      // All grade fields already null — should still be null
      expect(result.score_completion).toBeNull()
      expect(result.graded_at).toBeNull()
      expect(result.returned_at).toBeNull()
    })

    it('should preserve feedback when feedback_returned_at is set before returned_at', () => {
      const doc = createMockAssignmentDoc({
        score_completion: 8,
        score_thinking: 7,
        score_workflow: 9,
        feedback: 'Keep this visible to the student',
        feedback_returned_at: '2024-10-21T12:00:00Z',
        graded_at: '2024-10-21T10:00:00Z',
        returned_at: null,
      })

      const result = sanitizeDocForStudent(doc)

      expect(result.score_completion).toBeNull()
      expect(result.score_thinking).toBeNull()
      expect(result.score_workflow).toBeNull()
      expect(result.feedback).toBe('Keep this visible to the student')
      expect(result.feedback_returned_at).toBe('2024-10-21T12:00:00Z')
    })

    it('should handle falsy doc gracefully', () => {
      const result = sanitizeDocForStudent(null as any)
      expect(result).toBeNull()
    })
  })
})
