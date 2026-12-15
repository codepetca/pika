'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, ScanLine, X } from 'lucide-react'
import type { TestQuestionResult } from '@/components/StudentTestResults'
import { summarizeTestQuestionScores } from '@/lib/test-result-summary'
import { parsePaperScanGrid } from '@/lib/paper-scan-grid'
import { TestImageDocumentViewer } from '@/components/TestImageDocumentViewer'
import type { PaperScanMetadata } from '@/lib/paper-scan-metadata'
import { Button, ContentDialog, IconButton, PageState } from '@/ui'
import { paperChoiceLabels } from '@/lib/paper-grid'
import { QuestionMarkdown } from '@/components/QuestionMarkdown'

type ScanResult = Pick<TestQuestionResult, 'question_id' | 'question_type' | 'question_text' | 'options' |
  'points' | 'correct_option' | 'selected_option' | 'score' | 'feedback' | 'is_correct'>

function formatPoints(points: number) {
  return points.toFixed(2).replace(/\.00$/, '')
}

export function MarkedScanViewer({ scan, results, preview = false, teacher = false }: {
  scan: PaperScanMetadata
  results: ScanResult[]
  teacher?: boolean
  preview?: boolean
}) {
  const [page, setPage] = useState<number | null>(null)
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setPage(1)} aria-haspopup="dialog" className="print:hidden">
        <ScanLine aria-hidden="true" className="h-4 w-4" />
        {preview ? 'Preview student scan' : teacher ? 'Review marked scan' : 'View your scanned answer sheets'}
      </Button>
      <ContentDialog
        isOpen={page !== null}
        onClose={() => setPage(null)}
        title="Scanned answer sheets"
        subtitle={preview ? "Student preview · Students need a returned test and detailed paper review enabled to see this sheet." : teacher ? "Markings reflect saved answers. Use the original scan to check corrections." : "These pages are watermarked for you. Please keep them private."}
        showFooterClose={false}
        maxWidth="sm:max-w-6xl"
        panelClassName="h-full print:hidden"
      >
        {page !== null && (
          <ScanPage key={page} url={`${scan.url}${scan.url.includes('?') ? '&' : '?'}page=${page}`}
            number={page} results={results} teacher={teacher} controls={
              <div role="group" aria-label="Page controls" className="flex shrink-0 items-center justify-center gap-1">
                <IconButton icon={ChevronLeft} label="Previous page" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)} />
                <span className="text-sm tabular-nums text-text-default" aria-live="polite">Page {page} of {scan.page_count}</span>
                <IconButton icon={ChevronRight} label="Next page" variant="ghost" disabled={page >= scan.page_count} onClick={() => setPage(page + 1)} />
              </div>
            } />
        )}
      </ContentDialog>
    </>
  )
}

export function GradingScanPage({ url, number, results }: { url: string; number: number; results: ScanResult[] }) {
  return <div className="h-96 min-h-96 overflow-hidden rounded-control border border-border lg:aspect-[3/5] lg:h-auto lg:w-full lg:max-h-screen">
    <ScanPage key={url} url={url} number={number} results={results} teacher inline controls={null} />
  </div>
}

