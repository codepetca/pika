'use client'

import { useEffect, useRef, useState } from 'react'
import { Printer } from 'lucide-react'
import { unzipSync } from 'fflate'
import { printPaperPdf } from '@/lib/print-paper-pdf'
import { Button, ContentDialog, FormField, Input } from '@/ui'

type Props = { testId: string; title: string; initialCopies?: number; onClose: () => void }
type Downloads = { questions: string; answers: string; form: string }

function PdfActions({ label, url, filename, instructions }: {
  label: string; url: string; filename: string; instructions: string
}) {
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const cancel = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => cancel.current?.(), [])

  function print() {
    setOpening(true)
    setError('')
    cancel.current = printPaperPdf(url, message => {
      setOpening(false)
      setError(message ?? '')
    })
  }

  return (
    <div className="space-y-1 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Button variant="secondary" size="sm" onClick={print} loading={opening}>
          {!opening && <Printer className="h-4 w-4" aria-hidden="true" />}
          Print {label}
        </Button>
        <a className="inline-flex min-h-11 items-center text-primary underline hover:text-primary-hover" href={url} download={filename}>
          Download<span className="sr-only"> {label}</span>
        </a>
      </div>
      <p className="text-text-muted">{instructions}</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  )
}

export function PrintTestDialog({ testId, title, initialCopies = 1, onClose }: Props) {
  const [copies, setCopies] = useState(String(initialCopies))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copiesError, setCopiesError] = useState('')
  const [downloads, setDownloads] = useState<Downloads | null>(null)
  const request = useRef<AbortController | null>(null)
  const urls = useRef<string[]>([])

  useEffect(() => () => {
    request.current?.abort()
    urls.current.forEach(URL.revokeObjectURL)
  }, [])

  async function generate() {
    if (request.current) return
    const count = Number(copies)
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      setCopiesError('Enter a whole number from 1 to 100.')
      return
    }
    setBusy(true)
    setError('')
    setCopiesError('')
    urls.current.forEach(URL.revokeObjectURL)
    urls.current = []
    setDownloads(null)
    const controller = new AbortController()
    request.current = controller
    try {
      const response = await fetch(`/api/teacher/tests/${encodeURIComponent(testId)}/paper`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ copies: count }), signal: controller.signal,
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not generate the print packet.')
      }
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
      if (!files['question-booklet.pdf'] || !files['answer-sheets.pdf']) throw new Error('The print packet is incomplete. Try again.')
      if (controller.signal.aborted) return
      const next = {
        form: (response.headers?.get('X-Pika-Paper-Form') || '').replace(/[^a-zA-Z0-9_-]/g, ''),
        questions: URL.createObjectURL(new Blob([new Uint8Array(files['question-booklet.pdf'])], { type: 'application/pdf' })),
        answers: URL.createObjectURL(new Blob([new Uint8Array(files['answer-sheets.pdf'])], { type: 'application/pdf' })),
      }
      urls.current.forEach(URL.revokeObjectURL)
      urls.current = [next.questions, next.answers]
      setDownloads(next)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not generate the print packet.')
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(false) }
    }
  }

  const filename = title.trim().replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'test'
  const prefix = downloads?.form ? `${filename}-${downloads.form}` : filename
  const count = Number(copies)
  return (
    <ContentDialog isOpen onClose={onClose} title="Print test" subtitle={title} maxWidth="max-w-md" showFooterClose={false}>
      <div className="space-y-4">
        <p className="text-sm text-text-muted">Print on Letter paper at actual size. {downloads
          ? 'Print the answer sheets single-sided.'
          : 'Print one question booklet per student. Print the answer-sheet PDF once, single-sided. Each set has its own code. Text references are included in the question booklet.'}</p>
        <FormField label="Number of student booklets" error={copiesError || undefined}>
          <Input type="number" min={1} max={100} step={1} value={copies} disabled={busy}
            onChange={event => {
              setCopies(event.target.value); setError(''); setCopiesError('')
              urls.current.forEach(URL.revokeObjectURL); urls.current = []; setDownloads(null)
            }} />
        </FormField>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button onClick={generate} loading={busy} variant={downloads ? 'secondary' : 'primary'} size={downloads ? 'sm' : 'md'}>
          {busy ? 'Generating…' : downloads ? 'Generate new PDFs' : 'Generate PDFs'}
        </Button>
        {downloads && <div className="space-y-3 text-sm">
          <PdfActions key={downloads.questions} label="question booklet" url={downloads.questions}
            filename={`${prefix}-question-booklet.pdf`}
            instructions={count === 1 ? 'Print 1 copy.' : `Print ${count} copies, one per student.`} />
          <PdfActions key={downloads.answers} label="answer sheets" url={downloads.answers}
            filename={`${prefix}-answer-sheets.pdf`}
            instructions={count === 1 ? 'Print 1 copy of the coded set.' : `Print 1 copy. It includes all ${count} coded sets.`} />
          <p className="text-text-muted">Each PDF opens in a new tab. If needed, choose Print there.</p>
        </div>}
      </div>
    </ContentDialog>
  )
}
