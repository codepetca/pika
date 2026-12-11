import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { generatePaperTestPdfs, PaperTestPrintError, type PaperTestPrintInput } from '@/lib/paper-test-pdf'

const input: PaperTestPrintInput = {
  title: 'Synthetic Test', formId: 'abc123', bookletIds: ['001', '002'],
  questions: [
    { id: 'mc', questionType: 'multiple_choice', text: 'What is `a*b*c`?', options: ['One', 'Two', 'Three'], points: 1 },
    { id: 'written', questionType: 'open_response', text: 'Write code.\n```python\nprint("hi")\n```', options: [], points: 4, answerLines: 21 },
  ],
}

describe('paper test printing', () => {
  it('creates Letter PDFs and maps each response region for every booklet', async () => {
    const result = await generatePaperTestPdfs(input)
    const questions = await PDFDocument.load(result.questionsPdf)
    const answers = await PDFDocument.load(result.answerBookletsPdf)
    expect(questions.getPageCount()).toBeGreaterThan(0)
    expect(answers.getPageCount()).toBe(6)
    expect(answers.getPage(0).getSize()).toEqual({ width: 612, height: 792 })
    expect(result.answerPageMap.map(p => p.regions[0].questionId)).toEqual(['mc', 'written', 'written'])
    expect(result.answerPageMap[0].regions[0].optionCount).toBe(3)
    expect(result.answerPageMap[2].regions[0]).toMatchObject({ firstLine: 21, lineCount: 1 })
  })

  it('packs 45 six-choice questions and two short written answers into three pages', async () => {
    const many: PaperTestPrintInput = { ...input, bookletIds: ['001'], questions: [
      ...Array.from({ length: 45 }, (_, i) => ({ id: `q${i}`, questionType: 'multiple_choice' as const, text: 'Choose x < 2 or x > 5', options: ['A', 'B', 'C', 'D', 'E', 'F'], points: 1 })),
      ...[5, 5, 10].map((points, i) => ({ id: `w${i}`, questionType: 'open_response' as const, text: 'Write code: `a*b*c`', options: [], points })),
    ] }
    const result = await generatePaperTestPdfs(many)
    expect(result.answerPageMap).toHaveLength(3)
    expect(result.answerPageMap[0].regions).toHaveLength(45)
    expect(result.answerPageMap[0].regions[44]).toMatchObject({ questionId: 'q44', optionCount: 6 })
    expect(result.answerPageMap[1].regions.map(region => region.questionId)).toEqual(['w0', 'w1'])
    expect((await PDFDocument.load(result.answerBookletsPdf)).getPageCount()).toBe(3)
    await expect(generatePaperTestPdfs({ ...many, bookletIds: Array.from({ length: 500 }, (_, i) => `${i}`) })).rejects.toBeInstanceOf(PaperTestPrintError)
  })

  it('rejects duplicate booklet codes and unsupported content', async () => {
    await expect(generatePaperTestPdfs({ ...input, bookletIds: ['001', '001'] })).rejects.toThrow(/unique/)
    await expect(generatePaperTestPdfs({ ...input, references: [{ title: 'Diagram', content: '![diagram](image.png)' }] })).rejects.toThrow(/Images/)
    await expect(generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], options: ['one'] }] })).rejects.toThrow(/2-6/)
  })
})
