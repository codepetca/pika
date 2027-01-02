import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPaperWritingAiEnabled, suggestPaperWriting } from '@/lib/server/paper-writing-grader'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64')
const verifiedModel = 'gpt-verified-version'
const answer = 'def double(n):\n  return n * 2'
const classroomId = 'classroom-for-testing'
const question = {
  testTitle: 'Practice Test',
  questionText: 'Write a function that doubles its input.',
  maxPoints: 5,
  answerKey: 'Use a function with one parameter, return twice its value, and award partial credit for each step.',
  sampleSolution: 'def twice(value):\n  return value * 2',
  responseMonospace: true,
  responseMaxChars: null,
}

const javaQuestion = {
  ...question, questionText: 'Write a Java method that doubles its input.',
  sampleSolution: 'public int twice(int value) { return value * 2; }',
}

function testRoster(error?: string) {
  const enrolled = vi.fn(async () => ({ data: [{ student_id: 'private-student-id' }], error: null }))
  const roster = vi.fn(async () => ({ data: [{ first_name: 'Ada', last_name: 'Lovelace' }, { first_name: 'Max', last_name: 'Example' }], error }))
  const profiles = vi.fn(async () => ({ data: [{ first_name: 'Grace', last_name: 'Hopper' }], error: null }))
  const supabase = {
    from: vi.fn((table: string) => ({
      select: () => ({ eq: table === 'classroom_enrollments' ? enrolled : roster, in: profiles }),
    })),
  }
  return {
    supabase: supabase as unknown as Parameters<typeof suggestPaperWriting>[0]['supabase'],
    enrolled, roster, profiles,
  }
}

function wrappedOutput(content: unknown, model = verifiedModel): Response {
  return Response.json({
    model,
    status: 'completed',
    output: [{ type: 'reasoning', summary: [] },
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(content) }] }],
  })
}

function read(text: string, status: 'clear' | 'uncertain' | 'blank' = 'clear') {
  return wrappedOutput({ status, text })
}

function grade(score: number, feedback = 'The function doubles its input.') {
  return wrappedOutput({ score, feedback })
}

