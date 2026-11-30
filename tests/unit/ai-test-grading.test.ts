import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildTestOpenResponseBatchSystemPrompt,
  buildTestOpenResponseBatchUserPrompt,
  buildTestOpenResponsePreparedContext,
  buildTestOpenResponseSingleUserPrompt,
  buildTestOpenResponseReferenceCacheKey,
  normalizeTestOpenResponseReferenceAnswers,
  prepareTestOpenResponseGradingContext,
  resolveReusableTestOpenResponseReferenceAnswers,
  suggestTestOpenResponseGradeWithContext,
  suggestTestOpenResponseGradesBatch,
  suggestTestOpenResponseGradesBatchWithContext,
  suggestTestOpenResponseGrade,
} from '@/lib/ai-test-grading'
import { buildAiSanitizationContext } from '@/lib/ai-sanitization'
import { GRADE_11CS_JAVA_CODEHS_PROMPT_GUIDELINE } from '@/lib/test-ai-prompt-guideline'

describe('suggestTestOpenResponseGrade', () => {
  const originalApiKey = process.env.DEEPSEEK_API_KEY

  beforeEach(() => {
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'deepseek')
    process.env.DEEPSEEK_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    process.env.DEEPSEEK_API_KEY = originalApiKey
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('grades against teacher answer key when provided', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 4.25, "feedback": "Good start. Add one more key detail."}' }, finish_reason: 'stop' }],
      }),
    })

    const suggestion = await suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      responseText: 'Water moves to balance concentration.',
      maxPoints: 5,
      answerKey: 'Water moves across a semi-permeable membrane from low solute to high solute concentration.',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(suggestion).toMatchObject({
      score: 4,
      feedback: 'Good start. Add one more key detail.',
      model: 'deepseek-flash',
      grading_basis: 'teacher_key',
      reference_answers: [],
    })
  })

  it('generates references when teacher answer key is missing', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"reference_answers":["Defines osmosis accurately.","Mentions membrane and concentration gradient."]}' }, finish_reason: 'stop' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"score": 3.5, "feedback": "You captured the core idea. Add membrane details for full marks."}' }, finish_reason: 'stop' }],
        }),
      })

    const suggestion = await suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      responseText: 'Water moves from low to high concentration.',
      maxPoints: 5,
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(suggestion.grading_basis).toBe('generated_reference')
    expect(suggestion.reference_answers).toEqual([
      'Defines osmosis accurately.',
      'Mentions membrane and concentration gradient.',
    ])
    expect(suggestion.score).toBe(4)
  })

  it('reuses provided reference answers without generating new ones', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 4, "feedback": "Accurate core idea with good specificity. Add one edge case."}' }, finish_reason: 'stop' }],
      }),
    })

    const suggestion = await suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      responseText: 'Water moves through a semipermeable membrane.',
      maxPoints: 5,
      referenceAnswers: [
        'Defines osmosis accurately.',
        'Mentions semipermeable membrane and concentration gradient.',
      ],
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(suggestion.grading_basis).toBe('generated_reference')
    expect(suggestion.reference_answers).toEqual([
      'Defines osmosis accurately.',
      'Mentions semipermeable membrane and concentration gradient.',
    ])
  })

  it('uses coding-specific grading rubric when response is marked monospace', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"reference_answers":["Uses an array and iterates once with O(n) complexity."]}' }, finish_reason: 'stop' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"score": 9, "feedback": "Strong logic and readable structure. Add edge-case handling for full marks."}' }, finish_reason: 'stop' }],
        }),
      })

    await suggestTestOpenResponseGrade({
      testTitle: 'Coding Test',
      questionText: 'Write a function to find duplicates.',
      responseText: 'function findDups(items) { ... }',
      maxPoints: 10,
      responseMonospace: true,
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const gradingRequest = fetchMock.mock.calls[1]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))
    const systemPrompt = gradingBody.messages?.[0]?.content as string

    expect(systemPrompt).toContain('This is a coding response.')
    expect(systemPrompt).toContain('award high partial credit')
    expect(systemPrompt).toContain('Forgive one small formatting/style issue.')
    expect(systemPrompt).toContain('two or more minor formatting issues or one major formatting issue')
    expect(systemPrompt).toContain('Cap any readability/style deduction at 2 points for this question.')
    expect(systemPrompt).toContain('CodeHS')
    expect(systemPrompt).toContain('ConsoleProgram')
    expect(systemPrompt).toContain('If score buckets are not provided, output one whole-number score only.')
    expect(systemPrompt).toContain('Feedback must be 2 or 3 sentences total.')
    expect(systemPrompt).toContain('if the score is less than 10, feedback should include one concrete improvement needed for full marks')
    expect(systemPrompt).toContain('sentence starting with "Strength:"')
    expect(systemPrompt).toContain('sentence starting with "Next Step:"')
    expect(systemPrompt).toContain('sentence starting with "Improve:"')
  })

  it('uses a capped one-point readability deduction on 5-point coding questions', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 4, "feedback": "Strength: Correct logic. Next Step: improve indentation. Improve: Reformat nested blocks for full marks."}' }, finish_reason: 'stop' }],
      }),
    })

    await suggestTestOpenResponseGrade({
      testTitle: 'Coding Test',
      questionText: 'Write a method that counts vowels.',
      responseText: 'public int countVowels(String s) { return 0; }',
      maxPoints: 5,
      answerKey: 'Loops through the string and counts vowels.',
      responseMonospace: true,
    })

    const gradingRequest = fetchMock.mock.calls[0]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))
    const systemPrompt = gradingBody.messages?.[0]?.content as string

    expect(systemPrompt).toContain('Cap any readability/style deduction at 1 point for this question.')
  })

  it('includes sample solutions as secondary grading context', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 5, "feedback": "Strength: Strong logic. Next Step: keep naming consistent."}' }, finish_reason: 'stop' }],
      }),
    })

    await suggestTestOpenResponseGrade({
      testTitle: 'Unit 3 Test',
      questionText: 'Implement formatName.',
      responseText: 'return first + " " + last;',
      maxPoints: 5,
      answerKey: 'Returns the name in first last format.',
      sampleSolution:
        'public String formatName(String name) {\n  int comma = name.indexOf(",");\n  return name.substring(comma + 2) + " " + name.substring(0, comma);\n}',
      responseMonospace: true,
    })

    const gradingRequest = fetchMock.mock.calls[0]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))
    const userPrompt = gradingBody.messages?.[1]?.content as string

    expect(userPrompt).toContain('Teacher answer key:')
    expect(userPrompt).toContain('Sample solution (one valid approach, not a required exact match):')
    expect(userPrompt).toContain('formatName')
  })

  it('uses a compact bulk profile for coding prompts', () => {
    const manual = buildTestOpenResponsePreparedContext({
      testTitle: 'Coding Test',
      questionText: 'Write a method that counts vowels.',
      maxPoints: 5,
      answerKey: 'Loops through the string and counts vowels.',
      sampleSolution: 'public int countVowels(String s) { return 0; }',
      responseMonospace: true,
      promptProfile: 'manual',
    })
    const bulk = buildTestOpenResponsePreparedContext({
      testTitle: 'Coding Test',
      questionText: 'Write a method that counts vowels.',
      maxPoints: 5,
      answerKey: 'Loops through the string and counts vowels.',
      sampleSolution: 'public int countVowels(String s) { return 0; }',
      responseMonospace: true,
      promptProfile: 'bulk',
    })

    expect(manual.systemPrompt.length).toBeGreaterThan(bulk.systemPrompt.length)
    expect(manual.promptMetrics.totalChars).toBeGreaterThan(bulk.promptMetrics.totalChars)
    expect(manual.systemPrompt).toContain('award high partial credit')
    expect(bulk.systemPrompt).not.toContain('award high partial credit')
    expect(bulk.systemPrompt).toContain('Award strong partial credit')
  })

  it('omits sample solution in bulk mode when an answer key exists', () => {
    const prepared = buildTestOpenResponsePreparedContext({
      testTitle: 'Unit 3 Test',
      questionText: 'Implement formatName.',
      maxPoints: 5,
      answerKey: 'Returns the name in first last format.',
      sampleSolution: 'public String formatName(String name) { return name; }',
      responseMonospace: true,
      promptProfile: 'bulk',
    })

    const userPrompt = buildTestOpenResponseSingleUserPrompt(prepared, 'return first + " " + last;')
    expect(prepared.sampleSolutionIncluded).toBe(false)
    expect(userPrompt).not.toContain('Sample solution (one valid approach, not a required exact match):')
  })

  it('maps score to nearest bucket when score buckets are provided', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 5, "feedback": "Strength: Good core idea. Next Step: tighten your explanation. Improve: Add membrane detail for full marks."}' }, finish_reason: 'stop' }],
      }),
    })

    const suggestion = await suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      responseText: 'Water moves to balance concentration.',
      maxPoints: 10,
      answerKey: 'Water moves across a semipermeable membrane down its concentration gradient.',
      scoreBuckets: [0, 2, 4, 6, 8, 10],
    })

    expect(suggestion.score).toBe(6)
  })

  it('uses prompt guideline override when provided', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 3, "feedback": "Use loop invariant language and include one dry-run."}' }, finish_reason: 'stop' }],
      }),
    })

    await suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain insertion sort.',
      responseText: 'It inserts each item into the sorted part.',
      maxPoints: 5,
      answerKey: 'Insertion sort grows a sorted prefix by inserting each next element into its correct spot.',
      promptGuidelineOverride: 'Feedback must be exactly 1 sentence.',
    })

    const gradingRequest = fetchMock.mock.calls[0]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))
    const systemPrompt = gradingBody.messages?.[0]?.content as string

    expect(systemPrompt).toContain('Teacher grading guideline:')
    expect(systemPrompt).toContain('If score buckets are provided, choose the nearest bucket exactly.')
    expect(systemPrompt).toContain('Feedback must be exactly 1 sentence.')
    expect(systemPrompt).toContain('sentence starting with "Strength:"')
    expect(systemPrompt).toContain('Additional teacher instructions:')
  })

  it('uses structured output with minimal reasoning and the single-response output cap', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{
          message: { content: JSON.stringify({ score: 4, feedback: 'Clear explanation with one missing detail.' }) },
          finish_reason: 'stop',
        }],
        usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
      }),
    })

    const suggestion = await suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      responseText: 'Water moves across the membrane.',
      maxPoints: 5,
      answerKey: 'Water moves across a semipermeable membrane down its concentration gradient.',
    })

    const gradingRequest = fetchMock.mock.calls[0]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))

    expect(gradingBody.reasoning_effort).toBe('high')
    expect(gradingBody.max_tokens).toBe(12000)
    expect(gradingBody.response_format).toEqual({ type: 'json_object' })
    expect(gradingBody.messages[0].content).toContain('test_single_grade')
    expect(suggestion.provenance).toMatchObject({
      schemaVersion: 'test-grading-provenance-v1',
      gradingRequestId: expect.any(String),
      provider: 'deepseek',
      model: 'deepseek-flash',
      policyVersion: 'pika-test-open-response-policy-v10',
      promptVersion: 'pika-test-open-response-manual-prompt-v4',
      gradingProfileVersion: 'pika-test-open-response-v1',
      rubricVersion: 'pika-test-open-response-rubric-v1',
      operation: 'single',
      batchSize: 1,
      providerRequestCount: 1,
      tokenUsage: { inputTokens: 120, outputTokens: 20, totalTokens: 140 },
    })
  })

  it('never sends a low-effort rescue request for a truncated test grade', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"partial"' }, finish_reason: 'length' }],
      }),
    })

    await expect(suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      responseText: 'Water moves across a membrane.',
      maxPoints: 5,
      answerKey: 'Water follows the concentration gradient.',
    })).rejects.toMatchObject({ kind: 'bad_response' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)).reasoning_effort))
      .toEqual(['high', 'high'])
  })

  it('replaces known student names in test grading prompts', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 4, "feedback": "Strength: Clear claim. Next Step: add one supporting example."}' }, finish_reason: 'stop' }],
      }),
    })

    await suggestTestOpenResponseGrade({
      testTitle: 'Unit 1 Test for Alice Brown',
      questionText: 'Explain why Alice Brown chose this strategy.',
      responseText: 'Alice Brown chose it because it was efficient.',
      maxPoints: 5,
      answerKey: 'Alice Brown should explain efficiency and correctness.',
      sampleSolution: 'Alice Brown can compare the runtime to another approach.',
      sanitizationContext: buildAiSanitizationContext([
        { firstName: 'Alice', lastName: 'Brown' },
      ]),
    })

    const gradingRequest = fetchMock.mock.calls[0]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))
    const userPrompt = gradingBody.messages?.[1]?.content as string

    expect(userPrompt).toContain('Unit 1 Test for A.B.')
    expect(userPrompt).toContain('Explain why A.B. chose this strategy.')
    expect(userPrompt).toContain('A.B. should explain efficiency and correctness.')
    expect(userPrompt).toContain('A.B. chose it because it was efficient.')
    expect(userPrompt).not.toContain('Alice Brown')
    expect(userPrompt).not.toContain('Alice')
    expect(userPrompt).not.toContain('Brown')
  })

  it('retries batch grading once with a larger output cap when the first response is incomplete', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '' }, finish_reason: 'length' }],
          usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{
            message: { content: JSON.stringify({
              results: [
                {
                  response_id: 'response_1',
                  score: 4,
                  feedback: 'Good explanation. Add one key vocabulary word.',
                },
              ],
            }) },
            finish_reason: 'stop',
          }],
          usage: { prompt_tokens: 110, completion_tokens: 40, total_tokens: 150 },
        }),
      })

    const prepared = buildTestOpenResponsePreparedContext({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      answerKey: 'Water moves across a semipermeable membrane down its concentration gradient.',
      promptProfile: 'bulk',
    })

    const suggestions = await suggestTestOpenResponseGradesBatchWithContext(
      prepared,
      [{ responseId: 'response-1', responseText: 'Water moves across the membrane.' }],
      {
        feature: 'test_auto_grade',
        requestedStrategy: 'background_chunked',
        resolvedStrategy: 'batch',
        runId: 'run-1',
        studentId: 'student-1',
        attempt: 1,
      },
    )

    expect(suggestions).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // One response in the batch: 1,000 base + 4,000 per response, doubled on the retry.
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}')).max_tokens).toBe(5000)
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body ?? '{}')).max_tokens).toBe(10000)
    expect(suggestions[0].provenance).toMatchObject({
      operation: 'batch',
      batchSize: 1,
      providerRequestCount: 2,
      tokenUsage: { inputTokens: 210, outputTokens: 70, totalTokens: 280 },
    })
  })

  it('returns available batch suggestions when the model omits one requested response', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{
          message: { content: JSON.stringify({
            results: [
              {
                response_id: 'response_1',
                score: 4,
                feedback: 'Good explanation. Add one key vocabulary word.',
              },
            ],
          }) },
          finish_reason: 'stop',
        }],
      }),
    })

    const prepared = buildTestOpenResponsePreparedContext({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      answerKey: 'Water moves across a semipermeable membrane down its concentration gradient.',
      promptProfile: 'bulk',
    })

    const suggestions = await suggestTestOpenResponseGradesBatchWithContext(
      prepared,
      [
        { responseId: 'response-1', responseText: 'Water moves across the membrane.' },
        { responseId: 'response-2', responseText: 'Water moves between cells.' },
      ],
      {
        feature: 'test_auto_grade',
        requestedStrategy: 'background_chunked',
        resolvedStrategy: 'batch',
        runId: 'run-1',
      },
    )

    expect(suggestions).toEqual([
      expect.objectContaining({
        responseId: 'response-1',
        score: 4,
        feedback: 'Good explanation. Add one key vocabulary word.',
      }),
    ])
  })

  it('keeps rounded integer scores within fractional max points', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 2.5, "feedback": "Strength: Clear core idea. Next Step: be more precise. Improve: Add one concrete example."}' }, finish_reason: 'stop' }],
      }),
    })

    const suggestion = await suggestTestOpenResponseGrade({
      testTitle: 'Fractional Points Test',
      questionText: 'Explain inheritance briefly.',
      responseText: 'A child class can use and extend parent behavior.',
      maxPoints: 2.5,
      answerKey: 'Inheritance allows subclasses to reuse and specialize superclass members.',
    })

    expect(suggestion.score).toBe(2)
  })

  it('sanitizes conflicting output-format instructions from the code grading guideline', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"score": 3, "feedback": "Strength: Correct use of loops. Next Step: improve variable naming. Improve: Add method decomposition for full marks."}' }, finish_reason: 'stop' }],
      }),
    })

    await suggestTestOpenResponseGrade({
      testTitle: 'Grade 11 CS Unit 3',
      questionText: 'Write a method to reverse a string.',
      responseText: 'public String reverse(String s) { ... }',
      maxPoints: 5,
      answerKey: 'A correct solution iterates from end to start and builds a result string.',
      promptGuidelineOverride: GRADE_11CS_JAVA_CODEHS_PROMPT_GUIDELINE,
    })

    const gradingRequest = fetchMock.mock.calls[0]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))
    const systemPrompt = gradingBody.messages?.[0]?.content as string

    expect(systemPrompt).toContain('Teacher grading guideline:')
    expect(systemPrompt).toContain('Grade 11 CS AI Grading Rules for Coding Questions')
    expect(systemPrompt).toContain('Do not expect concepts from later units unless the question requires them.')
    expect(systemPrompt).not.toContain('Output exactly in this format')
    expect(systemPrompt).not.toContain('Score:')
    expect(systemPrompt).not.toContain('Feedback:')
  })

  it('surfaces a clear error when DeepSeek returns a non-JSON body', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/plain; charset=utf-8' }),
      json: async () => {
        throw new SyntaxError(`Unexpected token 'A', "An error o"... is not valid JSON`)
      },
      clone: () => ({
        text: async () => 'An error occurred while processing your request.',
      }),
    })

    await expect(
      suggestTestOpenResponseGrade({
        testTitle: 'Java Practice Test',
        questionText: 'Write a loop that prints numbers 1 to 10.',
        responseText: 'for (int i = 1; i <= 10; i++) { println(i); }',
        maxPoints: 5,
        answerKey: 'Use a counted loop from 1 through 10 and print each value.',
      })
    ).rejects.toThrow(
      'DeepSeek returned invalid JSON (status 200)'
    )
  })
})

