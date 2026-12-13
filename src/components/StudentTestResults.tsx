'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { isDesktopScanBrowser } from '@/lib/student-scan-device'
import { Spinner } from '@/components/Spinner'
import { StudentScanViewer } from '@/components/StudentScanViewer'
import { QuestionMarkdown } from '@/components/QuestionMarkdown'
import { summarizeTestQuestionScores, type CompleteTestResultSummary } from '@/lib/test-result-summary'
import { fetchJSON, fetchJSONWithCache } from '@/lib/request-cache'
import {
  MultipleChoiceOptionReview,
  normalizeMultipleChoiceOptionIndex,
} from '@/components/MultipleChoiceOptionReview'

export interface TestQuestionResult {
  question_id: string
  question_type: 'multiple_choice' | 'open_response'
  question_text: string
  options: string[]
  points: number
  response_max_chars: number
  response_monospace?: boolean
  sample_solution?: string | null
  correct_option: number | null
  selected_option: number | null
  response_text: string | null
  score: number | null
  feedback: string | null
  graded_at: string | null
  is_correct: boolean | null
}

interface ResultsPayload {
  paper_review?: 'marks' | 'desktop' | 'full'
  question_results?: (TestQuestionResult | Pick<TestQuestionResult, 'question_id' | 'points' | 'score' | 'feedback'>)[]
  summary?: CompleteTestResultSummary | null
}

interface Props {
  testId: string
  apiBasePath?: string
  showSubmissionBanner?: boolean
}

