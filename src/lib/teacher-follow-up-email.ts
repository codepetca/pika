import { formatInTimeZone } from 'date-fns-tz'
import type { FollowUpDetails } from '@/lib/teacher-follow-up'
import type { FollowUpDraftPayload } from '@/lib/validations/teacher-follow-up'

export const followUpName = (row: FollowUpDetails['enrollments'][number]) =>
  [row.firstName, row.lastName].filter(Boolean).join(' ') || 'Student'

export function followUpDate(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? formatInTimeZone(date, 'America/Toronto', 'MMM d, yyyy') : 'Date unavailable'
}

export function emailTemplate(selection: FollowUpDraftPayload['selection'], personalized: boolean) {
  const greeting = personalized && selection.audience === 'guardian' ? 'Hello,' : 'Hi,'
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