function ScanPage({ url, number, results, controls, teacher, inline = false }: {
  inline?: boolean
  url: string
  number: number
  results: ScanResult[]
  controls: React.ReactNode
  teacher: boolean
}) {
  const [gridHeader, setGridHeader] = useState<string | null>(null)
  const [marked, setMarked] = useState(true)
  const [selected, setSelected] = useState<{ id: string } | null>(null)
  const selectedRef = useRef<HTMLDivElement>(null)
  const choices = useMemo(() => new Map(results.filter(r => r.question_type === 'multiple_choice' && Array.isArray(r.options)).map(r => [r.question_id, r.options.length])), [results])
  // Recompute marks as the teacher edits. Keep the same image and zoom.
  const grid = useMemo(() => parsePaperScanGrid(gridHeader, choices), [gridHeader, choices])
  const byId = useMemo(() => new Map(results.map((r, index) => [r.question_id, { ...r, number: index + 1 }])), [results])
  const missed = grid.map(row => byId.get(row.questionId)).filter((r): r is ScanResult & { number: number } => Boolean(r && r.is_correct === false))
  const summary = summarizeTestQuestionScores(results)
  const focused = missed.find(r => r.question_id === selected?.id) ?? missed[0]
  useEffect(() => { if (selected) selectedRef.current?.scrollIntoView?.({ block: 'center', inline: 'center', behavior: 'smooth' }) }, [selected, marked])
  const [image, setImage] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let objectUrl: string | undefined
    async function load() {
      try {
        const response = await fetch(url, {
          headers: { 'X-Pika-Scan-Viewer': '1' },
          mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal,
        })
        if (!response.ok || response.headers.get('content-type') !== 'image/jpeg') {
          throw new Error('Scan unavailable')
        }
        const blob = await response.blob()
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setGridHeader(response.headers.get('X-Pika-Grid'))
        setImage(objectUrl)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url, attempt])

  function retry() {
    setFailed(false)
    setImage(null)
    setGridHeader(null)
    setSelected(null)
    setAttempt(value => value + 1)
  }

  const label = (index: number | null, options: string[]) =>
    index !== null && Number.isInteger(index) && index >= 0 && index < options.length
      ? `${paperChoiceLabels(options)[index]} · ${options[index]}` : 'No answer'

  return (
    <div className="flex h-full min-h-0 select-none flex-col print:hidden" onContextMenu={event => event.preventDefault()} onDragStart={event => event.preventDefault()}>
      {(failed || !image) && controls}
      {failed ? (
        <PageState kind="error" compact title="Unable to load this page" action={<Button type="button" variant="secondary" onClick={retry}>Try again</Button>} />
      ) : image ? (
        <>
          {marked && grid.length > 0 && <ul className="sr-only" aria-label="Scan markings">{grid.map(row => {
            const result = byId.get(row.questionId)
            if (!result || result.is_correct === null) return null
            return <li key={row.questionId}>Question {result.number}: {result.is_correct ? 'Correct' : 'Incorrect'}. {inline ? 'Current answer' : teacher ? 'Saved answer' : 'Your answer'}: {label(result.selected_option, result.options)}.{!result.is_correct && result.correct_option !== null ? ` Correct answer: ${label(result.correct_option, result.options)}.` : ''}</li>
          })}</ul>}
          <div className="flex min-h-0 flex-1">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <TestImageDocumentViewer title={`Scanned answer sheet ${number}`} url={image} onRetry={retry} fitLabel="100%"
                toolbar={<>
                  {grid.length > 0 && <div role="group" aria-label="Scan display" className="flex items-center gap-1">
                    <Button size="sm" type="button" variant={marked ? 'primary' : 'secondary'} aria-pressed={marked} onClick={() => setMarked(true)}>Marked</Button>
                    <Button size="sm" type="button" variant={!marked ? 'primary' : 'secondary'} aria-pressed={!marked} onClick={() => setMarked(false)}>Original</Button>
                  </div>}
                  {controls}
                </>}
                overlay={(width, height) => marked ? <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  {grid.map(row => {
                    const result = byId.get(row.questionId)
                    if (!result || result.is_correct === null) return null
                    const unit = width / 10000
                    const diameter = row.r * unit * 3
                    const active = !inline && focused?.question_id === row.questionId
                    const last = result.options.length - 1
                    return <div key={row.questionId}>
                      {active && <div ref={selectedRef} className="absolute rounded-control border border-primary bg-primary/10"
                        style={{ left: (row.x - 1.9 * row.dx) * unit, top: row.y * height / 10000 - diameter * 1.17,
                          width: (last + 2.8) * row.dx * unit, height: diameter * 1.8 }} />}
                      {[result.is_correct ? null : result.selected_option, result.correct_option].map((index, key) => {
                        if (index === null || !Number.isInteger(index) || index < 0 || index > last) return null
                        const correct = key === 1
                        const Symbol = correct ? Check : X
                        return <div key={key} className={`absolute rounded-full border-2 ${correct ? 'border-success-solid' : 'border-danger-solid'}`}
                          style={{ left: (row.x + index * row.dx) * unit - diameter / 2,
                            top: (row.y + index * row.dy) * height / 10000 - diameter / 2, width: diameter, height: diameter }}>
                          <Symbol className={`absolute left-2/3 top-2/3 rounded-full text-text-inverse ${correct ? 'bg-success-solid' : 'bg-danger-solid'}`}
                            size={Math.max(6, diameter * 0.55)} strokeWidth={4} />
                        </div>
                      })}
                    </div>
                  })}
                </div> : null} />
              {marked && grid.length > 0 && <div className="flex shrink-0 items-center justify-center gap-2 border-t border-border py-2 text-xs text-text-muted">
                <Check className="rounded-full bg-success-solid text-text-inverse" size={14} /> Correct answer
                <X className="ml-3 rounded-full bg-danger-solid text-text-inverse" size={14} /> Incorrect answer
              </div>}
            </div>
            {!inline && grid.length > 0 && <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-auto border-l border-border bg-surface p-4 text-text-default" aria-label="Review mistakes">
              <div className="space-y-2 border-b border-border pb-3">
                <div className="flex items-baseline justify-between tabular-nums">
                  <p className="text-2xl font-semibold">{summary.earned_points === null ? 'Pending grading' : `${formatPoints(summary.earned_points)} / ${formatPoints(summary.possible_points)}`}</p>
                  {summary.percent !== null && <p className="font-medium text-text-muted">{summary.percent.toFixed(1)}%</p>}
                </div>
                {summary.percent !== null && <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div className="h-full rounded-full bg-success-solid" style={{ width: `${Math.min(100, Math.max(0, summary.percent))}%` }} />
                </div>}
                <p className="text-xs text-text-muted">On this page · {grid.filter(row => byId.get(row.questionId)?.is_correct).length} correct · {missed.length} incorrect</p>
              </div>
              <h3 className="font-semibold">Review mistakes</h3>
              {missed.length === 0 ? <p className="text-sm text-text-muted">No missed questions on this page.</p> : <>
                <div className="min-h-12 shrink space-y-1 overflow-y-auto">{missed.map(result => {
                  const labels = paperChoiceLabels(result.options)
                  const active = focused?.question_id === result.question_id
                  return <Button variant="ghost" key={result.question_id} type="button" aria-pressed={active}
                    aria-label={`Question ${result.number}: ${result.question_text}`}
                    onClick={() => { setMarked(true); setSelected({ id: result.question_id }) }}
                    className={`w-full gap-2 border px-2 text-sm ${active ? 'border-primary bg-primary/10' : 'border-transparent'}`}>
                    <span className="min-w-7 rounded-control bg-surface-2 p-1 text-xs tabular-nums">{result.number}</span>
                    <span className="flex-1 truncate text-left">{result.question_text}</span>
                    <span className="text-danger">{result.selected_option === null ? '–' : labels[result.selected_option]}</span>
                    <ArrowRight className="size-3 text-text-muted" />
                    <span className="text-success">{result.correct_option === null ? '–' : labels[result.correct_option]}</span>
                  </Button>
                })}</div>
                {focused && <div aria-live="polite" className="max-h-64 min-h-32 shrink-0 space-y-2 overflow-auto break-words rounded-lg border border-border p-3 text-sm">
                  <p className="text-xs font-semibold text-text-muted">Question {focused.number} · {focused.score ?? '–'} / {focused.points}</p>
                  <QuestionMarkdown content={focused.question_text} />
                  <p>{teacher ? 'Saved answer' : 'Your answer'} <strong className="text-danger">{label(focused.selected_option, focused.options)}</strong></p>
                  <p>Correct answer <strong className="text-success">{focused.correct_option === null ? 'Unavailable' : label(focused.correct_option, focused.options)}</strong></p>
                  {focused.feedback && <p className="whitespace-pre-wrap border-t border-border pt-2">{focused.feedback}</p>}
                </div>}
              </>}
            </aside>}
          </div>
        </>
      ) : <PageState kind="loading" compact title="Loading scanned page" />}
    </div>
  )
}
