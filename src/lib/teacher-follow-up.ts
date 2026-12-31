/** Pure presentation helpers. The server must independently authorize every target. */
export type FollowUpReason = 'missing' | 'missed' | 'below60';

export interface FollowUpEnrollment {
  enrollmentId: string;
  classroomId: string;
  studentId: string;
  reasons: FollowUpReason[];
  lastContactAt: string | null;
}

export interface FollowUpStudent {
  studentId: string;
  enrollments: FollowUpEnrollment[];
  reasons: FollowUpReason[];
}

/** A null or non-finite grade is unknown, never a failing grade. */
export function isBelowFollowUpThreshold(grade: number | null): boolean {
  return grade !== null && Number.isFinite(grade) && grade < 60;
}

/** Filter enrollments before grouping so a matching student cannot widen scope. */
export function groupFollowUpStudents(
  enrollments: FollowUpEnrollment[],
  classroomId: string | null,
  reason: FollowUpReason | null,
): FollowUpStudent[] {
  const students = new Map<string, FollowUpStudent>();
  const seen = new Set<string>();
  for (const enrollment of enrollments) {
    if (classroomId && enrollment.classroomId !== classroomId) continue;
    if (!enrollment.reasons.length || (reason && !enrollment.reasons.includes(reason))) continue;
    if (seen.has(enrollment.enrollmentId)) continue;
    seen.add(enrollment.enrollmentId);
    let student = students.get(enrollment.studentId);
    if (!student) {
      student = { studentId: enrollment.studentId, enrollments: [], reasons: [] };
      students.set(enrollment.studentId, student);
    }
    student.enrollments.push(enrollment);
    for (const item of enrollment.reasons) {
      if (!student.reasons.includes(item)) student.reasons.push(item);
    }
  }
  return [...students.values()];
}

/** Exclude a student if any matching enrollment was contacted in the last seven days. */
export function selectNotRecentlyContacted(students: FollowUpStudent[], now: number): string[] {
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  return students.filter((student) => student.enrollments.every(({ lastContactAt }) => {
    if (!lastContactAt) return true;
    const timestamp = Date.parse(lastContactAt);
    // Invalid or future timestamps cannot establish eligibility for a bulk action.
    return Number.isFinite(timestamp) && timestamp < cutoff;
  })).map(({ studentId }) => studentId);
}

/**
 * Count distinct reasons in the filtered enrollments, never the number of assignments.
 * Preserve the existing contact/name order for ties and the underlying recipient order.
 */
export function followUpSections(students: FollowUpStudent[], now: number) {
  const eligible = selectNotRecentlyContacted(students, now);
  const included = new Set(eligible);
  const multiple: FollowUpStudent[] = [];
  const single: FollowUpStudent[] = [];
  const recent: FollowUpStudent[] = [];
  for (const student of students) {
    if (!included.has(student.studentId)) recent.push(student);
    else if (student.reasons.length > 1) multiple.push(student);
    else single.push(student);
  }
  multiple.sort((a, b) => b.reasons.length - a.reasons.length);
  return { eligible, multiple, single, recent };
}

/** Launcher data contains counts and draft metadata only. */
export interface FollowUpSummary {
  count: number
  hasMoreDrafts?: boolean
  drafts: Array<{ id: string; revision: string; updatedAt: string; stale: boolean }>
}
export interface FollowUpDetails {
  classrooms: Array<{ id: string; title: string }>
  enrollments: Array<{
    enrollmentId: string; classroomId: string; studentId: string
    firstName: string | null; lastName: string | null; reasons: FollowUpReason[]
    finalPercent: number | null; guardianAvailable: boolean
    missing: Array<{ id: string; title: string; due_at: string }>
    missed: Array<{ id: string; title: string }>
    lastContact: { contacted_at: string; audience: 'student' | 'guardian' } | null
  }>
}
export interface FollowUpPrepared {
  targets: Array<{ enrollmentId: string; binding: string }>
  addresses: string[]
}
