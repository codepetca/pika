import { describe, expect, it } from 'vitest'
import { PDFDocument, Duplex, PrintScaling, StandardFonts } from 'pdf-lib'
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
    expect(text).toMatch(/a label\s+\(https:\/\/example\.com\/\)/)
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

  it('flows short multiple-choice questions down the left column, then the right, keeping options with each question', async () => {
    const questions: PaperTestPrintInput['questions'] = Array.from({ length: 24 }, (_, index) => {
      const tag = String(index + 1).padStart(2, '0')
      return { id: `mc-${tag}`, questionType: 'multiple_choice', text: `Prompt${tag}`, options: [`Opt${tag}A`, `Opt${tag}B`], points: 1 }
    })
    const { questionsPdf } = await generatePaperTestPdfs({ ...input, questions })
    const pages = extractText(questionsPdf, { includeRuns: true })
    const runs = pages.flatMap((page, pageIndex) => (page.runs ?? []).map(run => ({ ...run, pageIndex })))
    const position = (label: string) => {
      const hits = runs.filter(run => run.text.includes(label))
      expect(hits, label).toHaveLength(1)
      return hits[0]
    }
    const measurePdf = await PDFDocument.create()
    const regularFont = await measurePdf.embedFont(StandardFonts.Helvetica)
    const first = position('Prompt01')
    const samePage = questions.map((_, i) => position(`Prompt${String(i + 1).padStart(2, '0')}`)).filter(run => run.pageIndex === first.pageIndex)
    const left = samePage.filter(run => run.x < 290)
    const right = samePage.filter(run => run.x > 310)
    expect(left.length).toBeGreaterThan(1)
    expect(right.length).toBeGreaterThan(1)
    expect(samePage).toEqual([...left, ...right])
    for (const [i] of questions.entries()) {
      const tag = String(i + 1).padStart(2, '0')
      const prompt = position(`Prompt${tag}`)
      for (const option of [`Opt${tag}A`, `Opt${tag}B`]) {
        const run = position(option)
        expect(run.pageIndex).toBe(prompt.pageIndex)
        expect(Math.abs(run.x - prompt.x)).toBeLessThan(40)
        expect(run.y).toBeLessThan(prompt.y)
        expect(run.x).toBeGreaterThanOrEqual(45)
        const textEnd = run.x + regularFont.widthOfTextAtSize(run.text, run.fontSize)
        expect(textEnd).toBeLessThanOrEqual(567)
        if (prompt.x < 290) expect(textEnd).toBeLessThan(310)
        else expect(run.x).toBeGreaterThan(310)
      }
    }
  })

  it('preserves mixed section order and a wide code block without breaking its source line', async () => {
    const code = 'x'.repeat(75)
    const questions: PaperTestPrintInput['questions'] = [
      { id: 'a', questionType: 'multiple_choice', text: 'BeforeWide', options: ['FirstOption', 'SecondOption'], points: 1 },
      { id: 'b', questionType: 'multiple_choice', text: `WideCode\n\n\`\`\`python\nif True:\n    ${code}\n\`\`\``, options: ['WideOptionA', 'WideOptionB'], points: 1 },
      { id: 'c', questionType: 'open_response', text: 'WrittenMarker', options: [], points: 5 },
      { id: 'd', questionType: 'multiple_choice', text: 'AfterWritten', options: ['AfterA', 'AfterB'], points: 1 },
    ]
    const { questionsPdf } = await generatePaperTestPdfs({ ...input, questions })
    const pages = extractText(questionsPdf, { includeRuns: true })
    const runs = pages.flatMap((page, pageIndex) => (page.runs ?? []).map(run => ({ ...run, pageIndex })))
    const source = runs.find(run => run.text === `    ${code}`)
    const opening = runs.find(run => run.text === 'if True:')
    expect(source, 'full wide code line').toBeDefined()
    expect(opening).toBeDefined()
    expect(source!.pageIndex).toBe(opening!.pageIndex)
    expect(source!.x).toBe(opening!.x)
    expect(source!.fontName).toMatch(/^Courier/)
    const all = pages.map(page => page.text).join('\n')
    expect(all.indexOf('BeforeWide')).toBeLessThan(all.indexOf('WideCode'))
    expect(all.indexOf('WideCode')).toBeLessThan(all.indexOf('WrittenMarker'))
    expect(all.indexOf('WrittenMarker')).toBeLessThan(all.indexOf('AfterWritten'))
    for (const page of pages) expect(page.text).toContain('Form abc123 - Questions - Page')
  })

  it('prints the authored instructions and calculated marking scheme before the questions', async () => {
    const questions: PaperTestPrintInput['questions'] = [
      { id: 'one', questionType: 'multiple_choice', text: 'FirstPrompt', options: ['Yes', 'No'], points: 1, answerKey: 'DO NOT PRINT KEY', sampleSolution: 'DO NOT PRINT SOLUTION' } as PaperTestPrintInput['questions'][number],
      { id: 'two', questionType: 'multiple_choice', text: 'WeightedPrompt', options: ['A', 'B'], points: 3 },
      { id: 'three', questionType: 'open_response', text: 'WrittenPrompt', options: [], points: 5 },
    ]
    const result = await generatePaperTestPdfs({ ...input, questions, references: [
      { title: 'Instructions', content: 'UNIQUE_AUTHORED_INSTRUCTION' },
      { title: 'Formula sheet', content: 'UNIQUE_LATER_REFERENCE' },
    ] })
    const pages = extractText(result.questionsPdf, { includeRuns: true })
    const first = pages[0].text.replace(/\s+/g, ' ')
    const all = pages.map(page => page.text).join('\n').replace(/\s+/g, ' ')
    expect(first).toMatch(/9 marks total/i)
    expect(first).toMatch(/Multiple choice:\s*4 marks/i)
    expect(first).toMatch(/Written response:\s*5 marks/i)
    expect(first).toMatch(/Questions are worth 1 mark unless another value is shown/i)
    expect(first).toMatch(/name/i)
    expect(first).toMatch(/bubble|circle/i)
    expect(first.indexOf('UNIQUE_AUTHORED_INSTRUCTION')).toBeGreaterThanOrEqual(0)
    expect(first.indexOf('UNIQUE_AUTHORED_INSTRUCTION')).toBeLessThan(first.indexOf('FirstPrompt'))
    expect(all.match(/UNIQUE_AUTHORED_INSTRUCTION/g)).toHaveLength(1)
    expect(all.indexOf('UNIQUE_LATER_REFERENCE')).toBeGreaterThan(all.indexOf('WrittenPrompt'))
    expect(all).not.toMatch(/DO NOT PRINT (KEY|SOLUTION)/)
    expect(all).not.toMatch(/\(1 mark\)/)
    expect(all).toMatch(/WeightedPrompt\s*\(3 marks\)/)
  })

  it('keeps each question number on the first prompt baseline including code-first questions', async () => {
    const questions: PaperTestPrintInput['questions'] = [
      ...Array.from({ length: 20 }, (_, index) => ({ id: `n-${index}`, questionType: 'multiple_choice' as const, text: `Marker${String(index + 1).padStart(2, '0')}`, options: ['Yes', 'No'], points: 1 })),
      { id: 'code', questionType: 'open_response', text: '```python\nif ready:\n    pass\n```', options: [], points: 4 },
    ]
    const result = await generatePaperTestPdfs({ ...input, questions })
    const pages = extractText(result.questionsPdf, { includeRuns: true })
    const runs = pages.flatMap((page, pageIndex) => (page.runs ?? []).map(run => ({ ...run, pageIndex })))
    for (let index = 0; index < questions.length; index++) {
      const prompt = index === 20 ? 'if ready:' : `Marker${String(index + 1).padStart(2, '0')}`
      const promptRun = runs.find(run => run.text.includes(prompt))
      const number = runs.find(run => run.text.trim() === `${index + 1}.`)
      expect(promptRun, prompt).toBeDefined()
      expect(number, `question ${index + 1}`).toBeDefined()
      expect(number!.pageIndex).toBe(promptRun!.pageIndex)
      expect(number!.y).toBe(promptRun!.y)
      expect(number!.x).toBeLessThan(promptRun!.x)
    }
    const code = runs.find(run => run.text === 'if ready:')!
    const body = runs.find(run => run.text === '    pass')!
    expect(body.pageIndex).toBe(code.pageIndex)
    expect(body.x).toBe(code.x)
  })

  it('rejects duplicate booklet codes and unsupported content', async () => {
    await expect(generatePaperTestPdfs({ ...input, bookletIds: ['001', '001'] })).rejects.toThrow(/unique/)
    await expect(generatePaperTestPdfs({ ...input, references: [{ title: 'Diagram', content: '![diagram](image.png)' }] })).rejects.toThrow(/Images/)
    await expect(generatePaperTestPdfs({ ...input, questions: [{ ...input.questions[0], options: ['one'] }] })).rejects.toThrow(/2-6/)
  })
})