export function StudentTestResults({
  testId,
  apiBasePath = '/api/student/tests',
  showSubmissionBanner = true,
}: Props) {
  if (!testId) {
    throw new Error('StudentTestResults requires testId')
  }

  const [payload, setPayload] = useState<ResultsPayload | null>(null)
  const [desktop, setDesktop] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const recheck = useCallback(() => {
    setDesktop(false)
    setRefresh(value => value + 1)
  }, [])
  const requestIdRef = useRef(0)
  const requestOwnerId = useId()

  useEffect(() => {
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    setLoading(true)
    setError('')
    setPayload(null)

    const narrow = window.matchMedia('(width < 768px)')
    const desktopBrowser = apiBasePath === '/api/student/tests' &&
      isDesktopScanBrowser(navigator.userAgent, navigator.maxTouchPoints)
    const eligible = () => desktopBrowser && !narrow.matches && !document.hidden
    let paperResults = false
    let suspended = false

    async function loadResults() {
      const requestDetails = eligible()
      try {
        const data = await fetchJSONWithCache(
          `student-test-results:${requestOwnerId}:${apiBasePath}:${testId}:${requestId}`,
          () => fetchJSON<ResultsPayload>(`${apiBasePath}/${testId}/results`, {
            errorMessage: 'Failed to load results',
            init: requestDetails ? { headers: { 'X-Pika-Scan-Viewer': '1' }, cache: 'no-store' } : undefined,
          }),
          0,
        )
        if (requestIdRef.current !== requestId) return
        paperResults = data.paper_review !== undefined
        if (paperResults && (!requestDetails || suspended) && eligible()) {
          recheck()
          return
        }
        setDesktop(requestDetails && !suspended && eligible())
        setPayload(data)
      } catch (err: any) {
        if (requestIdRef.current === requestId) {
          setError(err.message || 'Failed to load results')
        }
      } finally {
        if (requestIdRef.current === requestId) {
          setLoading(false)
        }
      }
    }
    // Never restore a previously authorized paper page after a tab or account change.
    const suspend = () => {
      // This also invalidates a pending response whose source is still unknown.
      suspended = true
      setDesktop(false)
    }
    const update = () => {
      if (!desktopBrowser) return
      if (!eligible()) suspend()
      else if (paperResults) recheck()
    }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) update() }
    narrow.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('pagehide', suspend)
    window.addEventListener('pageshow', restore)
    void loadResults()
    return () => {
      narrow.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('pagehide', suspend)
      window.removeEventListener('pageshow', restore)
      requestIdRef.current++
    }
  }, [apiBasePath, requestOwnerId, testId, refresh, recheck])

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-4 bg-danger-bg text-danger rounded-lg mt-4">
        {error}
      </div>
    )
  }

  const questionResults = payload?.question_results || []
  const summary = summarizeTestQuestionScores(questionResults)
  const paper = payload?.paper_review
  const detailedPaper = paper === 'full' && desktop
  const marksOnly = Boolean(paper && !detailedPaper)

  if (questionResults.length === 0) {
    return (
      <div className="text-center py-8 text-text-muted">
        No results available.
      </div>
    )
  }

  return (
    <div className="mt-6 space-y-6">
      {showSubmissionBanner && (
        <div className="p-4 bg-success-bg rounded-lg">
          <p className="text-success font-medium">Your response has been submitted.</p>
        </div>
      )}

      {summary && (
        <div className="rounded-lg border border-border bg-surface p-4">
          <p className="text-sm text-text-muted">Score</p>
          {summary.earned_points === null || summary.percent === null ? (
            <p className="text-lg font-semibold text-text-default">Pending grading</p>
          ) : (
            <>
              <p className="text-lg font-semibold text-text-default">
                {summary.earned_points.toFixed(2).replace(/\.00$/, '')}
                {' / '}
                {summary.possible_points.toFixed(2).replace(/\.00$/, '')}
              </p>
              <p className="text-sm text-text-muted">
                {summary.percent.toFixed(1)}%
              </p>
            </>
          )}
        </div>
      )}

      {detailedPaper && <StudentScanViewer key={testId} testId={testId} onAccessChange={recheck} results={questionResults.filter((result): result is TestQuestionResult => 'question_type' in result)} />}
      {marksOnly && paper !== 'marks' && (
        <p className="text-sm text-text-muted">View scanned answer sheets on a computer.</p>
      )}

      {questionResults.map((result, index) => {
        const possible = Number(result.points || 0)
        const earned = result.score
        if (marksOnly || !('question_type' in result)) {
          return (
            <div key={result.question_id} className="space-y-2 rounded-lg border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2 text-sm text-text-default">
                <span className="font-medium">Question {index + 1}</span>
                <span className="tabular-nums">Score: {earned == null ? 'Pending grading' : `${earned} / ${possible}`}</span>
              </div>
              {result.feedback && (
                <p className="whitespace-pre-wrap break-words text-sm text-text-default">{result.feedback}</p>
              )}
            </div>
          )
        }
        const selectedOption =
          result.question_type === 'multiple_choice'
            ? normalizeMultipleChoiceOptionIndex(result.selected_option, result.options.length)
            : null

        return (
          <div
            key={result.question_id}
            className="space-y-2 rounded-lg border border-border bg-surface p-4"
          >
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Q{index + 1} · {possible} pts
                {result.question_type === 'multiple_choice' && selectedOption == null
                  ? ' · No answer'
                  : ''}
              </p>
              <QuestionMarkdown content={result.question_text} />
            </div>

            {result.question_type === 'multiple_choice' ? (
              <MultipleChoiceOptionReview
                options={result.options}
                selectedOption={selectedOption}
                correctOption={result.correct_option}
              />
            ) : (
              <div className="space-y-2">
                <p className="whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2 text-sm text-text-default">
                  {result.response_text || '—'}
                </p>
                {result.response_monospace && result.sample_solution ? (
                  <div className="rounded-md bg-surface-2 px-3 py-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Sample solution
                    </p>
                    <pre className="mt-2 whitespace-pre-wrap font-mono text-sm leading-6 text-text-default">
                      {result.sample_solution}
                    </pre>
                  </div>
                ) : null}
              </div>
            )}

            <p className="text-sm text-text-default">
              Score:{' '}
              {earned == null
                ? 'Pending grading'
                : `${earned.toFixed(2).replace(/\.00$/, '')} / ${possible.toFixed(2).replace(/\.00$/, '')}`}
            </p>
            {result.feedback && (
              <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-text-default">
                {result.feedback}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}