describe('prepared test grading context', () => {
  const originalApiKey = process.env.DEEPSEEK_API_KEY

  beforeEach(() => {
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'deepseek')
    process.env.DEEPSEEK_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    process.env.DEEPSEEK_API_KEY = originalApiKey
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reuses generated reference answers across multiple responses for the same question', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"reference_answers":["Defines osmosis accurately.","Mentions membrane and concentration gradient."]}' }, finish_reason: 'stop' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"score": 4, "feedback": "Strong answer. Add one more membrane detail for full marks."}' }, finish_reason: 'stop' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"score": 3, "feedback": "Good core idea. Add direction of movement for full marks."}' }, finish_reason: 'stop' }],
        }),
      })

    const prepared = await prepareTestOpenResponseGradingContext({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
    })

    const first = await suggestTestOpenResponseGradeWithContext(
      prepared,
      'Water moves through a membrane.'
    )
    const second = await suggestTestOpenResponseGradeWithContext(
      prepared,
      'Water balances concentration.'
    )

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(prepared.grading_basis).toBe('generated_reference')
    expect(prepared.reference_answers).toEqual([
      'Defines osmosis accurately.',
      'Mentions membrane and concentration gradient.',
    ])
    expect(first.score).toBe(4)
    expect(second.score).toBe(3)
  })

  it('marks provided reference answers as a cache hit source', async () => {
    const prepared = await prepareTestOpenResponseGradingContext({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      referenceAnswers: [
        'Defines osmosis accurately.',
        'Mentions membrane and concentration gradient.',
      ],
      promptProfile: 'bulk',
    })

    expect(prepared.reference_answers_source).toBe('provided')
  })
})

