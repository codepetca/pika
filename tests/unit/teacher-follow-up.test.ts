import { describe, expect, it } from 'vitest';
import { groupFollowUpStudents, isBelowFollowUpThreshold, selectNotRecentlyContacted } from '@/lib/teacher-follow-up';
import type { FollowUpEnrollment } from '@/lib/teacher-follow-up';

const enrollment = (overrides: Partial<FollowUpEnrollment>): FollowUpEnrollment => ({
  enrollmentId: 'enrollment-a', classroomId: 'class-a', studentId: 'student-a',
  reasons: ['missing'], lastContactAt: null, ...overrides,
});

describe('follow-up presentation helpers', () => {
  it('uses the strict grade boundary and rejects unknown grades', () => {
    expect(isBelowFollowUpThreshold(59.99)).toBe(true);
    for (const value of [60, 100, null, NaN, Infinity, -Infinity]) {
      expect(isBelowFollowUpThreshold(value)).toBe(false);
    }
  });

  it('groups a student once without widening a filtered selection', () => {
    const rows = [enrollment({}), enrollment({ enrollmentId: 'enrollment-b', classroomId: 'class-b', reasons: ['missed'] })];
    expect(groupFollowUpStudents([...rows, rows[0]], null, null)[0].enrollments).toHaveLength(2);
    const filtered = groupFollowUpStudents(rows, null, 'missing');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].enrollments.map((row) => row.classroomId)).toEqual(['class-a']);
    expect(groupFollowUpStudents(rows, 'class-b', 'missing')).toEqual([]);
  });

  it('excludes recent, invalid and future contact dates only in the matching scope', () => {
    const rows = [enrollment({}), enrollment({ enrollmentId: 'enrollment-b', classroomId: 'class-b', lastContactAt: '2026-12-27T00:00:00Z' })];
    const now = Date.parse('2026-12-28T00:00:00Z');
    expect(selectNotRecentlyContacted(groupFollowUpStudents(rows, null, null), now)).toEqual([]);
    expect(selectNotRecentlyContacted(groupFollowUpStudents(rows, 'class-a', null), now)).toEqual(['student-a']);
    for (const date of ['invalid', '2027-01-01T00:00:00Z']) {
      expect(selectNotRecentlyContacted(groupFollowUpStudents([enrollment({ lastContactAt: date })], null, null), now)).toEqual([]);
    }
  });
});
