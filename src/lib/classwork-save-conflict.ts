// Lock contention is safe to retry. An obsolete revision can never win by retrying.
export const classworkBusyMessage = 'Classwork is busy. Try again.'

export function isClassworkSaveConflict(status: number, message?: string) {
  return status === 409 && message !== classworkBusyMessage
}
