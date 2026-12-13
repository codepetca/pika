'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ScanLine } from 'lucide-react'
import { TestImageDocumentViewer } from '@/components/TestImageDocumentViewer'
import { loadPaperScanMetadata, type PaperScanMetadata } from '@/lib/paper-scan-metadata'
import { isDesktopScanBrowser } from '@/lib/student-scan-device'
import { Button, ContentDialog, IconButton, PageState } from '@/ui'

export function StudentScanViewer({ testId }: { testId: string }) {
  const [scan, setScan] = useState<PaperScanMetadata | null>(null)
  const [desktop, setDesktop] = useState(false)
  const [page, setPage] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    void loadPaperScanMetadata(`/api/student/tests/${encodeURIComponent(testId)}/paper?metadata=1`)
      .then(result => { if (active) setScan(result) })
    return () => { active = false }
  }, [testId])

  useEffect(() => {
    if (!scan) return
    const narrow = window.matchMedia('(width < 768px)')
    function update() {
      const allowed = !narrow.matches && isDesktopScanBrowser(navigator.userAgent, navigator.maxTouchPoints)
      setDesktop(allowed)
      if (!allowed) setPage(null)
    }
    // Another tab may change the signed-in account while this one is hidden.
    const close = () => setPage(null)
    const onVisibilityChange = () => { if (document.hidden) close() }
    update()
    narrow.addEventListener('change', update)
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', close)
    return () => {
      narrow.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', close)
    }
  }, [scan])

  if (!scan) return null
  if (!desktop) return <p className="text-sm text-text-muted">View scanned answer sheets on a computer.</p>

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
