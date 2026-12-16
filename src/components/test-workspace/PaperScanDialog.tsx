'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, ConfirmDialog, ContentDialog, FormField, Input, Select } from '@/ui'
import { PAPER_SCAN_MAX_BYTES, canUndoScanDecision, mayLocateUnassignedPage, type ScanDecision, type ScanReview } from '@/lib/paper-scan'
import { PaperWritingDisclosure, PaperBookletReview, type BookletReviewHandle } from './PaperBookletReview'

type Form = { code: string; copies: number; pageCount: number }
type RosterStudent = { id: string; name: string; label?: string }
type Batch = { id: string; createdAt: string; pageCount: number }
type Index = { forms: Form[]; roster: RosterStudent[]; batches: Batch[]; handwritingEnabled?: boolean }
type Props = { overlaps?: string[]; testId: string; title: string; onClose: () => void; onImported?: (studentId: string) => void; onBatchImported?: () => void }

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Could not complete the request. Try again.')
  return body as T
}

export function PaperScanDialog({ overlaps = [], testId, title, onClose, onImported, onBatchImported }: Props) {
  const base = `/api/teacher/tests/${encodeURIComponent(testId)}/paper/scans`
  // Once a teacher starts a batch, even an individual approval must
  // leave other students' unsaved corrections mounted.
  const readingBatch = useRef<string | null>(null)
  const bulk = useRef({ running: false, changed: false })
  const bookletRefs = useRef<Record<string, BookletReviewHandle | null>>({})
  const [, setReadinessRevision] = useState(0)
  const onReadinessChange = useCallback(() => setReadinessRevision(value => value + 1), [])
  const [index, setIndex] = useState<Index | null>(null)
  const [review, setReview] = useState<ScanReview | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [confirmRemoval, setConfirmRemoval] = useState(false)
  const [discardBooklet, setDiscardBooklet] = useState<{ form: string; booklet: number } | null>(null)
  const [error, setError] = useState('')
  const [locations, setLocations] = useState<Record<number, { form: string; booklet: string; page: string }>>({})
  const studentOptions = index?.roster.map(student => ({ value: student.id, label: student.label || student.name })) || []

  async function loadIndex() {
    setError('')
    try {
      setIndex(await json<Index>(base))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load scan batches.')
    }
  }
  useEffect(() => { void loadIndex() }, [base]) // eslint-disable-line react-hooks/exhaustive-deps

  async function openBatch(id: string, refreshRoster = false) {
    setBusy(true); setError('')
    try {
      const [nextIndex, nextReview] = await Promise.all([
        refreshRoster ? json<Index>(base) : index,
        json<ScanReview>(`${base}/${encodeURIComponent(id)}`),
      ])
      setIndex(nextIndex)
      setReview(nextReview)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open this batch.')
    } finally {
      setBusy(false)
    }
  }
  async function processFile() {
    if (!file || busy) return
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) { setError('Choose a PDF file.'); return }
    if (file.size > PAPER_SCAN_MAX_BYTES) { setError('Choose a PDF no larger than 50 MiB.'); return }
    setBusy(true); setError(''); setProgress('Reading scan…')
    try {
      const bytes = await file.arrayBuffer()
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('')
      const prepared = await json<{ uploadUrl: string | null; batchId: string | null }>(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'prepare', hash, size: file.size }),
      })
      if (prepared.batchId) {
        setReview(await json<ScanReview>(`${base}/${encodeURIComponent(prepared.batchId)}`))
      } else {
        const { readPaperScan } = await import('@/lib/paper-scan-read')
        const pages = await readPaperScan(file, (done: number, total: number) => setProgress(`Reading page ${done} of ${total}…`))
        if (prepared.uploadUrl) {
          setProgress('Uploading scan…')
          const uploaded = await fetch(prepared.uploadUrl, {
            method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file, credentials: 'omit',
          })
          if (!uploaded.ok) throw new Error('Upload failed. Try again.')
        }
        setProgress('Grouping pages…')
        setReview(await json<ScanReview>(base, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'finish', hash, size: file.size, pages }),
        }))
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not process the scan.') }
    finally { setBusy(false); setProgress('') }
  }
  async function decide(action: ScanDecision | { kind: 'undo'; index: number }) {
    if (!review || busy) return false
    setBusy(true); setError('')
    try {
      setReview(await json<ScanReview>(`${base}/${encodeURIComponent(review.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: review.version, action }),
      }))
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the decision. Reopen the batch and try again.')
      return false
    } finally {
      setBusy(false)
    }
  }
  const hasImportedBooklets = review?.booklets.some(booklet => booklet.imported) ?? false
  async function removeBatch() {
    if (!review || busy) return
    setBusy(true); setError('')
    try {
      await json(`${base}/${encodeURIComponent(review.id)}${hasImportedBooklets ? '?retireImported=true' : ''}`, { method: 'DELETE' })
      setConfirmRemoval(false); setReview(null)
      await loadIndex()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not remove the batch.') }
    finally { setBusy(false) }
  }
  const readyBooklets = review?.booklets.filter(booklet => booklet.ready && !booklet.imported) ?? []
  const keyFor = (form: string, booklet: number) => `${form}:${booklet}`
  const cleanCount = readyBooklets.filter(booklet => bookletRefs.current[keyFor(booklet.form, booklet.booklet)]?.isClean()).length
  const bookletBusy = readyBooklets.some(booklet => bookletRefs.current[keyFor(booklet.form, booklet.booklet)]?.isBusy())
  async function readAllWriting() {
    readingBatch.current = review?.id ?? null
    setBusy(true); setError(''); setProgress('Reading written answers…')
    try {
      for (const [index, booklet] of readyBooklets.entries()) {
        setProgress(`Reading booklet ${index + 1} of ${readyBooklets.length}…`)
        await bookletRefs.current[keyFor(booklet.form, booklet.booklet)]?.readWriting()
      }
    } finally { setBusy(false); setProgress('') }
  }
  function importedBooklet(studentId: string) {
    setReview(current => current && ({ ...current, booklets: current.booklets.map(booklet =>
      booklet.studentId === studentId && booklet.ready ? { ...booklet, imported: true } : booklet) }))
    if (bulk.current.running) bulk.current.changed = true
    else if (readingBatch.current === review?.id) onBatchImported?.()
    else onImported?.(studentId)
  }
  async function importClean() {
    if (bulk.current.running) return
    bulk.current = { running: true, changed: false }
    setBusy(true); setError(''); setProgress('Importing ready booklets…')
    try {
      for (const booklet of readyBooklets) {
        const handle = bookletRefs.current[keyFor(booklet.form, booklet.booklet)]
        if (handle?.isClean()) await handle.save()
      }
    } finally {
      bulk.current.running = false
      setBusy(false)
      setProgress('')
      if (bulk.current.changed) onBatchImported?.()
    }
  }
  const pageLink = (ordinal: number) => `${base}/${encodeURIComponent(review!.id)}/file?page=${ordinal}`
  return <><ContentDialog isOpen onClose={onClose} closeDisabled={busy} title="Scan answer sheets" subtitle={title} maxWidth="max-w-2xl" panelClassName="sm:!max-w-2xl" showFooterClose={false}>
    <div className="space-y-4 text-text-default">
      {error && <div><p role="alert" className="text-sm text-danger">{error}</p>{review && <Button variant="secondary" disabled={busy} onClick={() => void openBatch(review.id, true)}>Reload batch</Button>}</div>}
      {!index && !error && <p role="status" className="text-sm text-text-muted">Loading batches…</p>}
      {!index && error && <Button variant="secondary" onClick={() => void loadIndex()}>Retry</Button>}
      {index && !review && <>
        <p className="text-sm text-text-muted">Use a searchable PDF with text recognition for name matching. Otherwise, some names will need review.</p>
        <FormField label="Scanned PDF"><Input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => { setFile(event.target.files?.[0] || null); setError('') }} /></FormField>
        <Button onClick={() => void processFile()} disabled={!file || busy} loading={busy}>{busy ? progress || 'Opening…' : 'Process scan'}</Button>
        {busy && <p className="sr-only" role="status">{progress || 'Opening batch…'}</p>}
        {index.batches.length > 0 && <div>
          <h3 className="text-sm font-semibold">Previous batches</h3>
          <ul className="mt-2 space-y-1">
            {index.batches.map(batch => <li key={batch.id}>
              <Button variant="ghost" disabled={busy} onClick={() => void openBatch(batch.id)}>
                {overlaps.some(key => key.startsWith(batch.id + ':')) && 'Check overlapping copies · '}{new Date(batch.createdAt).toLocaleString()} · {batch.pageCount} pages
              </Button>
            </li>)}
          </ul>
        </div>}
      </>}
      {review && index && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm" role="status">{readyBooklets.length} {readyBooklets.length === 1 ? 'booklet' : 'booklets'} ready · {review.pageCount} scanned {review.pageCount === 1 ? 'page' : 'pages'}</p>
            <a className="inline-flex min-h-11 items-center text-sm text-primary underline"
              href={`${base}/${encodeURIComponent(review.id)}/file`} target="_blank" rel="noreferrer">
              View scanned PDF
            </a>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setConfirmRemoval(true)}>Remove batch</Button>
            <Button variant="secondary" disabled={busy} onClick={() => { setReview(null); void loadIndex() }}>All batches</Button>
          </div>
        </div>
        {review.unassigned.length === review.pageCount && review.unassigned.every(page => !page.barcode) &&
          <p className="text-sm text-text-muted">
            No booklet codes were read. Check that you scanned the answer sheets. Try a colour or grayscale PDF with one complete answer page per side.
          </p>}
        {(index.handwritingEnabled ?? (review as ScanReview & { handwritingEnabled?: boolean }).handwritingEnabled) && readyBooklets.length > 0 && <div className="space-y-2">
          <PaperWritingDisclosure />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy || bookletBusy} onClick={() => void readAllWriting()}>Read and grade writing</Button>
            <Button disabled={busy || bookletBusy || cleanCount === 0} onClick={() => void importClean()}>Approve and import ready booklets ({cleanCount})</Button>
          </div>
          {busy && progress && <p role="status" className="text-sm">{progress}</p>}
        </div>}
        {review.booklets.filter(booklet => booklet.ready).map(booklet => {
          const pageSelection = booklet.pages.map(page => page.selected ?? 'missing').join(',')
          const studentName = studentOptions.find(student => student.value === booklet.studentId)?.label || 'Student'
          return <PaperBookletReview ref={handle => { bookletRefs.current[keyFor(booklet.form, booklet.booklet)] = handle }} onReadinessChange={onReadinessChange} key={`${review.id}:${booklet.form}:${booklet.booklet}:${booklet.studentId}:${pageSelection}`} base={base} batchId={review.id}
            overlapping={overlaps.includes([review.id, booklet.form, booklet.booklet].join(':'))}
            version={review.version} booklet={booklet} studentName={studentName} studentOptions={studentOptions}
            resolving={busy} onChangeStudent={studentId => decide({ kind: 'student', form: booklet.form, booklet: booklet.booklet, studentId })}
            onImported={importedBooklet} />
        })}
        {review.booklets.filter(booklet => !booklet.ready).map(booklet => (
          <section key={`${booklet.form}:${booklet.booklet}`} className="space-y-3 rounded-control bg-surface-2 p-3">
            <h3 className="text-sm font-semibold">{booklet.form} · Booklet {booklet.booklet}</h3>
            {booklet.needsStudent && <>
              <FormField label={`Student for ${booklet.form}, booklet ${booklet.booklet}`}>
                <Select value={booklet.studentId || ''} placeholder="Select student" disabled={busy}
                  options={studentOptions}
                  onChange={event => void decide({
                    kind: 'student', form: booklet.form, booklet: booklet.booklet, studentId: event.target.value,
                  })} />
              </FormField>
              {booklet.studentConflict && <div className="space-y-2">
                <p className="text-sm">More than one booklet is assigned to this student.</p>
                <Button variant="secondary" disabled={busy} onClick={() => setDiscardBooklet({ form: booklet.form, booklet: booklet.booklet })}>Exclude this booklet</Button>
              </div>}
              {booklet.pages.filter(page => page.ordinals.length === 1 || page.selected !== null).flatMap(page => page.selected === null ? page.ordinals : [page.selected]).map(ordinal => (
                <a key={ordinal} className="mr-3 inline-flex min-h-11 items-center text-primary underline"
                  href={pageLink(ordinal)} target="_blank" rel="noreferrer">View scanned page {ordinal}</a>
              ))}
              {booklet.names.length > 0 ? <p className="text-sm text-text-muted">Read names: {booklet.names.join(', ')}</p> : <p className="text-sm text-text-muted">Booklet identified; no name was recognized. Select the student after viewing the scan.</p>}
            </>}
            {booklet.pages.filter(page => (page.ordinals.length === 0 && !page.missingAccepted) ||
              (page.ordinals.length > 1 && page.selected === null)).map(page => (
                <div key={page.page} className="space-y-1 text-sm">
                  <p>Page {page.page}: {page.ordinals.length ? 'choose the correct scan' : 'missing'}</p>
                  {page.ordinals.map(ordinal => (
                    <div key={ordinal} className="flex flex-wrap items-center gap-2">
                      <a className="inline-flex min-h-11 items-center text-primary underline"
                        href={pageLink(ordinal)} target="_blank" rel="noreferrer">View scanned page {ordinal}</a>
                      <Button variant="secondary" disabled={busy} onClick={() => void decide({
                        kind: 'duplicate', form: booklet.form, booklet: booklet.booklet, page: page.page, ordinal,
                      })}>Use this page</Button>
                    </div>
                  ))}
                  {!page.ordinals.length && <Button variant="secondary" disabled={busy} onClick={() => void decide({
                    kind: 'missing', form: booklet.form, booklet: booklet.booklet, page: page.page,
                  })}>Accept missing page</Button>}
                </div>
              ))}
          </section>
        ))}
        {review.unassigned.map(page => {
          const location = locations[page.ordinal] || { form: '', booklet: '', page: '' }
          const form = index.forms.find(candidate => candidate.code === location.form)
          const update = (next: Partial<typeof location>) => setLocations(current => ({
            ...current, [page.ordinal]: { ...location, ...next },
          }))
          return <section key={page.ordinal} className="space-y-2 rounded-control bg-surface-2 p-3">
            <p className="text-sm font-semibold">Unrecognized scanned page {page.ordinal}</p>
            <a className="inline-flex min-h-11 items-center text-primary underline" href={pageLink(page.ordinal)} target="_blank" rel="noreferrer">
              View scanned page {page.ordinal}
            </a>
            {mayLocateUnassignedPage(page.barcode) ? <><FormField label={`Form for scanned page ${page.ordinal}`}>
              <Select value={location.form} placeholder="Select form" disabled={busy}
                options={index.forms.map(item => ({ value: item.code, label: item.code }))}
                onChange={event => update({ form: event.target.value, booklet: '', page: '' })} />
            </FormField>
              {form && <div className="flex flex-wrap gap-3">
                <FormField label={`Booklet for scanned page ${page.ordinal}`}>
                  <Select value={location.booklet} placeholder="Select booklet" disabled={busy}
                    options={Array.from({ length: form.copies }, (_, i) => ({ value: String(i + 1), label: `Booklet ${i + 1}` }))}
                    onChange={event => update({ booklet: event.target.value })} />
                </FormField>
                <FormField label={`Page for scanned page ${page.ordinal}`}>
                  <Select value={location.page} placeholder="Select page" disabled={busy}
                    options={Array.from({ length: form.pageCount }, (_, i) => ({ value: String(i + 1), label: `Page ${i + 1}` }))}
                    onChange={event => update({ page: event.target.value })} />
                </FormField>
              </div>}
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || !location.form || !location.booklet || !location.page} onClick={() => void decide({
                  kind: 'locate', ordinal: page.ordinal, form: location.form, booklet: Number(location.booklet), page: Number(location.page),
                })}>Assign page</Button>
              </div></> : <p className="text-sm">This page has a different or invalid printed code and cannot be assigned to this test.</p>}
            <Button variant="secondary" disabled={busy} onClick={() => void decide({ kind: 'exclude', ordinal: page.ordinal })}>Exclude page</Button>
          </section>
        })}
        {(review.decisions?.length ?? 0) > 0 && <details>
          <summary className="min-h-11 cursor-pointer pt-3 text-sm font-medium text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus">Review saved decisions</summary>
          <ul className="space-y-2">
            {review.decisions.map((decision, decisionIndex) => {
              const booklet = 'form' in decision ? `${decision.form} · booklet ${decision.booklet}` : ''
              const student = decision.kind === 'student' ? index.roster.find(item => item.id === decision.studentId) : undefined
              const label = decision.kind === 'student' ? `${booklet}: assigned to ${student?.label || student?.name || 'student no longer on roster'}`
                : decision.kind === 'duplicate' ? `${booklet}, page ${decision.page}: use scanned page ${decision.ordinal}`
                : decision.kind === 'missing' ? `${booklet}, page ${decision.page}: accepted missing`
                : decision.kind === 'locate' ? `Scanned page ${decision.ordinal}: assigned to ${booklet}, page ${decision.page}`
                : decision.kind === 'exclude' ? `Scanned page ${decision.ordinal}: excluded`
                : `${booklet}: excluded`
              return <li key={`${decisionIndex}:${decision.kind}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{label}</span>
                {canUndoScanDecision(review, decisionIndex) && <Button variant="secondary" disabled={busy}
                  aria-label={`Undo ${label}`} onClick={() => void decide({ kind: 'undo', index: decisionIndex })}>Undo</Button>}
              </li>
            })}
          </ul>
        </details>}
        {review.booklets.every(booklet => booklet.ready && !overlaps.includes([review.id, booklet.form, booklet.booklet].join(':'))) && review.unassigned.length === 0 && <p className="text-sm">No pages need review.</p>}
      </>}
    </div>
  </ContentDialog>
    <ConfirmDialog isOpen={confirmRemoval} title="Remove scan batch?"
      description={hasImportedBooklets
        ? 'Removing this batch removes scan access for every imported student, including returned booklets. Saved answers, marks and feedback stay in Tests. Pika queues the PDF for deletion.'
        : 'This removes the scan from Tests and deletes its review decisions. Pika queues the PDF for deletion.'}
      confirmLabel="Remove batch" confirmVariant="danger" isCancelDisabled={busy} isConfirmDisabled={busy}
      errorMessage={error || undefined} onCancel={() => { setConfirmRemoval(false); setError('') }} onConfirm={removeBatch} />
    <ConfirmDialog isOpen={discardBooklet !== null} title="Exclude this booklet?"
      description="All pages in this booklet will be excluded from this scan. The original PDF will be kept."
      confirmLabel="Exclude booklet" confirmVariant="danger" isCancelDisabled={busy} isConfirmDisabled={busy}
      errorMessage={error || undefined} onCancel={() => { setDiscardBooklet(null); setError('') }}
      onConfirm={async () => {
        if (discardBooklet && await decide({ kind: 'discardBooklet', ...discardBooklet })) setDiscardBooklet(null)
      }} />
  </>
}
