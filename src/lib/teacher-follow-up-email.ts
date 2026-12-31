import { formatInTimeZone } from 'date-fns-tz'
import type { FollowUpDetails } from '@/lib/teacher-follow-up'
import type { FollowUpDraftPayload } from '@/lib/validations/teacher-follow-up'

export const followUpName = (row: FollowUpDetails['enrollments'][number]) =>
  [row.firstName, row.lastName].filter(Boolean).join(' ') || 'Student'

export function followUpDate(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? formatInTimeZone(date, 'America/Toronto', 'MMM d, yyyy') : 'Date unavailable'
}

export function followUpDateTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? formatInTimeZone(date, 'America/Toronto', 'MMM d, yyyy, h:mm a')
    : 'Date unavailable'
}

// Across classrooms the same student may still be included through another enrollment.
export function removedRecipientNotice(count: number, classroomId: string | null, stale?: boolean) {
  if (!count) return stale ? 'Some recipients no longer match this list.' : ''
  const item = classroomId ? 'student' : 'classroom selection'
  return count === 1 ? `1 ${item} no longer matches this list.` : `${count} ${item}s no longer match this list.`
}

export function emailTemplate(selection: FollowUpDraftPayload['selection'], personalized: boolean) {
  if (selection.audience === 'guardian') {
    const topic = selection.reason === 'missing' ? 'missing work'
      : selection.reason === 'missed' ? 'a missed test' : 'progress in class'
    return {
      subject: `Your child's ${topic}`,
      body: `Hello,\n\nI’m checking in about your child's ${topic}. Please let me know a good time to talk.\n\nThank you!`,
    }
  }
  const greeting = 'Hi,'
  void personalized
  const topic = selection.reason === 'missing' ? 'missing work' : selection.reason === 'missed' ? 'missed tests' : selection.reason === 'below60' ? 'progress' : 'schoolwork'
  const content = selection.reason === 'missed'
    ? 'Please check Tests in Pika and ask me about a make-up.'
    : selection.reason === 'below60'
      ? 'I would like to discuss your progress. Please let me know a good time to talk.'
      : selection.reason === 'missing'
        ? 'Please check Classwork in Pika for missing work. Let me know if you need help or more time.'
        : 'Please check Pika and let me know if you would like to talk about your schoolwork.'
  return { subject: `${topic[0].toUpperCase()}${topic.slice(1)} reminder`, body: `${greeting}\n\n${content}\n\nThank you!` }
}
