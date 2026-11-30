export const EXPECTED_DAILY_LOG_STUDENT_HEADER = 'x-pika-expected-student-id'
export const DAILY_LOG_ACCOUNT_CHANGED = 'Your signed-in account changed. Please log in again before continuing.'

export function isDailyLogAccessDenied(status: number) {
  return status === 401 || status === 403 || status === 404
}