describe('suggestTestOpenResponseGradesBatch', () => {
  const originalApiKey = process.env.DEEPSEEK_API_KEY

  beforeEach(() => {
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'deepseek')
    process.env.DEEPSEEK_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    process.env.DEEPSEEK_API_KEY = originalApiKey
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('grades multiple responses for one question in a single batch call', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"results":[{"response_id":"response_1","score":5,"feedback":"Excellent answer."},{"response_id":"response_2","score":3,"feedback":"Good start. Add one more key detail."}]}' }, finish_reason: 'stop' }],
      }),
    })

    const suggestions = await suggestTestOpenResponseGradesBatch({
      testTitle: 'Unit 3 Test',
      questionText: 'Explain what a method does.',
      maxPoints: 5,
      answerKey: 'A method groups reusable instructions and can take parameters and return a value.',
      responses: [
        { responseId: 'response-1', responseText: 'A method is reusable code.' },
        { responseId: 'response-2', responseText: 'A method runs code.' },
      ],
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(suggestions).toEqual([
      expect.objectContaining({
        responseId: 'response-1',
        score: 5,
        grading_basis: 'teacher_key',
      }),
      expect.objectContaining({
        responseId: 'response-2',
        score: 3,
        grading_basis: 'teacher_key',
      }),
    ])
  })

  it('supports batch grading with a prepared context without rebuilding the prompt', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"results":[{"response_id":"response_1","score":5,"feedback":"Excellent answer."},{"response_id":"response_2","score":3,"feedback":"Good start. Add one more key detail."}]}' }, finish_reason: 'stop' }],
      }),
    })

    const prepared = buildTestOpenResponsePreparedContext({
      testTitle: 'Unit 3 Test',
      questionText: 'Explain what a method does.',
      maxPoints: 5,
      answerKey: 'A method groups reusable instructions and can take parameters and return a value.',
      promptProfile: 'bulk',
    })

    const suggestions = await suggestTestOpenResponseGradesBatchWithContext(prepared, [
      { responseId: 'response-1', responseText: 'A method is reusable code.' },
      { responseId: 'response-2', responseText: 'A method runs code.' },
    ])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(suggestions).toHaveLength(2)
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}')).reasoning_effort).toBe('high')
  })

  it('passes an offline low-reasoning override through prepared batch grading', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"results":[{"response_id":"response_1","score":4,"feedback":"Clear answer."}]}' }, finish_reason: 'stop' }],
      }),
    })
    const prepared = buildTestOpenResponsePreparedContext({
      testTitle: 'Unit 3 Test', questionText: 'Explain what a method does.', maxPoints: 5,
      answerKey: 'A method groups reusable instructions.', promptProfile: 'bulk',
    })
    const suggestions = await suggestTestOpenResponseGradesBatchWithContext(
      prepared, [{ responseId: 'response-1', responseText: 'A method is reusable code.' }],
      undefined, undefined, 'low',
    )
    expect(suggestions).toHaveLength(1)
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? '{}')).reasoning_effort).toBe('low')
  })

  it('uses pseudonymous provider refs instead of local response ids in batch prompts', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"results":[{"response_id":"response_1","score":5,"feedback":"Excellent answer for alex@example.com."}]}' }, finish_reason: 'stop' }],
      }),
    })

    const localResponseId = '018f3f57-7b4b-7123-8c04-48ac061c1111'
    const suggestions = await suggestTestOpenResponseGradesBatch({
      testTitle: 'Unit 3 Test',
      questionText: 'Explain what a method does for https://example.com.',
      maxPoints: 5,
      answerKey: 'A method groups reusable instructions.',
      responses: [
        { responseId: localResponseId, responseText: 'Email me at alex@example.com.' },
      ],
    })

    const gradingRequest = fetchMock.mock.calls[0]?.[1]
    const gradingBody = JSON.parse(String(gradingRequest?.body ?? '{}'))
    const userPrompt = gradingBody.messages?.[1]?.content as string

    expect(userPrompt).toContain('response_id=response_1')
    expect(userPrompt).toContain('[email redacted]')
    expect(userPrompt).toContain('[url redacted]')
    expect(userPrompt).not.toContain(localResponseId)
    expect(userPrompt).not.toContain('alex@example.com')
    expect(suggestions[0].responseId).toBe(localResponseId)
    expect(suggestions[0].feedback).toContain('[email redacted]')
  })

  it('rejects unknown provider refs in batch output', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"results":[{"response_id":"response_99","score":5,"feedback":"Excellent answer."}]}' }, finish_reason: 'stop' }],
      }),
    })

    await expect(
      suggestTestOpenResponseGradesBatch({
        testTitle: 'Unit 3 Test',
        questionText: 'Explain what a method does.',
        maxPoints: 5,
        answerKey: 'A method groups reusable instructions.',
        responses: [
          { responseId: 'response-1', responseText: 'A method is reusable code.' },
        ],
      }),
    ).rejects.toThrow(/^AI batch grade suggestion returned unknown response$/)
  })

  it('rejects duplicate provider refs in batch output', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"results":[{"response_id":"response_1","score":5,"feedback":"Excellent."},{"response_id":"response_1","score":3,"feedback":"Add detail."}]}' }, finish_reason: 'stop' }],
      }),
    })

    await expect(
      suggestTestOpenResponseGradesBatch({
        testTitle: 'Unit 3 Test',
        questionText: 'Explain what a method does.',
        maxPoints: 5,
        answerKey: 'A method groups reusable instructions.',
        responses: [
          { responseId: 'response-1', responseText: 'A method is reusable code.' },
        ],
      }),
    ).rejects.toThrow(/^AI batch grade suggestion returned duplicate response$/)
  })
})

