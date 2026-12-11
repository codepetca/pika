import { describe, expect, it } from 'vitest'
import { PDFDocument, Duplex, PrintScaling } from 'pdf-lib'
import { extractText } from 'pdfnative'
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

  it('preserves code lines and online Markdown text and requests simplex printing', async () => {
    const example: PaperTestPrintInput = { ...input, questions: [{
      ...input.questions[0], text: 'Use **bold**, *italic*, `a*b` and [a label](https://example.com).\n\n~~~python\nif x < 5:\n    print("hi")\n~~~',
      options: ['One', 'Two'],
    }], references: [{ title: 'Rules', content: 'Use x × 2.' }] }
    const result = await generatePaperTestPdfs(example)
    const pages = extractText(result.questionsPdf, { includeRuns: true })
    const text = pages.map(page => page.text).join('\n')
    expect(text).toContain('if x < 5:')
    expect(text).toMatch(/ {4}print\("hi"\)/)
    expect(text).toContain('a*b')
    expect(text).toContain('a label')
    expect(text).toContain('a label (https://example.com/)')
    expect(pages[0].runs?.some(run => run.text === 'bold' && /Helvetica-Bold/.test(run.fontName))).toBe(true)
    const pdf = await PDFDocument.load(result.answerBookletsPdf)
    const prefs = pdf.catalog.getOrCreateViewerPreferences()
    expect(prefs.getDuplex()).toBe(Duplex.Simplex)
    expect(prefs.getPrintScaling()).toBe(PrintScaling.None)
  })

  it('wraps prose at words, keeps inline code intact, and includes code option labels in fit checks', async () => {
    const prompt = `${'Wide words '.repeat(8)}**emphasized** followed by \`a_long_inline_code_token\` ending here.`
    const result = await generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], text: prompt }] })
    const pages = extractText(result.questionsPdf, { includeRuns: true })
    const contents = pages.map(page => page.text).join('\n')
    expect(contents).toContain('emphasized')
    expect(contents).toContain('a_long_inline_code_token')
    expect(contents).not.toMatch(/Wid\ne words/)
    expect(pages.flatMap(page => page.runs ?? []).some(run => run.text.includes('a_long_inline_code_token') && /Courier/.test(run.fontName))).toBe(true)
    await expect(generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], options: ['```python\n' + 'x'.repeat(92) + '\n```', 'OK'] }] })).rejects.toThrow(/Question 1, option A: code line is too long/)
  })

  it('reports the precise question, option, reference and unprintable glyph', async () => {
    await expect(generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], text: 'Hi 🐱' }] })).rejects.toThrow(/Question 1:.*🐱.*U\+1F431/)
    await expect(generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], options: ['OK', 'Hi 🐱'] }] })).rejects.toThrow(/Question 1, option B:.*🐱/)
    await expect(generatePaperTestPdfs({ ...input, references: [{ title: 'Rules', content: 'Hi 🐱' }] })).rejects.toThrow(/Reference Rules:.*🐱/)
    await expect(generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], text: '```python\n' + 'x'.repeat(200) + '\n```' }] })).rejects.toThrow(/Question 1: code line is too long/)
  })

  it('keeps the label outside all lines of a Python answer option', async () => {
    const result = await generatePaperTestPdfs({ ...input, questions: [{
      ...input.questions[0], options: ['~~~python\nif True:\n  pass\nprint(1)\n~~~', 'None'],
    }] })
    const runs = extractText(result.questionsPdf, { includeRuns: true })[0].runs!
    const opening = runs.find(run => run.text === 'if True:')!
    const body = runs.find(run => run.text === '  pass')!
    const following = runs.find(run => run.text === 'print(1)')!
    const label = runs.find(run => run.text === 'A.')!
    expect(opening.x).toBe(following.x)
    expect(body.x).toBe(opening.x)
    expect([body, opening, following].every(run => run.fontName.startsWith('Courier'))).toBe(true)
    expect(label.x).toBeLessThan(opening.x)
    expect(label.y).toBe(opening.y)
  })

  it('identifies a link that cannot be carried onto paper without changing the destination', async () => {
    for (const target of ['/classroom/data', 'javascript:void', 'https://user:pass@example.com/data']) {
      await expect(generatePaperTestPdfs({ ...input, references: [{ title: 'Dataset', content: `See [data](${target}).` }] }))
        .rejects.toThrow(/Reference Dataset:.*link/i)
    }
  })

  it('rejects duplicate booklet codes and unsupported content', async () => {
    await expect(generatePaperTestPdfs({ ...input, bookletIds: ['001', '001'] })).rejects.toThrow(/unique/)
    await expect(generatePaperTestPdfs({ ...input, references: [{ title: 'Diagram', content: '![diagram](image.png)' }] })).rejects.toThrow(/Images/)
    await expect(generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], options: ['one'] }] })).rejects.toThrow(/2-6/)
  })
})
