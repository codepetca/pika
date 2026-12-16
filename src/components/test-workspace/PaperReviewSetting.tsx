'use client'

import { useEffect, useState } from 'react'
import { SettingsSwitchRow } from '@/components/settings/SettingsSwitchRow'
import { fetchJSON } from '@/lib/request-cache'
import { paperReviewSettingSchema, type PaperReviewSettingState } from '@/lib/validations/paper-review-setting'
import { Button } from '@/ui'

export function PaperReviewSetting({ testId, onAvailability }: { testId: string; onAvailability?: (id: string, available: boolean) => void }) {
  const url = `/api/teacher/tests/${encodeURIComponent(testId)}/paper/review`
  const [setting, setSetting] = useState<PaperReviewSettingState | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    setSetting(null)
    void fetchJSON(url, { init: { cache: 'no-store', signal: controller.signal } })
      .then(data => {
        if (controller.signal.aborted) return
        const result = paperReviewSettingSchema.parse(data)
        setSetting(result)
        onAvailability?.(testId, result.has_paper)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [url, retry, testId, onAvailability])

  async function save(enabled: boolean) {
    setSaving(true)
    try {
      const data = await fetchJSON(url, { init: {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
      } })
      setSetting(paperReviewSettingSchema.parse(data))
    } catch {
      // A failed response does not prove the change was rolled back.
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  if (failed) return (
    <div role="alert" className="flex items-center justify-between gap-2 border-b border-border px-3 text-sm text-danger">
      Couldn’t confirm paper review access.
      <Button type="button" variant="ghost" size="sm" onClick={() => setRetry(value => value + 1)}>Retry</Button>
    </div>
  )
  if (!setting?.has_paper) return null
  return (
    <SettingsSwitchRow
      checked={setting.enabled}
      onChange={save}
      disabled={saving}
      ariaLabel="Allow detailed paper review"
      className="shrink-0 border-b border-border px-3 py-2"
    >
      <span className="font-medium">Allow detailed paper review</span>
      <p role="status" className="text-xs text-text-muted">
        {saving ? 'Saving…' : setting.enabled
          ? 'After return, students can review questions, answers and scans on a computer.'
          : 'After return, students see only marks and feedback for paper submissions.'}
      </p>
    </SettingsSwitchRow>
  )
}
