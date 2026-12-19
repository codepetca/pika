import { describe, expect, it } from 'vitest'
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, Duplex, PrintScaling, StandardFonts } from 'pdf-lib'
import { extractText } from 'pdfnative'
import { readCompactPaperQr } from '@/lib/paper-scan-qr'
import { generatePaperTestPdfs, PaperTestPrintError, type PaperTestPrintInput } from '@/lib/paper-test-pdf'

const input: PaperTestPrintInput = {
  title: 'Synthetic Test', formId: 'abc123', bookletIds: ['001', '002'],
  questions: [
    { id: 'mc', questionType: 'multiple_choice', text: 'What is `a*b*c`?', options: ['One', 'Two', 'Three'], points: 1 },
    { id: 'written', questionType: 'open_response', text: 'Write code.\n```python\nprint("hi")\n```', options: [], points: 4, answerLines: 21 },
  ],
}

const adaptiveInput = { ...input, formId: 'DEMO100FIVEA' }

function choices(count: number, makeOptions: (index: number) => string[]) {
  return Array.from({ length: count }, (_, i) => ({
    id: `choice-${i}`, questionType: 'multiple_choice' as const,
    text: `Prompt ${i + 1}`, options: makeOptions(i), points: 1,
  }))
}

function pageOperators(pdf: PDFDocument, pageIndex: number) {
  const page = pdf.getPage(pageIndex)
  const contents = page.node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray().map(ref => pdf.context.lookup(ref)) : [contents]
  return streams.map(stream => {
    if (!(stream instanceof PDFRawStream)) throw new Error('Expected a printed content stream')
    return new TextDecoder().decode(decodePDFRawStream(stream).decode())
  }).join('\n')
}

function rasterQrRectangles(pdf: PDFDocument, pageIndex: number) {
  const page = pdf.getPage(pageIndex)
  const operators = pageOperators(pdf, pageIndex)
  const scale = 2
  const width = scale * page.getWidth(), height = scale * page.getHeight()
  const data = new Uint8Array(width * height).fill(255)
  const modules = [...operators.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re\n/g)].map(match => match.slice(1).map(Number))
  expect(modules.length).toBeGreaterThan(100)
  expect(Math.min(...modules.map(([x]) => x))).toBeCloseTo(530.98)
  expect(Math.min(...modules.map(([, y, , h]) => page.getHeight() - y - h))).toBeCloseTo(31.73)
  expect(modules[0][2]).toBeCloseTo(30.33 / 21)
  for (const [x, y, w, h] of modules) {
    const top = Math.round((page.getHeight() - y - h) * scale)
    const bottom = Math.round((page.getHeight() - y) * scale)
    for (let row = top; row < bottom; row++) {
      data.fill(0, row * width + Math.round(x * scale), row * width + Math.round((x + w) * scale))
    }
  }
  return { width, height, data }
}