describe('open-response reference cache helpers', () => {
  it('builds stable cache keys for equivalent question versions', () => {
    const left = buildTestOpenResponseReferenceCacheKey({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      model: 'deepseek-flash',
    })
    const right = buildTestOpenResponseReferenceCacheKey({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      model: 'deepseek-flash',
    })
    const changed = buildTestOpenResponseReferenceCacheKey({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis in detail.',
      maxPoints: 5,
      model: 'deepseek-flash',
    })

    expect(left).toBe(right)
    expect(changed).not.toBe(left)
  })

  it('includes coding flag in cache key versioning', () => {
    const nonCoding = buildTestOpenResponseReferenceCacheKey({
      testTitle: 'Coding Test',
      questionText: 'Write a function to find duplicates.',
      maxPoints: 10,
      model: 'deepseek-flash',
      isCodingQuestion: false,
    })
    const coding = buildTestOpenResponseReferenceCacheKey({
      testTitle: 'Coding Test',
      questionText: 'Write a function to find duplicates.',
      maxPoints: 10,
      model: 'deepseek-flash',
      isCodingQuestion: true,
    })

    expect(coding).not.toBe(nonCoding)
  })

  it('includes test title in cache key versioning', () => {
    const first = buildTestOpenResponseReferenceCacheKey({
      testTitle: 'Biology Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      model: 'deepseek-flash',
    })
    const second = buildTestOpenResponseReferenceCacheKey({
      testTitle: 'Chemistry Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      model: 'deepseek-flash',
    })

    expect(first).not.toBe(second)
  })

  it('normalizes cached reference answers and drops empty items', () => {
    const normalized = normalizeTestOpenResponseReferenceAnswers([
      '  First answer  ',
      '',
      'Second answer',
      '   ',
    ])

    expect(normalized).toEqual(['First answer', 'Second answer'])
  })

  it('reuses cached reference answers when key and model match', () => {
    const model = 'deepseek-flash'
    const resolution = resolveReusableTestOpenResponseReferenceAnswers({
      testTitle: 'Unit 1 Test',
      questionText: 'Explain osmosis.',
      maxPoints: 5,
      model,
      cacheKey: buildTestOpenResponseReferenceCacheKey({
        testTitle: 'Unit 1 Test',
        questionText: 'Explain osmosis.',
        maxPoints: 5,
        model,
      }),
      cacheAnswers: ['Defines osmosis accurately.', 'Mentions the membrane.'],
      cacheModel: model,
    })

    expect(resolution.cacheHit).toBe(true)
    expect(resolution.referenceAnswers).toEqual([
      'Defines osmosis accurately.',
      'Mentions the membrane.',
    ])
  })

  it('builds shorter batch prompts for the bulk profile', () => {
    const responses = [
      { responseId: 'response-1', responseText: 'A method is reusable code.' },
      { responseId: 'response-2', responseText: 'A method runs code.' },
    ]
    const manualPrepared = buildTestOpenResponsePreparedContext({
      testTitle: 'Unit 3 Test',
      questionText: 'Explain what a method does.',
      maxPoints: 5,
      answerKey: 'A method groups reusable instructions and can take parameters and return a value.',
      promptProfile: 'manual',
    })
    const bulkPrepared = buildTestOpenResponsePreparedContext({
      testTitle: 'Unit 3 Test',
      questionText: 'Explain what a method does.',
      maxPoints: 5,
      answerKey: 'A method groups reusable instructions and can take parameters and return a value.',
      promptProfile: 'bulk',
    })

    const manualMetrics = {
      total:
        buildTestOpenResponseBatchSystemPrompt(manualPrepared).length +
        buildTestOpenResponseBatchUserPrompt(manualPrepared, responses).length,
    }
    const bulkMetrics = {
      total:
        buildTestOpenResponseBatchSystemPrompt(bulkPrepared).length +
        buildTestOpenResponseBatchUserPrompt(bulkPrepared, responses).length,
    }

    expect(manualMetrics.total).toBeGreaterThan(bulkMetrics.total)
  })
})

