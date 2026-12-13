'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ScanLine } from 'lucide-react'
import { TestImageDocumentViewer } from '@/components/TestImageDocumentViewer'
import { loadPaperScanMetadata, type PaperScanMetadata } from '@/lib/paper-scan-metadata'
import { Button, ContentDialog, IconButton, PageState } from '@/ui'

export function StudentScanViewer({ testId, onAccessChange }: { testId: string; onAccessChange: () => void }) {
  const [scan, setScan] = useState<PaperScanMetadata | null>(null)
  const [page, setPage] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    let original: PaperScanMetadata | null = null
    void loadPaperScanMetadata(`/api/student/tests/${encodeURIComponent(testId)}/paper?metadata=1`)
      .then(result => {
        if (!active) return
        original = result
        setScan(result)
      })
    // Bind lightweight checks to the original student. If the scan was
    // unavailable, recheck results so access to the questions can still expire.
    let pending = false
    const interval = window.setInterval(async () => {
      if (pending || document.hidden) return
      if (!original) return onAccessChange()
      pending = true
      const current = await loadPaperScanMetadata(`${original.url}&metadata=1`)
      pending = false
      if (active && (current?.url !== original.url || current.page_count !== original.page_count)) onAccessChange()
    }, 60_000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [testId, onAccessChange])

  if (!scan) return null

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setPage(1)} aria-haspopup="dialog" className="print:hidden">
        <ScanLine aria-hidden="true" className="h-4 w-4" />
        View your scanned answer sheets
      </Button>
      <ContentDialog
        isOpen={page !== null}
        onClose={() => setPage(null)}
        title="Scanned answer sheets"
        subtitle="These pages are watermarked for you. Please keep them private."
        showFooterClose={false}
        maxWidth="sm:max-w-3xl"
        panelClassName="h-full print:hidden"
      >
        {page !== null && (
          <div className="flex h-full min-h-0 flex-col">
            <div role="group" aria-label="Page controls" className="flex shrink-0 items-center justify-center gap-2 border-y border-border">
              <IconButton icon={ChevronLeft} label="Previous page" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)} />
              <span className="text-sm tabular-nums text-text-default" aria-live="polite">Page {page} of {scan.page_count}</span>
              <IconButton icon={ChevronRight} label="Next page" variant="ghost" disabled={page >= scan.page_count} onClick={() => setPage(page + 1)} />
            </div>
            <ScanPage key={page} url={`${scan.url}&page=${page}`} number={page} />
          </div>
        )}
      </ContentDialog>
    </>
  )
}

function ScanPage({ url, number }: { url: string; number: number }) {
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
    setAttempt(value => value + 1)
  }

  return (
    <div
      className="min-h-0 flex-1 select-none print:hidden"
      onContextMenu={event => event.preventDefault()}
      onDragStart={event => event.preventDefault()}
    >
      {failed ? (
        <PageState kind="error" compact title="Unable to load this page"
          action={<Button type="button" variant="secondary" onClick={retry}>Try again</Button>} />
      ) : image ? (
        <TestImageDocumentViewer title={`Scanned answer sheet ${number}`} url={image} onRetry={retry} fitLabel="100%" />
      ) : <PageState kind="loading" compact title="Loading scanned page" />}
    </div>
  )
}
