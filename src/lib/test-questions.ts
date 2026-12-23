import { MAX_TEST_OPTIONS } from '@/lib/tests'
import { DEFAULT_OPEN_RESPONSE_MAX_CHARS } from '@/lib/test-attempts'
import type { TestQuestionType } from '@/types'

export const DEFAULT_MULTIPLE_CHOICE_POINTS = 1
export const DEFAULT_OPEN_RESPONSE_POINTS = 5

type TestQuestionValidationOptions = {
  allowEmptyQuestionText?: boolean
}

export type TestQuestionDraft = {
  question_type: TestQuestionType
  question_text: string
  options: string[]
  correct_option: number | null
  answer_key: string | null
  sample_solution: string | null
  points: number
  response_max_chars: number
  response_monospace: boolean
}

type ValidationResult =
  | { valid: true; value: TestQuestionDraft }
  | { valid: false; error: string }

function normalizeQuestionType(input: unknown): TestQuestionType {
  return input === 'open_response' ? 'open_response' : 'multiple_choice'
}

function normalizePoints(input: unknown, fallback: number): number | null {
  if (input === undefined || input === null || input === '') return fallback
  const parsed = Number(input)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return Math.round(parsed * 100) / 100
}

function normalizeResponseMaxChars(input: unknown, fallback = DEFAULT_OPEN_RESPONSE_MAX_CHARS): number | null {
  if (input === undefined || input === null || input === '') return fallback
  const parsed = Number(input)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20000) return null
  return parsed
}

function normalizeQuestionText(input: unknown, allowEmpty = false): string | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (trimmed) return trimmed
  return allowEmpty ? '' : null
}

function normalizeResponseMonospace(input: unknown, fallback = false): boolean {
  if (typeof input === 'boolean') return input
  return fallback
}

function normalizeAnswerKey(input: unknown, fallback: string | null = null): string | null {
  if (input === undefined) return fallback
  if (input === null) return null
  if (typeof input !== 'string') return null

  const trimmed = input.trim()
  if (!trimmed) return null
  if (trimmed.length > 20000) return null
  return trimmed
}

function normalizeSampleSolution(input: unknown, fallback: string | null = null): string | null {
  if (input === undefined) return fallback
  if (input === null) return null
  if (typeof input !== 'string') return null

  const trimmed = input.trim()
  if (!trimmed) return null
  if (trimmed.length > 20000) return null
  return trimmed
}

function normalizeOptions(input: unknown): string[] | null {
  if (!Array.isArray(input)) return null
  const options = input
    .map((option) => (typeof option === 'string' ? option.trim() : ''))
    .filter((option) => option.length > 0)

  if (options.length !== input.length) return null
  return options
}

export function defaultPointsForQuestionType(questionType: TestQuestionType): number {
  return questionType === 'open_response'
    ? DEFAULT_OPEN_RESPONSE_POINTS
    : DEFAULT_MULTIPLE_CHOICE_POINTS
}

export function validateTestQuestionCreate(
  input: Record<string, unknown>,
  options: TestQuestionValidationOptions = {}
): ValidationResult {
  const allowEmptyQuestionText = options.allowEmptyQuestionText === true
  const questionType = normalizeQuestionType(input.question_type)
  const questionText = normalizeQuestionText(input.question_text, allowEmptyQuestionText)
  if (questionText === null) {
    return { valid: false, error: 'Question text is required' }
  }

  const points = normalizePoints(input.points, defaultPointsForQuestionType(questionType))
  if (points === null) {
    return { valid: false, error: 'Points must be greater than 0' }
  }

  const responseMaxChars = normalizeResponseMaxChars(input.response_max_chars)
  if (responseMaxChars === null) {
    return { valid: false, error: 'response_max_chars must be an integer between 1 and 20000' }
  }

  if (questionType === 'open_response') {
    const responseMonospace = normalizeResponseMonospace(input.response_monospace, false)
    const answerKey = normalizeAnswerKey(input.answer_key, null)
    const sampleSolution = normalizeSampleSolution(input.sample_solution, null)
    if (input.answer_key !== undefined && input.answer_key !== null && answerKey === null) {
      return { valid: false, error: 'answer_key must be a non-empty string up to 20000 characters' }
    }
    if (input.sample_solution !== undefined && input.sample_solution !== null && sampleSolution === null) {
      return { valid: false, error: 'sample_solution must be a non-empty string up to 20000 characters' }
    }
    return {
      valid: true,
      value: {
        question_type: 'open_response',
        question_text: questionText,
        options: [],
        correct_option: null,
        answer_key: answerKey,
        sample_solution: sampleSolution,
        points,
        response_max_chars: responseMaxChars,
        response_monospace: responseMonospace,
      },
    }
  }

  const normalizedOptions = normalizeOptions(input.options)
  if (!normalizedOptions) {
    return { valid: false, error: 'Options must be an array of non-empty strings' }
  }
  if (normalizedOptions.length < 2) {
    return { valid: false, error: 'At least 2 options are required' }
  }
  if (normalizedOptions.length > MAX_TEST_OPTIONS) {
    return { valid: false, error: `Maximum ${MAX_TEST_OPTIONS} options allowed` }
  }

  const rawCorrectOption = input.correct_option
  if (!Number.isInteger(rawCorrectOption)) {
    return { valid: false, error: 'correct_option is required for multiple-choice questions' }
  }
  const correctOption = Number(rawCorrectOption)
  if (correctOption < 0 || correctOption >= normalizedOptions.length) {
    return { valid: false, error: 'correct_option is out of range' }
  }

  return {
    valid: true,
    value: {
      question_type: 'multiple_choice',
      question_text: questionText,
      options: normalizedOptions,
      correct_option: correctOption,
      answer_key: null,
      sample_solution: null,
      points,
      response_max_chars: responseMaxChars,
      response_monospace: false,
    },
  }
}

