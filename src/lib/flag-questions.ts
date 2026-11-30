/**
 * Utilities for managing flagged questions during test taking.
 * Flagged questions are stored client-side in localStorage, keyed by authenticated student and test.
 */

/**
 * Get the localStorage key for a test's flagged questions
 */
export interface FlaggedQuestionsScope {
  studentId: string
  testId: string
}

export function getFlaggedQuestionsKey({ studentId, testId }: FlaggedQuestionsScope): string {
  return `pika:flagged-questions:v2:${encodeURIComponent(studentId)}:${encodeURIComponent(testId)}`
}

/**
 * Get the array of flagged question IDs for a test
 */
export function getFlaggedQuestions(scope: FlaggedQuestionsScope): string[] {
  if (typeof window === 'undefined') return []
  try {
    const stored = localStorage.getItem(getFlaggedQuestionsKey(scope))
    const ids: unknown = stored ? JSON.parse(stored) : []
    return Array.isArray(ids) && ids.every(id => typeof id === 'string') ? ids : []
  } catch (error) {
    console.error('Error reading flagged questions from localStorage:', error)
    return []
  }
}

/**
 * Check if a specific question is flagged
 */
export function isQuestionFlagged(scope: FlaggedQuestionsScope, questionId: string): boolean {
  return getFlaggedQuestions(scope).includes(questionId)
}

/**
 * Toggle the flagged state of a question
 */
export function toggleFlaggedQuestion(scope: FlaggedQuestionsScope, questionId: string): boolean {
  const flagged = getFlaggedQuestions(scope)
  const index = flagged.indexOf(questionId)

  let updated: string[]
  if (index >= 0) {
    // Question is flagged, remove it
    updated = flagged.filter((id) => id !== questionId)
  } else {
    // Question is not flagged, add it
    updated = [...flagged, questionId]
  }

  try {
    if (updated.length === 0) {
      localStorage.removeItem(getFlaggedQuestionsKey(scope))
    } else {
      localStorage.setItem(getFlaggedQuestionsKey(scope), JSON.stringify(updated))
    }
    return !flagged.includes(questionId) // Return new flagged state
  } catch (error) {
    console.error('Error updating flagged questions in localStorage:', error)
    return flagged.includes(questionId)
  }
}

/**
 * Clear all flagged questions for a test
 */
export function clearFlaggedQuestions(scope: FlaggedQuestionsScope): void {
  try {
    localStorage.removeItem(getFlaggedQuestionsKey(scope))
  } catch (error) {
    console.error('Error clearing flagged questions from localStorage:', error)
  }
}

/**
 * Get the next flagged question ID after the current one
 * Returns undefined if no flagged questions or no next question found
 */
export function getNextFlaggedQuestion(
  scope: FlaggedQuestionsScope,
  currentQuestionId: string | null
): string | undefined {
  const flagged = getFlaggedQuestions(scope)
  if (flagged.length === 0) return undefined

  if (!currentQuestionId) {
    // No current question, return first flagged
    return flagged[0]
  }

  // Find current question in flagged list
  const currentIndex = flagged.indexOf(currentQuestionId)
  if (currentIndex === -1) {
    // Current question is not flagged, return first flagged
    return flagged[0]
  }

  // Return next flagged, or wrap around to first
  return flagged[(currentIndex + 1) % flagged.length]
}
