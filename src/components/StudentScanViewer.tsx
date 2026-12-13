'use client'

import { useEffect, useState } from 'react'
import type { TestQuestionResult } from '@/components/StudentTestResults'
import { MarkedScanViewer } from '@/components/MarkedScanViewer'
import { loadPaperScanMetadata, type PaperScanMetadata } from '@/lib/paper-scan-metadata'

export function StudentScanViewer({ testId, onAccessChange, results }: { testId: string; onAccessChange: () => void; results: TestQuestionResult[] }) {
  const [scan, setScan] = useState<PaperScanMetadata | null>(null)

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

  return <MarkedScanViewer key={scan.url} scan={scan} results={results} />
}
