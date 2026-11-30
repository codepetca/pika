import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  getFlaggedQuestions,
  getFlaggedQuestionsKey,
  isQuestionFlagged,
  toggleFlaggedQuestion,
  clearFlaggedQuestions,
  getNextFlaggedQuestion,
} from '@/lib/flag-questions'

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value
    },
    removeItem: (key: string) => {
      delete store[key]
    },
    clear: () => {
      store = {}
    },
  }
})()

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
})

describe('flag-questions utilities', () => {
  const scope = { studentId: 'student-1', testId: 'test-123' }
  const otherTest = { ...scope, testId: 'other-test' }
  const questionId1 = 'q-1'
  const questionId2 = 'q-2'
  const questionId3 = 'q-3'

  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  describe('getFlaggedQuestions', () => {
    it('returns empty array when no questions are flagged', () => {
      expect(getFlaggedQuestions(scope)).toEqual([])
    })

    it('returns array of flagged question IDs', () => {
      toggleFlaggedQuestion(scope, questionId1)
      toggleFlaggedQuestion(scope, questionId2)
      expect(getFlaggedQuestions(scope)).toEqual([questionId1, questionId2])
    })

    it('returns empty array for different test ID', () => {
      toggleFlaggedQuestion(scope, questionId1)
      expect(getFlaggedQuestions(otherTest)).toEqual([])
    })
  })

  describe('isQuestionFlagged', () => {
    it('returns false for unflagged question', () => {
      expect(isQuestionFlagged(scope, questionId1)).toBe(false)
    })

    it('returns true for flagged question', () => {
      toggleFlaggedQuestion(scope, questionId1)
      expect(isQuestionFlagged(scope, questionId1)).toBe(true)
    })
  })

  describe('toggleFlaggedQuestion', () => {
    it('flags a question', () => {
      const result = toggleFlaggedQuestion(scope, questionId1)
      expect(result).toBe(true)
      expect(isQuestionFlagged(scope, questionId1)).toBe(true)
    })

    it('unflag a question', () => {
      toggleFlaggedQuestion(scope, questionId1)
      const result = toggleFlaggedQuestion(scope, questionId1)
      expect(result).toBe(false)
      expect(isQuestionFlagged(scope, questionId1)).toBe(false)
    })

    it('maintains order of multiple flagged questions', () => {
      toggleFlaggedQuestion(scope, questionId1)
      toggleFlaggedQuestion(scope, questionId2)
      toggleFlaggedQuestion(scope, questionId3)
      expect(getFlaggedQuestions(scope)).toEqual([questionId1, questionId2, questionId3])
    })

    it('preserves other questions when unflagging one', () => {
      toggleFlaggedQuestion(scope, questionId1)
      toggleFlaggedQuestion(scope, questionId2)
      toggleFlaggedQuestion(scope, questionId3)
      toggleFlaggedQuestion(scope, questionId2)
      expect(getFlaggedQuestions(scope)).toEqual([questionId1, questionId3])
    })
  })

  describe('clearFlaggedQuestions', () => {
    it('removes all flagged questions for a test', () => {
      toggleFlaggedQuestion(scope, questionId1)
      toggleFlaggedQuestion(scope, questionId2)
      clearFlaggedQuestions(scope)
      expect(getFlaggedQuestions(scope)).toEqual([])
    })

    it('does not affect other test IDs', () => {
      toggleFlaggedQuestion(scope, questionId1)
      toggleFlaggedQuestion(otherTest, questionId1)
      clearFlaggedQuestions(scope)
      expect(getFlaggedQuestions(otherTest)).toEqual([questionId1])
    })

    it('clears only the learner scope and ignores older ownerless storage', () => {
      const otherStudent = { ...scope, studentId: 'student-2' }
      localStorage.setItem(`pika:flagged-questions:${scope.testId}`, JSON.stringify([questionId3]))
      expect(getFlaggedQuestions(scope)).toEqual([])
      toggleFlaggedQuestion(scope, questionId1)
      toggleFlaggedQuestion(otherStudent, questionId2)
      expect(getFlaggedQuestionsKey(scope)).not.toBe(getFlaggedQuestionsKey(otherStudent))
      clearFlaggedQuestions(scope)
      expect(getFlaggedQuestions(otherStudent)).toEqual([questionId2])
      expect(getFlaggedQuestions(scope)).toEqual([])
    })
  })

  describe('getNextFlaggedQuestion', () => {
    beforeEach(() => {
      toggleFlaggedQuestion(scope, questionId1)
      toggleFlaggedQuestion(scope, questionId2)
      toggleFlaggedQuestion(scope, questionId3)
    })

    it('returns first flagged question if no current question', () => {
      expect(getNextFlaggedQuestion(scope, null)).toBe(questionId1)
    })

    it('returns next flagged question', () => {
      expect(getNextFlaggedQuestion(scope, questionId1)).toBe(questionId2)
    })

    it('wraps around to first question', () => {
      expect(getNextFlaggedQuestion(scope, questionId3)).toBe(questionId1)
    })

    it('returns first flagged if current is not flagged', () => {
      expect(getNextFlaggedQuestion(scope, 'q-not-flagged')).toBe(questionId1)
    })

    it('returns undefined if no flagged questions', () => {
      clearFlaggedQuestions(scope)
      expect(getNextFlaggedQuestion(scope, null)).toBeUndefined()
    })
  })
})