describe('paper writing grader', () => {
  const request = vi.fn()
  let access: ReturnType<typeof testRoster>
  let input: Parameters<typeof suggestPaperWriting>[0]

  beforeEach(() => {
    request.mockReset()
    vi.stubGlobal('fetch', request)
    vi.stubEnv('OPENAI_API_KEY', 'test-key')
    vi.stubEnv('OPENAI_GRADING_MODEL', 'gpt-test-model')
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'openai')
    vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED', 'true')
    vi.stubEnv('PIKA_AI_API_ENABLED', 'true')

    access = testRoster()
    input = { images: [png], language: 'python', question, classroomId, supabase: access.supabase }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it.each(['true', 'TRUE', undefined])('meters paired reads and marks only on exact diagnostic opt-in (%s)', async flag => {
    vi.stubEnv('PIKA_PAPER_USAGE_TELEMETRY_ENABLED', flag)
    vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '4')
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const reading = async () => Response.json({
      ...await read(answer).json(), usage: { input_tokens: 100, output_tokens: 25, total_tokens: 125 },
    })
    request.mockResolvedValueOnce(await reading()).mockResolvedValueOnce(await reading())
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    const result = await suggestPaperWriting(input)
    expect(result.score).toBe(4)
    expect(request).toHaveBeenCalledTimes(4)
    const promptEvents = info.mock.calls.filter(([tag]) => tag === '[ai-prompt-telemetry]')
    const dispatchEvents = info.mock.calls.filter(([tag]) => tag === '[paper-dispatch-watch]')
    expect(promptEvents).toHaveLength(flag === 'true' ? 3 : 0)
    expect(dispatchEvents).toHaveLength(flag === 'true' ? 1 : 0)
    expect(info).toHaveBeenCalledTimes(promptEvents.length + dispatchEvents.length)
    if (flag !== 'true') return
    const events = promptEvents.map(call => JSON.parse(call[1]))
    expect(events[0]).toMatchObject({ operation: 'read_writing', providerRequestCount: 2,
      actualInputTokens: 200, actualOutputTokens: 50, actualTotalTokens: 250, estimatedInputTokens: null })
    expect(events.slice(1)).toEqual(Array(2).fill(expect.objectContaining({
      feature: 'paper_writing', operation: 'single_grade', providerRequestCount: 1, actualTotalTokens: null,
    })))
    for (const secret of [classroomId, 'private-student-id', verifiedModel, 'Grace', 'double(n)', 'data:image']) {
      expect(JSON.stringify(info.mock.calls)).not.toContain(secret)
    }
  })

  it('reports partial handwriting attempts as unknown and never retries for a diagnostic', async () => {
    vi.stubEnv('PIKA_PAPER_USAGE_TELEMETRY_ENABLED', 'true')
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    request.mockResolvedValueOnce(read(answer)).mockRejectedValueOnce(new Error('private-error'))
    await suggestPaperWriting(input)
    expect(request).toHaveBeenCalledTimes(2)
    const promptEvents = info.mock.calls.filter(([tag]) => tag === '[ai-prompt-telemetry]')
    expect(promptEvents).toHaveLength(1)
    expect(JSON.parse(promptEvents[0][1])).toMatchObject({
      status: 'error', operation: 'read_writing', providerRequestCount: null, actualTotalTokens: null,
    })
    expect(JSON.stringify(info.mock.calls)).not.toContain('private-error')
  })

  it.each([
    ['false', 'true'], [undefined, 'true'], ['TRUE', 'true'], ['true', 'false'], ['true', 'FALSE'],
  ])('requires the exact feature opt-in and obeys the shared outbound gate (%s, %s)', async (enabled, outbound) => {
    vi.stubEnv('PIKA_PAPER_HANDWRITING_ENABLED', enabled)
    vi.stubEnv('PIKA_AI_API_ENABLED', outbound)
    expect(isPaperWritingAiEnabled()).toBe(false)
    expect(await suggestPaperWriting(input)).toMatchObject({ score: null, reason: 'Handwriting suggestions are unavailable.' })
    expect(access.roster).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
  })

  it('sends only ordered exact crops to the reader and uses the online rubric for two independent text-only grades', async () => {
    const secondPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==', 'base64')
    input.images = [png, secondPng]
    input.question = { ...question, testTitle: 'Practice Test for Ada' }
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read('def double(n):\n    return n*2'))
      .mockResolvedValueOnce(grade(4.2, 'Grace, the function doubles its input.'))
      .mockResolvedValueOnce(grade(4.1, 'The return is correct.'))
    expect(await suggestPaperWriting(input)).toEqual({
      responseText: answer, score: 4, feedback: 'G.H., the function doubles its input.', reason: null,
      provenance: { readerModel: verifiedModel, gradingModel: 'gpt-test-model' },
    })
    expect(access.enrolled).toHaveBeenCalledWith('classroom_id', classroomId)
    expect(access.roster).toHaveBeenCalledWith('classroom_id', classroomId)
    expect(access.profiles).toHaveBeenCalledWith('user_id', ['private-student-id'])
    expect(request).toHaveBeenCalledTimes(4)
    const [readerOne, readerTwo, gradeOne, gradeTwo] = request.mock.calls.map(([url, init]) => {
      expect(url).toBe('https://api.openai.com/v1/responses')
      expect(init.redirect).toBe('error')
      if (JSON.parse(init.body).input[1].content.some((part: { type: string }) => part.type === 'input_image')) {
        expect(init.cache).toBe('no-store')
      }
      expect(init.signal).toBeInstanceOf(AbortSignal)
      const data = JSON.parse(init.body)
      expect(data.store).toBe(false)
      return data
    })
    expect(readerOne.input[0].content).not.toBe(readerTwo.input[0].content)
    for (const reading of [readerOne, readerTwo]) {
      expect(reading.input[1].content).toEqual([
        { type: 'input_text', text: 'Read this handwritten python answer.' },
        ...input.images.map(image => ({ type: 'input_image', detail: 'high', image_url: 'data:image/png;base64,' + image.toString('base64') })),
      ])
      for (const privateValue of ['Ada', 'Grace', 'Practice Test', 'partial credit', 'private-student-id', classroomId]) {
        expect(JSON.stringify(reading)).not.toContain(privateValue)
      }
    }
    for (const [index, mark] of [gradeOne, gradeTwo].entries()) {
      const payload = JSON.stringify(mark)
      expect(payload).toContain('Practice Test for A.L.')
      expect(payload).toContain('award partial credit')
      expect(payload).toContain(index === 0 ? 'return n * 2' : 'return n*2')
      for (const privateValue of ['Ada', 'Grace', 'input_image', 'private-student-id', classroomId]) {
        expect(payload).not.toContain(privateValue)
      }
    }
  })

  it('fails closed when classroom names cannot be loaded', async () => {
    input.supabase = testRoster('private roster error').supabase
    expect(await suggestPaperWriting(input)).toMatchObject({
      score: null, reason: 'Could not check the classroom roster. Retry the suggestion.', retryable: true,
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('rejects oversized and invalid crop input before any provider requests', async () => {
    const oversized = Buffer.concat([png, Buffer.alloc(9 * 1024 * 1024)])
    for (const images of [[Buffer.from('%PDF-shuffled')], [oversized], Array(5).fill(png)]) {
      expect(await suggestPaperWriting({ ...input, images })).toMatchObject({
        score: null, reason: 'Check the answer region in the scan.',
      })
    }
    expect(request).not.toHaveBeenCalled()
  })

  it.each([
    ['a changed operator', 'def double(n):\n  return n * 2', 'def double(n):\n  return n / 2'],
    ['indentation that changes a Python block', 'for item in a:\n  if item:\n    return item', 'for item in a:\n  if item:\n  return item'],
    ['a changed string literal', 'def double(n):\n  return "two n"', 'def double(n):\n  return "twon"'],
  ])('holds %s and preserves the first literal reading', async (_, first, second) => {
    request.mockResolvedValueOnce(read(first)).mockResolvedValueOnce(read(second))
    expect(await suggestPaperWriting(input)).toMatchObject({
      responseText: first, reason: 'The two reads differ. Check the transcription.', score: null, feedback: '',
    })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([true, false])('grades both literal Java return variants for confirmation (semicolon first %s)', async ending => {
    input.language = 'java'
    input.question = javaQuestion
    const first = 'return n * 2' + (ending ? ';' : '')
    const second = 'return n * 2' + (ending ? '' : ';')
    request.mockResolvedValueOnce(read(first)).mockResolvedValueOnce(read(second))
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting(input)).toMatchObject({
      responseText: first, score: 4, reason: expect.stringMatching(/scan/), feedback: 'The function doubles its input.',
    })
    for (const [i, text] of [first, second].entries()) {
      const prompt = JSON.parse(request.mock.calls[i + 2][1].body)
      expect(JSON.stringify(prompt)).toContain(text)
      if (!text.endsWith(';')) expect(JSON.stringify(prompt)).not.toContain(text + ';')
    }
  })

  it('checks the final Java return before closing braces and checks both lengths', async () => {
    const code = 'int twice(int n) {\n  return n * 2\n}'
    const other = code.replace('2', '2;')
    input.language = 'java'
    input.question = javaQuestion
    request.mockResolvedValueOnce(read(code)).mockResolvedValueOnce(read(other))
    expect(await suggestPaperWriting({ ...input, question: { ...javaQuestion, responseMaxChars: code.length } }))
      .toMatchObject({ score: null, reason: expect.stringMatching(/limit/) })
    expect(request).toHaveBeenCalledTimes(2)
    request.mockResolvedValueOnce(read(code)).mockResolvedValueOnce(read(other))
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting(input)).toMatchObject({ score: 4, responseText: code, reason: expect.stringMatching(/scan/) })
  })

  it('allows division in a simple Java return without treating a comment as code', async () => {
    for (const [text, eligible] of [['return total / count', true], ['return total // count', false]] as const) {
      request.mockResolvedValueOnce(read(text)).mockResolvedValueOnce(read(text + ';'))
      if (eligible) request.mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
      expect(await suggestPaperWriting({ ...input, language: 'java', question: javaQuestion }))
        .toMatchObject({ score: eligible ? 4 : null, reason: expect.any(String) })
    }
    expect(request).toHaveBeenCalledTimes(6)
  })

  it.each(['Write in JavaScript.', 'Double the input.', 'Use Java or Python.', 'Convert Java to JavaScript.'])(
    'does not use the test title to extend provisional grading to %s', async questionText => {
      const mixed = { ...question, testTitle: 'Java and JavaScript', questionText, sampleSolution: null }
      request.mockResolvedValueOnce(read('return n * 2')).mockResolvedValueOnce(read('return n * 2;'))
      expect(await suggestPaperWriting({ ...input, language: 'java', question: mixed }))
        .toMatchObject({ score: null, reason: expect.stringMatching(/differ/) })
      expect(request).toHaveBeenCalledTimes(2)
    },
  )

  it.each([
    ['python', 'def twice(num):\n  return num * 2', 'def twice(nurn):\n  return nurn * 2', 'uncertain'],
    ['python', 'def halve(n):\n  return n // 2', 'def halve(m):\n  return m // 2', 'clear'],
    ['java', 'int ans = n * 2;\nreturn ans;', 'int res = n * 2;\nreturn res;', 'clear'],
    ['other', 'The loop visits every item in order.', 'The loop checks every item in order.', 'clear'],
  ] as const)('grades each plausible %s reading once and keeps the first for review', async (language, first, second, status) => {
    const prose = { ...question, responseMonospace: false, questionText: 'Explain the loop.', sampleSolution: null }
    input.question = language === 'java' ? javaQuestion : language === 'other' ? prose : question
    request.mockResolvedValueOnce(read(first, status)).mockResolvedValueOnce(read(second))
      .mockResolvedValueOnce(grade(4, 'First comment')).mockResolvedValueOnce(grade(4, 'Second comment'))
    expect(await suggestPaperWriting({ ...input, language })).toMatchObject({
      responseText: first, score: 4, reason: expect.stringMatching(/scan/), feedback: 'First comment',
    })
    expect(request).toHaveBeenCalledTimes(4)
    for (const [i, text] of [first, second].entries()) {
      const body = request.mock.calls[i + 2][1].body
      expect(body).toContain(JSON.stringify(text).slice(1, -1))
      expect(body).not.toContain('input_image')
    }
  })

  it.each([
    ['def twice(n):\n  return n * 2', 'def twice(m):\n  return n * 2'],
    ['total = a + b\nreturn total + c', 'c = a + b\nreturn c + c'],
    ['if a:\n  return a', 'if not a:\n  return a'],
    ['return abs(x)', 'return sum(x)'],
    ['return n1 + n1', 'return n2 + n2'],
    ['if test:\n  return True', 'if test:\n  return False'],
  ])('refuses inconsistent substitutions and changes to code semantics (%s)', async (first, second) => {
    request.mockResolvedValueOnce(read(first)).mockResolvedValueOnce(read(second))
    expect(await suggestPaperWriting(input)).toMatchObject({ score: null, feedback: '' })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['The condition !ready exits the loop early.', 'The condition ready exits the loop early.'],
    ['Loop while a and b are true.', 'Loop while a or b are true.'],
    ['The loop uses XoR to combine flags.', 'The loop uses OR to combine flags.'],
  ])('holds logical operators in prose before grading (%s)', async (first, second) => {
    request.mockResolvedValueOnce(read(first)).mockResolvedValueOnce(read(second))
    expect(await suggestPaperWriting({ ...input, language: 'other',
      question: { ...question, questionText: 'Explain the loop.', sampleSolution: null, responseMonospace: false },
    })).toMatchObject({ responseText: first, score: null, feedback: '' })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each(['The loop never visits each item.', 'The loop visits 9 items.', 'A completely different response.'])(
    'does not grade conflicting prose (%s)', async text => {
      request.mockResolvedValueOnce(read('The loop always visits each item.')).mockResolvedValueOnce(read(text))
      expect(await suggestPaperWriting({ ...input, language: 'other',
        question: { ...question, questionText: 'Explain the loop.', sampleSolution: null, responseMonospace: false },
      })).toMatchObject({ score: null })
      expect(request).toHaveBeenCalledTimes(2)
    },
  )

  it.each([[3, 4], [0, 0]])('holds distinct readings when marks are %s and %s', async (a,b) => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read('def double(m):\n  return m * 2'))
      .mockResolvedValueOnce(grade(a)).mockResolvedValueOnce(grade(b))
    expect(await suggestPaperWriting(input)).toMatchObject({ score: null, feedback: '', responseText: answer })
    expect(request).toHaveBeenCalledTimes(4)
  })

  it('requires two clear readings for non-code questions', async () => {
    request.mockResolvedValueOnce(read(answer, 'uncertain')).mockResolvedValueOnce(read(answer))
    expect(await suggestPaperWriting({ ...input, question: { ...question, responseMonospace: false } }))
      .toMatchObject({ score: null, feedback: '' })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['while (n > 0)', 'while (n > 0);'],
    ['return n + 2;', 'return n - 2'],
    ['int a = n; // comment\nreturn a;', 'int b = n; // comment\nreturn b;'],
    ['return n; // note', 'return n; // note;'],
    ['return n;\nmore()', 'return n\nmore()'],
    ['return n', 'return n;;'],
    ['return n > 0 ? 1 : 0;', 'return n >= 0 ? 1 : 0'],
  ])('does not guess at Java control flow or changed expressions (%s)', async (first, second) => {
    input.language = 'java'
    input.question = javaQuestion
    request.mockResolvedValueOnce(read(first)).mockResolvedValueOnce(read(second))
    expect(await suggestPaperWriting(input)).toMatchObject({ score: null, feedback: '' })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('leaves two blank readings for the teacher to confirm', async () => {
    request.mockResolvedValueOnce(read('', 'blank')).mockResolvedValueOnce(read('', 'blank'))
    expect(await suggestPaperWriting(input)).toMatchObject({
      responseText: '', score: null, feedback: '', reason: 'Confirm whether the answer is blank.',
    })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each(['python', 'java'] as const)('offers a provisional %s mark only with a scan check', async language => {
    const text = language === 'java' ? 'return n * 2;' : answer
    request.mockResolvedValueOnce(read(text, 'uncertain')).mockResolvedValueOnce(read(text))
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting({ ...input, language, question: language === 'java' ? javaQuestion : question })).toMatchObject({
      responseText: text, score: 4, feedback: 'The function doubles its input.', reason: expect.stringMatching(/scan/),
    })
    expect(request).toHaveBeenCalledTimes(4)
  })

  it.each([
    ['clear', 'def double(n):\n  return n * 3'], ['blank', ''],
  ] as const)('holds an uncertain read without a matching clear one (%s)', async (status, text) => {
    request.mockResolvedValueOnce(read(answer, 'uncertain')).mockResolvedValueOnce(read(text, status))
    expect(await suggestPaperWriting(input)).toMatchObject({ responseText: answer, score: null, feedback: '' })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([[4, 3], [0, 0]])('does not offer a provisional mark on %s and %s', async (a, b) => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer, 'uncertain'))
      .mockResolvedValueOnce(grade(a)).mockResolvedValueOnce(grade(b))
    expect(await suggestPaperWriting(input)).toMatchObject({ score: null, feedback: '', reason: expect.any(String) })
    expect(request).toHaveBeenCalledTimes(4)
  })

  it.each(['Ada', 'Hopper', '4165551234'])('withholds drafts changed by the classroom privacy filter (%s)', async identifier => {
    const privateAnswer = 'return "' + identifier + '"'
    request.mockResolvedValueOnce(read(privateAnswer)).mockResolvedValueOnce(read(privateAnswer))
    expect(await suggestPaperWriting(input)).toMatchObject({
      responseText: '', score: null, reason: 'Privacy filtering changes the transcription. Read the scan and enter a mark.',
    })
    expect(request).toHaveBeenCalledTimes(2)
  })

  const javaKey = 'Accept equivalent approaches such as Math.max. Give partial credit.'
  const pythonSample = 'for ch in text:\n    if ch in "0123456789":\n        count += 1'

  it.each([
    ['java', { answerKey: javaKey }, 'the standard maximum function', 'Math.max'],
    ['python', { sampleSolution: pythonSample }, 'range(10)', '0123456789'],
  ] as const)('keeps the %s teacher example useful without sending a roster token or digit run', async (language, fields, expected, blocked) => {
    const original = Object.freeze({ ...question, ...fields })
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting({ ...input, language, question: original })).toMatchObject({ score: 4 })
    expect(request).toHaveBeenCalledTimes(4)
    for (const [, init] of request.mock.calls.slice(2)) {
      expect(init.body).toContain(expected)
      expect(init.body).not.toContain(blocked)
    }
  })

  it.each([
    ['java', { answerKey: javaKey + ' Max submitted this.' }],
    ['java', { answerKey: 'Email such as Math.max@example.org' }],
    ['java', { answerKey: 'Use Math.max(x,y).' }],
    ['other', { answerKey: javaKey }],
    ['python', { sampleSolution: 'str = input()\n' + pythonSample }],
    ['python', { sampleSolution: 'map = {}\n' + pythonSample }],
    ['python', { sampleSolution: 'range = 2\n' + pythonSample }],
    ['python', { sampleSolution: 'doc = """\n' + pythonSample + '\n"""' }],
    ['python', { sampleSolution: 'student_id = "0123456789"' }],
    ['python', { sampleSolution: pythonSample.replace('0123456789', '0123456788') }],
    ['python', { sampleSolution: pythonSample, referenceAnswers: ['Max'] as string[] }],
    ['python', { sampleSolution: pythonSample, questionText: 'Ask Ada.' }],
  ] as const)('holds unsafe or unsupported %s materials before text grading', async (language, fields) => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
    const result = await suggestPaperWriting({ ...input, language, question: { ...question, ...fields } })
    expect(result).toMatchObject({ score: null, reason: expect.stringContaining('grading materials') })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([['java', javaKey], ['python', pythonSample]] as const)('never rewrites a %s student transcription', async (language, text) => {
    request.mockResolvedValueOnce(read(text)).mockResolvedValueOnce(read(text))
    expect(await suggestPaperWriting({ ...input, language })).toMatchObject({
      responseText: '', score: null, reason: expect.stringContaining('transcription'),
    })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('leaves code altered by privacy filtering in the key for teacher marking', async () => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
    const suggestion = await suggestPaperWriting({ ...input, question: { ...question, sampleSolution: 'return 4165551234' } })
    expect(suggestion).toMatchObject({ responseText: answer, score: null, reason: 'Privacy filtering changes the grading materials. Mark this answer in review.' })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('does not generate different references for each unkeyed paper', async () => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
    const suggestion = await suggestPaperWriting({ ...input, question: { ...question, answerKey: null } })
    expect(suggestion).toMatchObject({ responseText: answer, score: null, reason: expect.stringMatching(/reference/) })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('uses a previously validated common reference for an unkeyed paper', async () => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    const suggestion = await suggestPaperWriting({ ...input, question: { ...question, answerKey: null, referenceAnswers: [answer] } })
    expect(suggestion.score).toBe(4)
    expect(request).toHaveBeenCalledTimes(4)
  })

  it('holds drafts beyond the question’s authored answer length', async () => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
    const suggestion = await suggestPaperWriting({ ...input, question: { ...question, responseMaxChars: 20 } })
    expect(suggestion).toMatchObject({ responseText: answer, score: null, reason: expect.stringContaining('answer limit') })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each([
    [3, 4, 'The two marks differ. Check the rubric.'],
    [0, 0, 'Check for partial credit before giving zero.'],
  ])('holds uncertain marks with no speculative feedback (%s, %s)', async (first, second, reason) => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
      .mockResolvedValueOnce(grade(first)).mockResolvedValueOnce(grade(second))
    expect(await suggestPaperWriting(input)).toMatchObject({ responseText: answer, score: null, reason, feedback: '' })
    expect(request).toHaveBeenCalledTimes(4)
  })

  describe('paper dispatch watch', () => {
    const watch = () => {
      const info = vi.spyOn(console, 'info').mockImplementation(() => {})
      return () => info.mock.calls.filter(([tag]) => tag === '[paper-dispatch-watch]')
        .map(([, value]) => JSON.parse(value))
    }

    beforeEach(() => {
      vi.stubEnv('PIKA_PAPER_USAGE_TELEMETRY_ENABLED', 'true')
      vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '4')
    })
    afterEach(() => { vi.restoreAllMocks() })

    it('counts both image reads and both marks without publishing content or identifiers', async () => {
      const events = watch()
      request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
        .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
      expect((await suggestPaperWriting(input)).score).toBe(4)
      expect(request).toHaveBeenCalledTimes(4)
      expect(events()).toEqual([{
        openAiImage: 2, openAiText: 2, deepSeekText: 0, attempts: 4, limit: 4,
        httpFailures: 0, transportFailures: 0, overLimit: false,
      }])
    })

    it('observes attempts even when no draft can be saved and does not retry', async () => {
      const events = watch()
      vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '1')
      request.mockRejectedValueOnce(new Error('private student text'))
        .mockResolvedValueOnce(new Response('private diagnostics', { status: 503 }))
      expect(await suggestPaperWriting(input)).toMatchObject({ score: null, retryable: true })
      expect(request).toHaveBeenCalledTimes(2)
      expect(events()).toEqual([{
        openAiImage: 2, openAiText: 0, deepSeekText: 0, attempts: 2, limit: 1,
        httpFailures: 1, transportFailures: 1, overLimit: true,
      }])
    })

    it('reports the actual fallback and incomplete response retry without changing the grade', async () => {
      const events = watch()
      vi.stubEnv('DEEPSEEK_API_KEY', 'mock-only')
      const fallbackGrade = { score: 4, feedback: 'The function doubles its input.' }
      function queueResponses() {
        request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
          .mockResolvedValueOnce(Response.json({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }))
          .mockResolvedValueOnce(grade(4))
          .mockResolvedValueOnce(Response.json({ error: { code: 'project_spend_limit_exceeded' } }, { status: 429 }))
          .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(fallbackGrade) } }] }))
      }
      vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '')
      queueResponses()
      const unobserved = await suggestPaperWriting(input)
      expect(events()).toEqual([])
      expect(request).toHaveBeenCalledTimes(6)
      request.mockClear()
      vi.stubEnv('PIKA_PAPER_DISPATCH_REVIEW_LIMIT', '4')
      queueResponses()
      const result = await suggestPaperWriting(input)
      expect(request).toHaveBeenCalledTimes(6)
      expect(events()).toEqual([{
        openAiImage: 2, openAiText: 3, deepSeekText: 1, attempts: 6, limit: 4,
        httpFailures: 1, transportFailures: 0, overLimit: true,
      }])
      expect(result).toEqual(unobserved)
    })

    it('counts only dispatched requests when the stop changes before a retry', async () => {
      const events = watch()
      request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
        .mockImplementationOnce(async () => {
          const response = Response.json({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })
          await Promise.resolve()
          vi.stubEnv('PIKA_AI_API_ENABLED', 'false')
          return response
        })
        .mockResolvedValueOnce(grade(4))
      expect((await suggestPaperWriting(input)).score).toBeNull()
      expect(request).toHaveBeenCalledTimes(4)
      expect(events()).toEqual([{
        openAiImage: 2, openAiText: 2, deepSeekText: 0, attempts: 4, limit: 4,
        httpFailures: 0, transportFailures: 0, overLimit: false,
      }])
    })

    it('distinguishes direct DeepSeek grading from image reads', async () => {
      const events = watch()
      vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'deepseek')
      vi.stubEnv('DEEPSEEK_API_KEY', 'mock-only')
      const mark = () => Response.json({ choices: [{
        finish_reason: 'stop',
        message: { content: JSON.stringify({ score: 4, feedback: 'The function doubles its input.' }) },
      }] })
      request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
        .mockResolvedValueOnce(mark()).mockResolvedValueOnce(mark())
      await suggestPaperWriting(input)
      expect(request).toHaveBeenCalledTimes(4)
      expect(events()).toEqual([{
        openAiImage: 2, openAiText: 0, deepSeekText: 2, attempts: 4, limit: 4,
        httpFailures: 0, transportFailures: 0, overLimit: false,
      }])
    })

    it('keeps the global stop and input checks ahead of dispatch', async () => {
      const events = watch()
      await suggestPaperWriting({ ...input, images: [] })
      vi.stubEnv('PIKA_AI_API_ENABLED', 'false')
      await suggestPaperWriting(input)
      expect(request).not.toHaveBeenCalled()
      expect(events()).toEqual([])
    })
  })

  it('reports transient partial failures without forwarding provider diagnostics', async () => {
    request.mockResolvedValueOnce(read(answer))
      .mockResolvedValueOnce(new Response('private provider error', { status: 503 }))
    expect(await suggestPaperWriting(input)).toMatchObject({
      responseText: answer, score: null, retryable: true,
      reason: 'Could not complete both handwriting reads. Retry or read the scan.',
    })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('keeps invalid provider output retryable without saving a partial mark', async () => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
      .mockResolvedValueOnce(wrappedOutput({ unknown: 'private provider error' })).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting(input)).toMatchObject({
      responseText: answer, score: null, feedback: '', retryable: true,
      reason: 'Could not complete grading. Retry or mark in review.',
    })
    expect(request).toHaveBeenCalledTimes(4)
  })

  it('rechecks the outbound gate before follow-on grading', async () => {
    request.mockResolvedValueOnce(read(answer)).mockImplementationOnce(async () => {
      vi.stubEnv('PIKA_AI_API_ENABLED', 'false')
      return read(answer)
    })
    expect(await suggestPaperWriting(input)).toMatchObject({
      responseText: answer, score: null, reason: 'Handwriting suggestions are unavailable.',
    })
    expect(request).toHaveBeenCalledTimes(2)
  })
  it.each([
    ['python', answer, answer],
    ['python', 'if age < 12\n  return 6\nelse\n  return 7', 'if age < 12:\n  return 6\nelse:\n  return 7'],
    ['java', 'int total = 0;\nreturn total;', 'int total = 0;\nreturn total;'],
  ] as const)('requires confirmation when both %s readings are uncertain but agree on the algorithm', async (language, a, b) => {
    request.mockResolvedValueOnce(read(a, 'uncertain')).mockResolvedValueOnce(read(b, 'uncertain'))
      .mockResolvedValueOnce(grade(3)).mockResolvedValueOnce(grade(3))
    const result = await suggestPaperWriting({ ...input, language, question: language === 'java' ? javaQuestion : question })
    expect(result).toMatchObject({ responseText:a, score:3, reason: expect.stringContaining('scan') })
    expect(request).toHaveBeenCalledTimes(4)
  })
  it.each([
    [answer, 'def double(n):\n  return n * 3'],
    ['if x <= 1:\n  return 1', 'if x < 1:\n  return 1'],
    ['if x:\n  return 1', 'if x:\nreturn 1'],
    ['return 1','return 1'], ['def f(x):\n  return ???','def f(x):\n  return ???'],
    ['# try this\nreturn n', '# try this\nreturn n'],
  ])('holds incomplete or materially different uncertain code (%s)', async (a,b) => {
    request.mockResolvedValueOnce(read(a,'uncertain')).mockResolvedValueOnce(read(b,'uncertain'))
    expect(await suggestPaperWriting(input)).toMatchObject({ score:null, feedback:'' })
    expect(request).toHaveBeenCalledTimes(2)
  })
  it('keeps even agreeing reads provisional after a crop adjustment', async () => {
    request.mockResolvedValueOnce(read(answer)).mockResolvedValueOnce(read(answer))
      .mockResolvedValueOnce(grade(3)).mockResolvedValueOnce(grade(3))
    expect(await suggestPaperWriting({ ...input, adjustedCrop:true })).toMatchObject({ score:3, reason:expect.stringContaining('scan') })
  })

  const countDigits = { ...question, questionText: 'Write a Python function count_digits(text) to count digit characters.' }
  const membership = (digits: string) => 'count = 0\nfor ch in text:\n  if ch in "' + digits + '":\n    count += 1\nreturn count'
  it.each([['123456789', 'range(1, 10)'],['0123456789','range(10)']])(
    'keeps the literal draft local, preserving omissions in the grading copy (%s)', async (digits, expression) => {
      const text = membership(digits)
      request.mockResolvedValueOnce(read(text)).mockResolvedValueOnce(read(text))
        .mockResolvedValueOnce(grade(3)).mockResolvedValueOnce(grade(3))
      const result = await suggestPaperWriting({ ...input, question: countDigits })
      expect(result).toMatchObject({ responseText:text, score:3, reason:expect.stringContaining('scan') })
      expect(request).toHaveBeenCalledTimes(4)
      for (const [,opts] of request.mock.calls.slice(2)) {
        expect(opts.body).not.toContain(digits)
        expect(opts.body).toContain(expression)
      }
    })
  it.each([
    membership('123456788'), membership('123456789') + '\nstudent = "Ada"',
    membership('0123456789') + '\nother = 123456789', 'if ch in "123456789":\n  print(ch)',
    's = """\n' + membership('0123456789') + '\n"""', 'map = 1\n' + membership('0123456789'),
    membership('0123456789').replace('if ch', 'if id'),
  ])('never exempts arbitrary digits, names, or unsupported contexts (%s)', async text => {
    request.mockResolvedValueOnce(read(text)).mockResolvedValueOnce(read(text))
    expect(await suggestPaperWriting({ ...input, question:countDigits })).toMatchObject({ score:null, responseText:'' })
    expect(request).toHaveBeenCalledTimes(2)
  })
  it('does not reveal digits if the readings disagree about the literal', async () => {
    request.mockResolvedValueOnce(read(membership('123456789'))).mockResolvedValueOnce(read(membership('0123456789')))
    expect(await suggestPaperWriting({ ...input, question:countDigits })).toMatchObject({ score:null, responseText:'' })
    expect(request).toHaveBeenCalledTimes(2)
  })
  const flat = 'n = 0\nfor c in word:\nif c in "123456789":\n    n = n + 1\n  return'
  const loop = 'n = 0\nfor c in word:\n  if c.isdigit():\n    n += 1\nreturn n'
  const shifted = loop.replaceAll('\n', '\n  ')
  it('checks flat digit membership separately from indentation and keeps a bare return bare', async () => {
    request.mockResolvedValueOnce(read(flat,'uncertain'))
      .mockResolvedValueOnce(read(flat.replace('\nif', '\n  if').replace('  return','return').replaceAll('"', "'"),'uncertain'))
      .mockResolvedValueOnce(grade(3)).mockResolvedValueOnce(grade(3))
    const result = await suggestPaperWriting({ ...input, question: countDigits })
    expect(result).toMatchObject({ responseText:flat, score:3, reason:expect.stringMatching(/return.*scan/i) })
    for (const [,opts] of request.mock.calls.slice(2)) {
      expect(opts.body).not.toContain('123456789')
      expect(opts.body).toContain('range(1, 10)')
      expect(opts.body).not.toContain('return n')
    }
  })
  it.each(['clear','uncertain'] as const)('preserves both literal %s indentation variants and requires review', async status => {
    request.mockResolvedValueOnce(read(shifted,status)).mockResolvedValueOnce(read(loop,status))
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting(input)).toMatchObject({responseText:shifted,score:4,reason:expect.stringMatching(/indentation.*scan/i)})
    for (const [i,code] of [shifted,loop].entries()) {
      expect(request.mock.calls[i+2][1].body).toContain(JSON.stringify(code).slice(1,-1))
    }
  })
  it.each(['clear','uncertain'] as const)('keeps partial loop solutions provisional (%s)', async status => {
    for (const text of [loop.replace('return n','return'), loop.split('\nreturn')[0]]) {
      request.mockResolvedValueOnce(read(text,status)).mockResolvedValueOnce(read(text,status))
        .mockResolvedValueOnce(grade(2)).mockResolvedValueOnce(grade(2))
      expect(await suggestPaperWriting(input)).toMatchObject({responseText:text,score:2,reason:expect.stringMatching(/return.*scan/i)})
    }
  })
  it.each([flat.replace('123456789','123456780'),flat.replace('if c','if staffId'),flat+'\nAda',flat+'\nnumber = 876543210'])(
    'never relaxes unrelated identifier checks on flat code (%s)', async text => {
      request.mockResolvedValueOnce(read(text)).mockResolvedValueOnce(read(text))
      expect(await suggestPaperWriting({ ...input, question:countDigits })).toMatchObject({score:null,responseText:''})
      expect(request).toHaveBeenCalledTimes(2)
    })
  it.each([shifted.replace('+=','-='), shifted.replace('return n','return'), shifted.replace('isdigit','isalpha'),
    shifted.replace('1','2'), shifted.replace('if','if not'), shifted.replace('return n','return ?'), shifted.replace('n += 1','pass')])(
    'rejects changes beyond indentation (%s)', async text => {
      request.mockResolvedValueOnce(read(text,'uncertain')).mockResolvedValueOnce(read(loop,'uncertain'))
      expect(await suggestPaperWriting(input)).toMatchObject({score:null})
      expect(request).toHaveBeenCalledTimes(2)
    })
  it('holds disputed scores after an indentation difference', async () => {
    request.mockResolvedValueOnce(read(loop,'uncertain')).mockResolvedValueOnce(read(shifted,'uncertain'))
      .mockResolvedValueOnce(grade(3)).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting(input)).toMatchObject({score:null,reason:expect.stringContaining('marks differ')})
    expect(request).toHaveBeenCalledTimes(4)
  })
  it.each(['[unclear]', '(illegible)', '[unknown]', '[ unclear ]', '[unreadable]', '( Unreadable )', '...', '?'])(
    'blocks unreadable %s in otherwise matching Python loops', async marker => {
      const text = loop.replace('+= 1', '+= ' + marker).replace('return n','return')
      request.mockResolvedValueOnce(read(text,'uncertain')).mockResolvedValueOnce(read(text.replace('return','  return'),'uncertain'))
      expect(await suggestPaperWriting(input)).toMatchObject({score:null})
      expect(request).toHaveBeenCalledTimes(2)
    })
  it.each([true,false])('scopes Python loop instructions to the coding cache (coding %s)', async responseMonospace => {
    request.mockResolvedValueOnce(read('', 'blank')).mockResolvedValueOnce(read('', 'blank'))
    await suggestPaperWriting({...input, question:{...question,responseMonospace}})
    for (const [,opts] of request.mock.calls) {
      expect(JSON.parse(opts.body).input[0].content.includes('any missing return value')).toBe(responseMonospace)
    }
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('preserves Java v5 comparison of spaced array indices', async () => {
    const code = 'int n = array[ unknown ];\nreturn n;'
    request.mockResolvedValueOnce(read(code,'uncertain')).mockResolvedValueOnce(read(code,'uncertain'))
      .mockResolvedValueOnce(grade(3)).mockResolvedValueOnce(grade(3))
    expect(await suggestPaperWriting({ ...input, language:'java', question:javaQuestion }))
      .toMatchObject({score:3,reason:expect.stringContaining('scan')})
  })
  it.each([
    ['retun', 'return', 'uncertain'], ['return', 'retrun', 'clear'],
    ['retrn', 'retrn', 'clear'], ['retur', 'return', 'uncertain'],
  ] as const)('keeps the literal final keyword %s / %s provisional (%s)', async (a,b,status) => {
    const first = shifted.replace('return n', a+' n')
    const second = (a === b ? shifted : loop).replace('return n', b+' n')
    request.mockResolvedValueOnce(read(first,status)).mockResolvedValueOnce(read(second,status))
      .mockResolvedValueOnce(grade(4)).mockResolvedValueOnce(grade(4))
    const result = await suggestPaperWriting(input)
    expect(result).toMatchObject({responseText:first,score:4,reason:expect.stringMatching(/return.*scan/i)})
    for (const [i,text] of [first,second].entries()) {
      expect(request.mock.calls[i+2][1].body).toContain(JSON.stringify(text).slice(1,-1))
    }
  })
  it.each(['retun x','retun n + 1','retun','returning n','yield n','turn n','retun(n)','retun = n'])(
    'keeps a different final operation or value on hold (%s)', async tail => {
      request.mockResolvedValueOnce(read(loop,'uncertain'))
        .mockResolvedValueOnce(read(shifted.replace('return n',tail),'uncertain'))
      expect(await suggestPaperWriting(input)).toMatchObject({score:null})
      expect(request).toHaveBeenCalledTimes(2)
    })
  it.each([
    [loop,shifted.replace('+=','-=').replace('return','retun')],
    [loop.replace('word','retun'),loop.replace('word','retun').replace('return','retun')],
    [loop,loop.replace('if c','if not c').replace('return','retun')],
    [loop,loop.replace('return','retun').replace('1','[unknown]')],
  ])('does not combine spelling with a second discrepancy or identifier collision', async (a,b) => {
    request.mockResolvedValueOnce(read(a,'uncertain')).mockResolvedValueOnce(read(b,'uncertain'))
    expect(await suggestPaperWriting(input)).toMatchObject({score:null})
    expect(request).toHaveBeenCalledTimes(2)
  })
  it('requires equal positive grades after a spelling discrepancy', async () => {
    request.mockResolvedValueOnce(read(loop)).mockResolvedValueOnce(read(loop.replace('return','retun')))
      .mockResolvedValueOnce(grade(3)).mockResolvedValueOnce(grade(4))
    expect(await suggestPaperWriting(input)).toMatchObject({score:null,reason:expect.stringContaining('marks differ')})
    expect(request).toHaveBeenCalledTimes(4)
  })

})
