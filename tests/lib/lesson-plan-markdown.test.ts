/**
 * Unit tests for lesson-plan-markdown.ts
 */

import { execFileSync } from 'node:child_process'
import { describe, it, expect } from 'vitest'
import {
  applyPendingLessonPlanChanges,
  lessonPlansToMarkdown,
  markdownToLessonPlans,
  extractTextFromTiptap,
  textToTiptapContent,
} from '@/lib/lesson-plan-markdown'
import type { Classroom, LessonPlan, TiptapContent } from '@/types'

const mockClassroom: Classroom = {
  id: 'c-1',
  teacher_id: 't-1',
  title: 'Biology 101',
  class_code: 'BIO101',
  theme_color: 'blue',
  term_label: null,
  allow_enrollment: true,
  start_date: '2025-01-07', // Tuesday
  end_date: '2025-01-17',
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z',
}

describe('lessonPlansToMarkdown', () => {
  it('should generate markdown with date headers only', () => {
    const plans: LessonPlan[] = []
    const result = lessonPlansToMarkdown(mockClassroom, plans, '2025-01-08', '2025-01-10')

    // Should not have title/term header
    expect(result).not.toContain('# Lesson Plans:')
    expect(result).not.toContain('Term:')
    // Should have date headers
    expect(result.match(/^## .+$/gm)).toEqual(['## 2025-01-08', '## 2025-01-09', '## 2025-01-10'])
  })

  it.each([
    ['2026-03-06', '2026-03-10', ['2026-03-06', '2026-03-09', '2026-03-10']],
    ['2026-10-30', '2026-11-03', ['2026-10-30', '2026-11-02', '2026-11-03']],
  ])('includes exact weekdays across DST from %s to %s', (start, end, dates) => {
    const result = lessonPlansToMarkdown(mockClassroom, [], start, end)
    expect(result.match(/^## (.+)$/gm)).toEqual(dates.map((date) => `## ${date}`))
  })

  it('exports Friday and Monday across fall DST in Toronto', () => {
    const result = execFileSync(process.execPath, [
      '--import', 'tsx', '-e',
      `const { lessonPlansToMarkdown } = require('./src/lib/lesson-plan-markdown.ts')
       process.stdout.write(lessonPlansToMarkdown({}, [], '2026-10-30', '2026-11-02'))`,
    ], {
      encoding: 'utf8',
      env: { ...process.env, TZ: 'America/Toronto' },
      timeout: 10000,
    })

    expect(result).toBe('## 2026-10-30\n\n## 2026-11-02\n')
  })

  it('exports and imports both boundaries and cleared weekdays over the full range', () => {
    const classroom = { ...mockClassroom, start_date: '2026-11-27', end_date: '2027-01-26' }
    const makePlan = (date: string, content: string): LessonPlan => ({
      id: date, classroom_id: classroom.id, date,
      content: textToTiptapContent(content), content_markdown: content,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    })
    const dates = `2026-11-27
2026-11-30 2026-12-01 2026-12-02 2026-12-03 2026-12-04
2026-12-07 2026-12-08 2026-12-09 2026-12-10 2026-12-11
2026-12-14 2026-12-15 2026-12-16 2026-12-17 2026-12-18
2026-12-21 2026-12-22 2026-12-23 2026-12-24 2026-12-25
2026-12-28 2026-12-29 2026-12-30 2026-12-31 2027-01-01
2027-01-04 2027-01-05 2027-01-06 2027-01-07 2027-01-08
2027-01-11 2027-01-12 2027-01-13 2027-01-14 2027-01-15
2027-01-18 2027-01-19 2027-01-20 2027-01-21 2027-01-22
2027-01-25 2027-01-26`.split(/\s+/)
    const markdown = lessonPlansToMarkdown(classroom, [
      makePlan(dates[0], 'First lesson'), makePlan(dates[dates.length - 1], 'Last lesson'),
    ], dates[0], dates[dates.length - 1])
    expect(markdown.match(/^## (.+)$/gm)).toEqual(dates.map((date) => `## ${date}`))
    const imported = markdownToLessonPlans(markdown, classroom)
    expect(imported.errors).toEqual([])
    expect(imported.plans.map(({ date, content_markdown }) => [date, content_markdown])).toEqual([
      [dates[0], 'First lesson'], [dates[dates.length - 1], 'Last lesson'],
    ])
    expect(imported.clearedDates).toEqual(dates.slice(1, -1))
  })

  it.each(['2025-01-11', '2025-01-12'])('exports no heading for a single weekend day %s', (date) => {
    expect(lessonPlansToMarkdown(mockClassroom, [], date, date)).toBe('')
  })

  it('should skip weekends', () => {
    const plans: LessonPlan[] = []
    // Jan 8-14, 2025: Wed-Tue (includes Sat Jan 11 and Sun Jan 12)
    const result = lessonPlansToMarkdown(mockClassroom, plans, '2025-01-08', '2025-01-14')

    // Check for weekday entries - weekends (Jan 11, 12) should not appear
    expect(result).not.toContain('## 2025-01-11')
    expect(result).not.toContain('## 2025-01-12')
    // Should have 5 weekday entries
    const weekdayMatches = result.match(/## \d{4}-\d{2}-\d{2}/g)
    expect(weekdayMatches?.length).toBe(5)
  })

  it('should include lesson plan content', () => {
    const plans: LessonPlan[] = [
      {
        id: 'lp-1',
        classroom_id: 'c-1',
        date: '2025-01-09',
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Introduction to cells' }],
            },
          ],
        },
        created_at: '2025-01-01T00:00:00Z',
        updated_at: '2025-01-01T00:00:00Z',
      },
    ]
    // Query just that one day
    const result = lessonPlansToMarkdown(mockClassroom, plans, '2025-01-09', '2025-01-09')

    expect(result).toContain('Introduction to cells')
  })

  it('should leave days without content blank', () => {
    const plans: LessonPlan[] = []
    const result = lessonPlansToMarkdown(mockClassroom, plans, '2025-01-09', '2025-01-09')

    // Should have a date header but no (empty) marker
    expect(result).toBe('## 2025-01-09\n')
    expect(result).not.toContain('(empty)')
  })

  it('should leave days with empty content array blank', () => {
    const plans: LessonPlan[] = [
      {
        id: 'lp-1',
        classroom_id: 'c-1',
        date: '2025-01-09',
        content: { type: 'doc', content: [] },
        created_at: '2025-01-01T00:00:00Z',
        updated_at: '2025-01-01T00:00:00Z',
      },
    ]
    const result = lessonPlansToMarkdown(mockClassroom, plans, '2025-01-09', '2025-01-09')

    // Should have a date header but no (empty) marker
    expect(result).toBe('## 2025-01-09\n')
    expect(result).not.toContain('(empty)')
  })
})

describe('markdownToLessonPlans', () => {
  it('should parse markdown back to lesson plans', () => {
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-01-10

## 2025-01-07
Introduction to cells

## 2025-01-08
Cell membrane structure
`
    const { plans, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors).toHaveLength(0)
    expect(plans).toHaveLength(2)
    expect(plans[0].date).toBe('2025-01-07')
    expect(plans[1].date).toBe('2025-01-08')
  })

  it('should skip empty entries', () => {
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-01-10

## 2025-01-07

## 2025-01-08
Actual content here
`
    const { plans, clearedDates, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors).toHaveLength(0)
    expect(plans).toHaveLength(1)
    expect(plans[0].date).toBe('2025-01-08')
    expect(clearedDates).toEqual(['2025-01-07'])
  })

  it('tracks cleared dates for empty sections', () => {
    const markdown = `## 2025-01-07

## 2025-01-08
Actual content here
`

    const { plans, clearedDates, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors).toHaveLength(0)
    expect(plans.map((plan) => plan.date)).toEqual(['2025-01-08'])
    expect(clearedDates).toEqual(['2025-01-07'])
  })

  it('preserves # headings and Term: lines inside lesson plan content', () => {
    const markdown = `## 2025-01-07
# Warm-up
Term: review key vocabulary
Paragraph text
`

    const { plans, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors).toHaveLength(0)
    expect(plans).toHaveLength(1)
    expect(plans[0].content_markdown).toContain('# Warm-up')
    expect(plans[0].content_markdown).toContain('Term: review key vocabulary')
  })

  it('should report error for invalid date', () => {
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-01-10

## 2025-99-99
Some content
`
    const { plans, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toContain('Invalid date')
  })

  it('should report error for duplicate dates', () => {
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-01-10

## 2025-01-07
First content

## 2025-01-07
Duplicate content
`
    const { plans, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toContain('Duplicate date')
  })

  it('should report error for weekend dates', () => {
    const classroomNoTermDates = { ...mockClassroom, start_date: null, end_date: null }
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-01-12

## 2025-01-11
Weekend content
`
    const { plans, errors } = markdownToLessonPlans(markdown, classroomNoTermDates)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toContain('Weekend date not allowed')
  })

  it('should report error for date before term start', () => {
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-01-17

## 2025-01-03
Content before term
`
    const { plans, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toContain('before term start')
  })

  it('should report error for date after term end', () => {
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-01-17

## 2025-01-21
Content after term
`
    const { plans, errors } = markdownToLessonPlans(markdown, mockClassroom)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0]).toContain('after term end')
  })

  it('should work without term date restrictions', () => {
    const classroomNoTermDates = { ...mockClassroom, start_date: null, end_date: null }
    const markdown = `# Lesson Plans: Biology 101
Term: 2025-01-07 - 2025-06-30

## 2025-01-07
Content

## 2025-06-30
Far future content
`
    const { plans, errors } = markdownToLessonPlans(markdown, classroomNoTermDates)

    expect(errors).toHaveLength(0)
    expect(plans).toHaveLength(2)
  })
})

describe('applyPendingLessonPlanChanges', () => {
  it('overlays unsaved inline edits onto fetched plans', () => {
    const merged = applyPendingLessonPlanChanges(
      [
        {
          id: 'lp-1',
          classroom_id: 'c-1',
          date: '2025-01-07',
          content: textToTiptapContent('Old content'),
          content_markdown: 'Old content',
          created_at: '2025-01-01T00:00:00Z',
          updated_at: '2025-01-01T00:00:00Z',
        },
      ],
      new Map([
        ['2025-01-07', 'Unsaved replacement'],
        ['2025-01-08', 'Brand new pending content'],
      ]),
      'c-1'
    )

    expect(merged).toHaveLength(2)
    expect(merged[0].content_markdown).toBe('Unsaved replacement')
    expect(merged[1].date).toBe('2025-01-08')
    expect(merged[1].content_markdown).toBe('Brand new pending content')
  })

  it('removes fetched plans when a pending inline edit clears the day', () => {
    const merged = applyPendingLessonPlanChanges(
      [
        {
          id: 'lp-1',
          classroom_id: 'c-1',
          date: '2025-01-07',
          content: textToTiptapContent('Old content'),
          content_markdown: 'Old content',
          created_at: '2025-01-01T00:00:00Z',
          updated_at: '2025-01-01T00:00:00Z',
        },
      ],
      new Map([['2025-01-07', '']]),
      'c-1'
    )

    expect(merged).toHaveLength(0)
  })
})

describe('extractTextFromTiptap', () => {
  it('should extract text from simple paragraph', () => {
    const content: TiptapContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Hello world' }],
        },
      ],
    }
    const result = extractTextFromTiptap(content)
    expect(result).toBe('Hello world')
  })

  it('should handle multiple paragraphs', () => {
    const content: TiptapContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'First paragraph' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Second paragraph' }],
        },
      ],
    }
    const result = extractTextFromTiptap(content)
    expect(result).toContain('First paragraph')
    expect(result).toContain('Second paragraph')
  })

  it('should handle empty content', () => {
    const content: TiptapContent = { type: 'doc', content: [] }
    const result = extractTextFromTiptap(content)
    expect(result).toBe('')
  })

  it('should handle headings', () => {
    const content: TiptapContent = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          content: [{ type: 'text', text: 'Title' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Body text' }],
        },
      ],
    }
    const result = extractTextFromTiptap(content)
    expect(result).toContain('Title')
    expect(result).toContain('Body text')
  })

  it('should handle nested content structures', () => {
    const content: TiptapContent = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'Item 1' }],
                },
              ],
            },
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'Item 2' }],
                },
              ],
            },
          ],
        },
      ],
    }
    const result = extractTextFromTiptap(content)
    expect(result).toContain('Item 1')
    expect(result).toContain('Item 2')
  })

  it('should handle text node with no text property', () => {
    const content: TiptapContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text' }], // Missing text property
        },
      ],
    }
    const result = extractTextFromTiptap(content)
    expect(result).toBe('')
  })

  it('should handle missing content array', () => {
    const content = { type: 'doc' } as TiptapContent
    const result = extractTextFromTiptap(content)
    expect(result).toBe('')
  })
})

describe('textToTiptapContent', () => {
  it('should convert text to Tiptap content', () => {
    const result = textToTiptapContent('Hello world')
    expect(result.type).toBe('doc')
    expect(result.content).toHaveLength(1)
    expect(result.content![0].type).toBe('paragraph')
  })

  it('should handle empty text', () => {
    const result = textToTiptapContent('')
    expect(result).toEqual({ type: 'doc', content: [] })
  })

  it('should handle whitespace-only text', () => {
    const result = textToTiptapContent('   ')
    expect(result).toEqual({ type: 'doc', content: [] })
  })

  it('should split on double newlines for paragraphs', () => {
    const result = textToTiptapContent('First paragraph\n\nSecond paragraph')
    expect(result.content).toHaveLength(2)
    expect(result.content![0].content![0].text).toBe('First paragraph')
    expect(result.content![1].content![0].text).toBe('Second paragraph')
  })

  it('should handle multiple consecutive newlines', () => {
    const result = textToTiptapContent('First\n\n\n\nSecond')
    expect(result.content).toHaveLength(2)
  })

  it('should trim paragraph content', () => {
    const result = textToTiptapContent('  Hello world  ')
    expect(result.content![0].content![0].text).toBe('Hello world')
  })
})
