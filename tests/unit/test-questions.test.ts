import { describe, expect, it } from 'vitest'
import { summarizeQuestionPrompt, validateTestQuestionCreate, validateTestQuestionUpdate } from '@/lib/test-questions'

describe('test-questions validation', () => {
  it('rejects changing question_type for existing questions', () => {
    const result = validateTestQuestionUpdate(
      { question_type: 'open_response' },
      {
        question_type: 'multiple_choice',
        question_text: 'What is 2 + 2?',
        options: ['3', '4'],
        correct_option: 1,
        answer_key: null,
        sample_solution: null,
        points: 1,
        response_max_chars: 5000,
        response_monospace: false,
      }
    )

    expect(result).toEqual({
      valid: false,
      error: 'Question type cannot be changed after creation',
    })
  })

  it('allows editing an existing open response question without changing type', () => {
    const result = validateTestQuestionUpdate(
      {
        question_text: 'Explain event loops briefly.',
        points: 6,
        response_monospace: true,
      },
      {
        question_type: 'open_response',
        question_text: 'Explain event loops.',
        options: [],
        correct_option: null,
        answer_key: null,
        sample_solution: null,
        points: 5,
        response_max_chars: 5000,
        response_monospace: false,
      }
    )

    expect(result).toEqual({
      valid: true,
      value: {
        question_type: 'open_response',
        question_text: 'Explain event loops briefly.',
        options: [],
        correct_option: null,
        answer_key: null,
        sample_solution: null,
        points: 6,
        response_max_chars: 5000,
        response_monospace: true,
      },
    })
  })

  it('allows empty question text on create when draft option is enabled', () => {
    const result = validateTestQuestionCreate(
      {
        question_type: 'multiple_choice',
        question_text: '   ',
        options: ['Option 1', 'Option 2'],
        correct_option: 0,
        points: 1,
      },
      { allowEmptyQuestionText: true }
    )

    expect(result).toEqual({
      valid: true,
      value: {
        question_type: 'multiple_choice',
        question_text: '',
        options: ['Option 1', 'Option 2'],
        correct_option: 0,
        answer_key: null,
        sample_solution: null,
        points: 1,
        response_max_chars: 5000,
        response_monospace: false,
      },
    })
  })

  it('allows clearing question text on update when draft option is enabled', () => {
    const result = validateTestQuestionUpdate(
      { question_text: '   ' },
      {
        question_type: 'open_response',
        question_text: 'Explain event loops.',
        options: [],
        correct_option: null,
        answer_key: null,
        sample_solution: null,
        points: 5,
        response_max_chars: 5000,
        response_monospace: false,
      },
      { allowEmptyQuestionText: true }
    )

    expect(result).toEqual({
      valid: true,
      value: {
        question_type: 'open_response',
        question_text: '',
        options: [],
        correct_option: null,
        answer_key: null,
        sample_solution: null,
        points: 5,
        response_max_chars: 5000,
        response_monospace: false,
      },
    })
  })

  it('accepts answer_key for open-response questions', () => {
    const result = validateTestQuestionCreate({
      question_type: 'open_response',
      question_text: 'Explain event loops.',
      points: 5,
      answer_key: 'Mentions call stack and task queue.',
    })

    expect(result).toEqual({
      valid: true,
      value: {
        question_type: 'open_response',
        question_text: 'Explain event loops.',
        options: [],
        correct_option: null,
        answer_key: 'Mentions call stack and task queue.',
        sample_solution: null,
        points: 5,
        response_max_chars: 5000,
        response_monospace: false,
      },
    })
  })

  it('clears answer_key for multiple-choice questions', () => {
    const result = validateTestQuestionCreate({
      question_type: 'multiple_choice',
      question_text: 'What is 2 + 2?',
      options: ['3', '4'],
      correct_option: 1,
      points: 1,
      answer_key: null,
    })

    expect(result).toEqual({
      valid: true,
      value: {
        question_type: 'multiple_choice',
        question_text: 'What is 2 + 2?',
        options: ['3', '4'],
        correct_option: 1,
        answer_key: null,
        sample_solution: null,
        points: 1,
        response_max_chars: 5000,
        response_monospace: false,
      },
    })
  })

  it('accepts sample_solution for open-response questions', () => {
    const result = validateTestQuestionCreate({
      question_type: 'open_response',
      question_text: 'Write a loop.',
      points: 5,
      response_monospace: true,
      sample_solution: 'for (int i = 0; i < 5; i++) {\n    println(i);\n}',
    })

    expect(result).toEqual({
      valid: true,
      value: {
        question_type: 'open_response',
        question_text: 'Write a loop.',
        options: [],
        correct_option: null,
        answer_key: null,
        sample_solution: 'for (int i = 0; i < 5; i++) {\n    println(i);\n}',
        points: 5,
        response_max_chars: 5000,
        response_monospace: true,
      },
    })
  })
})

describe('summarizeQuestionPrompt', () => {
  it('uses the first prompt line without hiding math or exposing image URLs', () => {
    expect(summarizeQuestionPrompt('\n## **Solve** 3 - 2 > 0\nShow your work')).toBe('Solve 3 - 2 > 0')
    expect(summarizeQuestionPrompt('![Field map](https://example.com/field.png)')).toBe('Field map')
    expect(summarizeQuestionPrompt('  ')).toBe('Untitled question')
  })
})