describe('grading provider fallback provenance', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it.each(['project_spend_limit_exceeded', 'credit_balance_exhausted'])('records reference and grade fallback provenance for %s', async (code) => {
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'openai')
    vi.stubEnv('OPENAI_API_KEY', 'openai-test')
    vi.stubEnv('DEEPSEEK_API_KEY', 'deepseek-test')
    vi.stubEnv('OPENAI_GRADING_MODEL', 'openai-test-model')
    vi.stubEnv('DEEPSEEK_GRADING_MODEL', 'deepseek-test-model')
    const limit = () => new Response(JSON.stringify({ error: { code } }), { status: 429 })
    const output = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(limit())
      .mockResolvedValueOnce(output('{"reference_answers":["Reference"]}'))
      .mockResolvedValueOnce(limit())
      .mockResolvedValueOnce(output('{"score":4,"feedback":"Good."}')))
    const prepared = await prepareTestOpenResponseGradingContext({ testTitle: 'Test', questionText: 'Question', maxPoints: 5 })
    expect(prepared.reference_answers_model).toBe('deepseek-test-model')
    const result = await suggestTestOpenResponseGradeWithContext(prepared, 'Answer')
    expect(result.model).toBe('deepseek-test-model')
    expect(result.provenance).toMatchObject({ provider: 'deepseek', model: 'deepseek-test-model' })
  })

  it('reuses only a matching allowed fallback model and matching cache key', () => {
    const base = { testTitle: 'Test', questionText: 'Question', maxPoints: 5, model: 'openai-model', fallbackModel: 'deepseek-model' }
    const key = buildTestOpenResponseReferenceCacheKey({ ...base, model: 'deepseek-model' })
    expect(resolveReusableTestOpenResponseReferenceAnswers({ ...base, cacheKey: key, cacheModel: 'deepseek-model', cacheAnswers: ['Reference'] }).cacheHit).toBe(true)
    expect(resolveReusableTestOpenResponseReferenceAnswers({ ...base, fallbackModel: null, cacheKey: key, cacheModel: 'deepseek-model', cacheAnswers: ['Reference'] }).cacheHit).toBe(false)
    expect(resolveReusableTestOpenResponseReferenceAnswers({ ...base, cacheKey: 'wrong', cacheModel: 'deepseek-model', cacheAnswers: ['Reference'] }).cacheHit).toBe(false)
  })
})

describe('provider fallback deadline', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })
  it('does not start DeepSeek after the shared deadline expires during OpenAI', async () => {
    vi.stubEnv('PIKA_AI_GRADING_PROVIDER', 'openai')
    vi.stubEnv('OPENAI_API_KEY', 'openai-test')
    vi.stubEnv('DEEPSEEK_API_KEY', 'deepseek-test')
    vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValue(201)
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'project_spend_limit_exceeded' } }), { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)
    const prepared = buildTestOpenResponsePreparedContext({ testTitle: 'Test', questionText: 'Question', maxPoints: 5, answerKey: 'Key' })
    await expect(suggestTestOpenResponseGradeWithContext(prepared, 'Answer', undefined, 60_000, undefined, 200))
      .rejects.toMatchObject({ kind: 'timeout', retryable: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