export function validateTestQuestionUpdate(
  input: Record<string, unknown>,
  current: TestQuestionDraft,
  options: TestQuestionValidationOptions = {}
): ValidationResult {
  const allowEmptyQuestionText = options.allowEmptyQuestionText === true
  if (input.question_type !== undefined) {
    const requestedType = normalizeQuestionType(input.question_type)
    if (requestedType !== current.question_type) {
      return { valid: false, error: 'Question type cannot be changed after creation' }
    }
  }

  const nextType = current.question_type
  const nextText = normalizeQuestionText(
    input.question_text ?? current.question_text,
    allowEmptyQuestionText
  )
  if (nextText === null) {
    return { valid: false, error: 'Question text cannot be empty' }
  }

  const nextPoints = normalizePoints(input.points, current.points)
  if (nextPoints === null) {
    return { valid: false, error: 'Points must be greater than 0' }
  }

  const nextMaxChars = normalizeResponseMaxChars(input.response_max_chars, current.response_max_chars)
  if (nextMaxChars === null) {
    return { valid: false, error: 'response_max_chars must be an integer between 1 and 20000' }
  }

  if (nextType === 'open_response') {
    const nextMonospace = normalizeResponseMonospace(
      input.response_monospace,
      current.response_monospace
    )
    const nextAnswerKey = normalizeAnswerKey(input.answer_key, current.answer_key)
    const nextSampleSolution = normalizeSampleSolution(input.sample_solution, current.sample_solution)
    if (input.answer_key !== undefined && input.answer_key !== null && nextAnswerKey === null) {
      return { valid: false, error: 'answer_key must be a non-empty string up to 20000 characters' }
    }
    if (input.sample_solution !== undefined && input.sample_solution !== null && nextSampleSolution === null) {
      return { valid: false, error: 'sample_solution must be a non-empty string up to 20000 characters' }
    }
    return {
      valid: true,
      value: {
        question_type: 'open_response',
        question_text: nextText,
        options: [],
        correct_option: null,
        answer_key: nextAnswerKey,
        sample_solution: nextSampleSolution,
        points: nextPoints,
        response_max_chars: nextMaxChars,
        response_monospace: nextMonospace,
      },
    }
  }

  let nextOptions = current.options
  if (input.options !== undefined) {
    const normalized = normalizeOptions(input.options)
    if (!normalized) {
      return { valid: false, error: 'Options must be an array of non-empty strings' }
    }
    nextOptions = normalized
  }

  if (nextOptions.length < 2) {
    return { valid: false, error: 'At least 2 options are required' }
  }
  if (nextOptions.length > MAX_TEST_OPTIONS) {
    return { valid: false, error: `Maximum ${MAX_TEST_OPTIONS} options allowed` }
  }

  const currentCorrectOption =
    typeof current.correct_option === 'number' && Number.isInteger(current.correct_option)
      ? current.correct_option
      : 0
  const correctOptionCandidate = input.correct_option ?? currentCorrectOption
  if (!Number.isInteger(correctOptionCandidate)) {
    return { valid: false, error: 'correct_option must be an integer' }
  }
  const nextCorrectOption = Number(correctOptionCandidate)
  if (nextCorrectOption < 0 || nextCorrectOption >= nextOptions.length) {
    return { valid: false, error: 'correct_option is out of range' }
  }

  return {
    valid: true,
    value: {
      question_type: 'multiple_choice',
      question_text: nextText,
      options: nextOptions,
      correct_option: nextCorrectOption,
      answer_key: null,
      sample_solution: null,
      points: nextPoints,
      response_max_chars: nextMaxChars,
      response_monospace: false,
    },
  }
}

export function isOpenResponseQuestion(question: { question_type?: TestQuestionType | null }): boolean {
  return question.question_type === 'open_response'
}

export function summarizeQuestionPrompt(questionText: string | null | undefined): string {
  // Read only the first prompt line. Preserve operators in math and code.
  const line = questionText?.trimStart().split(/\r?\n/, 1)[0] ?? ''
  const summary = line
    .replace(/^([#>]+|[-*+])\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim()
  return summary || 'Untitled question'
}