describe('paper test printing', () => {
  it('insets written rules inside unchanged scan regions without losing lines or registration', async () => {
    const result = await generatePaperTestPdfs({ ...adaptiveInput, bookletIds: ['001'] })
    const pdf = await PDFDocument.load(result.answerBookletsPdf)
    for (const [index, count] of [[1, 20], [2, 1]]) {
      const region = result.answerPageMap[index].regions[0]
      expect(region).toMatchObject({ x: 45, width: 522, y: 622 - count * 26, height: count * 26, lineCount: count })
      const rules = [...pageOperators(pdf, index).matchAll(/57 (\d+) m\n555 \1 l/g)]
      expect(rules.map(match => Number(match[1]))).toEqual(Array.from({ length: count }, (_, i) =>
        596 - 26 * i + (count > 1 && i === count - 1 ? 7 : 0)))
    }
  })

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

  it.each([
    { count: 10, columns: 1 }, { count: 20, columns: 2 }, { count: 45, columns: 3 },
    { count: 75, columns: 3 }, { count: 100, columns: 4 },
  ])('fits $count mixed choice questions in $columns columns on one Letter page', async ({ count, columns }) => {
    const questions = choices(count, i => ['One', 'Two', 'Three', 'Four', 'Five'].slice(0, 2 + i % 4))
    const result = await generatePaperTestPdfs({ ...adaptiveInput, questions })
    expect(result.answerPageMap).toHaveLength(1)
    const [sheet] = result.answerPageMap
    expect(sheet.grid?.version).toBe(2)
    const rows = sheet.grid!.rows
    expect(new Set(rows.map(row => row.x)).size).toBe(columns)
    expect(rows.map(row => row.questionId)).toEqual(questions.map(question => question.id))
    expect(rows.map(row => row.labels.length)).toEqual(questions.map(question => question.options.length))
    expect(rows[0].y).toBe(122)
    for (const [i, row] of rows.entries()) {
      expect(row.step).toBe(18)
      expect(row.x).toBeGreaterThanOrEqual(34)
      expect(row.x + row.step * (row.labels.length - 1)).toBeLessThanOrEqual(578)
      expect(row.y).toBeLessThanOrEqual(736.4)
      const region = sheet.regions[i]
      expect(region).toMatchObject({ questionId: row.questionId, kind: 'bubble', optionCount: row.labels.length })
      expect(region.x + region.height / 2).toBeCloseTo(row.x)
      expect(792 - region.y - region.height / 2).toBeCloseTo(row.y)
    }
  })

  it('matches the approved 100-question A–E bubble centers', async () => {
    const result = await generatePaperTestPdfs({ ...adaptiveInput, questions: choices(100, () => ['A', 'B', 'C', 'D', 'E']) })
    const rows = result.answerPageMap[0].grid!.rows
    expect(rows[0]).toEqual({ questionId: 'choice-0', x: 76.5, y: 122, step: 18, labels: 'ABCDE' })
    expect(rows[24].y).toBeCloseTo(736.4)
    expect(rows[25]).toMatchObject({ x: 212.5, y: 122 })
    expect(rows[99]).toMatchObject({ x: 484.5, labels: 'ABCDE' })
  })

  it('maps only exact true/false option pairs and preserves their option order in both booklets', async () => {
    const questions = choices(4, i => [
      ['True', 'False'], [' false ', 'TRUE'], ['Yes', 'No'], ['True', 'Other'],
    ][i])
    const result = await generatePaperTestPdfs({ ...adaptiveInput, questions })
    expect(result.answerPageMap[0].grid?.rows.map(row => row.labels)).toEqual(['TF', 'FT', 'AB', 'AB'])
    const runs = extractText(result.questionsPdf, { includeRuns: true }).flatMap(page => page.runs ?? [])
    expect(runs.filter(run => /^[ABTF]\.$/.test(run.text)).map(run => run.text)).toEqual(['T.', 'F.', 'F.', 'T.', 'A.', 'B.', 'A.', 'B.'])
  })

  it('keeps authored question numbers when written responses fall between multiple-choice questions', async () => {
    const [first, last] = choices(2, () => ['Alpha', 'Beta'])
    const written = input.questions[1]
    const result = await generatePaperTestPdfs({ ...adaptiveInput, questions: [first, written, last] })
    expect(result.answerPageMap[0].grid?.rows.map(row => row.questionId)).toEqual([first.id, last.id])
    const pages = extractText(result.answerBookletsPdf, { includeRuns: true })
    expect(pages[0].runs?.filter(run => /^\d+\.$/.test(run.text)).map(run => run.text)).toEqual(['1.', '3.'])
    expect(pages[1].text).toContain('Question 2 - written answer')
    expect(result.answerPageMap[1].regions[0].questionId).toBe(written.id)
  })

  it('paginates ordered six-choice and larger five-choice sets and retains written line regions', async () => {
    const written = input.questions[1]
    const six = choices(76, () => ['A', 'B', 'C', 'D', 'E', 'F'])
    const five = choices(101, () => ['A', 'B', 'C', 'D', 'E'])
    for (const questions of [six, five]) {
      const result = await generatePaperTestPdfs({ ...adaptiveInput, questions: [...questions, written] })
      expect(result.answerPageMap.map(page => page.regions.length)).toEqual([questions.length - 1, 1, 1, 1])
      const rows = result.answerPageMap.flatMap(page => page.grid?.rows ?? [])
      expect(rows.map(row => row.questionId)).toEqual(questions.map(question => question.id))
      expect(new Set(result.answerPageMap[0].grid?.rows.map(row => row.x)).size).toBe(questions === six ? 3 : 4)
      expect(result.answerPageMap[2].grid).toBeUndefined()
      expect(result.answerPageMap[2].regions[0]).toMatchObject({ questionId: 'written', firstLine: 1, lineCount: 20 })
      expect(result.answerPageMap[3].regions[0]).toMatchObject({ questionId: 'written', firstLine: 21, lineCount: 1 })
    }
  }, 10000)

  it('retains the Code 128 booklet and region geometry for non-encodable legacy IDs', async () => {
    for (const legacy of [input, { ...adaptiveInput, bookletIds: ['legacy'] }]) {
      const result = await generatePaperTestPdfs(legacy)
      expect(result.answerPageMap[0].grid).toBeUndefined()
      expect(result.answerPageMap[0].regions[0]).toMatchObject({ x: 69, y: 596, width: 54, height: 12, optionCount: 3 })
      expect(extractText(result.answerBookletsPdf)[0].text).toContain(`P1|${legacy.formId}|${legacy.bookletIds[0]}|1|3`)
    }
  })

  it.each(['ICS3C', 'ICS3U'])('prints the complete %s header and keeps the full exam title in the footer', async course => {
    const title = `${course} Final Exam - January 2027`
    const formId = 'k7M4_A-9bcde'
    const result = await generatePaperTestPdfs({ ...adaptiveInput, formId, title, bookletIds: ['001'] })
    for (const page of extractText(result.answerBookletsPdf, { includeRuns: true })) {
      expect(page.runs?.[0].text).toBe(course)
      expect(page.text).toContain(title)
      expect(page.text).toContain('K7M4-001')
      expect(page.text).not.toContain(formId)
    }
    for (const page of extractText(result.questionsPdf)) {
      expect(page.text).toContain('Form K7M4 - Questions')
      expect(page.text).not.toContain(formId)
    }
  })

  it('encodes the form, booklet and continuing page count in every compact QR, including written pages', async () => {
    const result = await generatePaperTestPdfs({ ...adaptiveInput, formId: '_----------_' })
    const pdf = await PDFDocument.load(result.answerBookletsPdf)
    const pages = extractText(result.answerBookletsPdf)
    expect(pdf.getPageCount()).toBe(6)
    for (const [index, page] of pages.entries()) {
      const booklet = index < 3 ? '001' : '002'
      const pageNumber = index % 3 + 1
      expect(page.text).toContain(`XXXX-${booklet}`)
      expect(page.text).not.toContain('_----------_')
      expect(page.text).not.toContain('Booklet')
      expect(page.text).toContain(`Page ${pageNumber} of 3`)
      expect(page.text).toMatch(/First\s+Last\s+ID/)
      expect(await readCompactPaperQr(rasterQrRectangles(pdf, index))).toMatchObject({
        barcode: `P1|_----------_|${booklet}|${pageNumber}|3`,
        turns: 0,
      })
    }
  }, 10000)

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

  it.each(['multiple_choice', 'open_response'] as const)('starts %s on a fresh page after an authored question booklet cover', async type => {
    const questions = adaptiveInput.questions.filter(q => q.questionType === type)
    const { questionsPdf, answerPageMap } = await generatePaperTestPdfs({ ...adaptiveInput, questions, references: [
      { title: 'Formula sheet', content: 'LaterReference' },
      { title: 'Instructions', content: '# Question Booklet\r\n\r\n**Sample School**\nRoom 101\n\n1. Wait to begin.\n\n> A little humor.' },
      { title: 'Marking scheme', content: 'MarkingDetails' },
    ] })
    const pages = extractText(questionsPdf).map(page => page.text.replace(/\s+/g, ' '))
    expect(pages).toHaveLength(2)
    for (const value of ['Synthetic Test', 'Question Booklet', 'Sample School', 'Room 101', 'Wait to begin.', 'A little humor.', 'MarkingDetails', 'Page 1 of 2']) {
      expect(pages[0]).toContain(value)
      expect(pages[1]).not.toContain(value)
    }
    expect(pages[0]).not.toMatch(/What is|Write code|LaterReference/)
    expect(pages[1]).toMatch(type === 'multiple_choice' ? /Multiple choice.*What is/ : /Written response.*Write code/)
    expect(pages[1]).toContain('LaterReference')
    expect(pages[1]).toContain('Page 2 of 2')
    expect(answerPageMap).toEqual((await generatePaperTestPdfs({ ...adaptiveInput, questions })).answerPageMap)
  })

  it('uses calculated totals with authored sections and leaves ordinary exams compact', async () => {
    const exam = { ...adaptiveInput, title: 'Final Exam' }
    const render = async (content: string) => {
      const { questionsPdf } = await generatePaperTestPdfs({ ...exam, references: [{ title: 'Instructions', content }] })
      return extractText(questionsPdf).map(page => page.text.replace(/\s+/g, ' '))
    }
    const [cover, questions] = await render('# Question Booklet\n\n## Sections\n\nPart A and Part B')
    expect(cover).toContain('5 marks total')
    expect(cover).toContain('Part A and Part B')
    expect(cover).not.toMatch(/Multiple choice|Written response/)
    expect(questions).toMatch(/Multiple choice.*What is.*Written response.*Write code/)
    const regular = await render('# Instructions\n\nKeep your Question Booklet closed.')
    expect(regular).toHaveLength(1)
    expect(regular[0]).toMatch(/Multiple choice: 1 mark.*Written response: 4 marks.*What is/)
  })

  it('centers a closing cover card without shifting individual lines of the code artwork', async () => {
    const content = '# Question Booklet\n\nRoom 101\n\n1. Wait.\n\n~~~\nABCD\n  Z\n~~~\n\n**One line**\nAnother line'
    const { questionsPdf } = await generatePaperTestPdfs({ ...adaptiveInput, references: [{ title: 'Instructions', content }] })
    const [cover, questions] = extractText(questionsPdf, { includeRuns: true })
    // Stroke the closed card outline without filling its interior.
    expect(pageOperators(await PDFDocument.load(questionsPdf), 0)).toMatch(/\nh\s+S\s/)
    const runs = cover.runs!
    const top = runs.find(run => run.text === 'ABCD')!
    const second = runs.find(run => run.text === '  Z')!
    expect(top.x).toBeCloseTo(306 - 12)
    expect(second.x).toBeCloseTo(top.x)
    const bold = runs.find(run => run.text === 'One line')!
    expect(bold.fontName).toMatch(/Bold/)
    expect(bold.x).toBeGreaterThan(runs.find(run => run.text === 'Another line')!.x)
    expect(questions.text).toContain('What is')
    expect(questions.text).not.toContain('Another line')
  })

  it('keeps wide or long cover notes in normal flow without dropping text or changing code', async () => {
    const wide = 'x'.repeat(92)
    const content = '# Question Booklet\n\n~~~\n' + wide + '\n~~~\n\n' + 'Line of text.\n'.repeat(55) + 'Last note'
    const { questionsPdf } = await generatePaperTestPdfs({ ...adaptiveInput, references: [{ title: 'Instructions', content }] })
    const pages = extractText(questionsPdf)
    expect(pages[0].text).toContain(wide)
    expect(pages.at(-2)?.text).toContain('Last note')
    expect(pages.at(-1)?.text).toContain('What is')
  })

  it('keeps long instructions intact before starting questions on the next page', async () => {
    const { questionsPdf } = await generatePaperTestPdfs({ ...adaptiveInput, references: [
      { title: 'Instructions', content: '# Question Booklet\n\n' + 'Read carefully.\n'.repeat(60) + 'LastDirection' },
    ] })
    const pages = extractText(questionsPdf).map(page => page.text)
    const last = pages.findIndex(page => page.includes('LastDirection'))
    expect(last).toBeGreaterThan(0)
    expect(pages[last]).not.toContain('What is')
    expect(pages[last + 1]).toContain('What is')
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
