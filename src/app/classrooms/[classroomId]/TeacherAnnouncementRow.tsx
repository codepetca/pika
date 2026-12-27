import { useMemo, useState, type Ref } from 'react'
import { ChevronUp, Clock, FileText, Pencil } from 'lucide-react'
import { AnnouncementContent } from '@/components/AnnouncementContent'
import {
  formatAnnouncementTimestamp,
  getAnnouncementPublicationTimestamp,
  normalizeAnnouncementTitle,
} from '@/lib/announcements'
import { announcementPreview } from '@/lib/teacher-announcements'
import type { Announcement } from '@/types'
import { Button, cn } from '@/ui'

interface Props {
  announcement: Announcement
  pending: boolean
  returnFocusRef?: Ref<HTMLButtonElement>
  onEdit?: (item: Announcement) => void
  saving: boolean
}

export function TeacherAnnouncementRow({ announcement, pending, onEdit, returnFocusRef, saving }: Props) {
  const [expanded, setExpanded] = useState(false)
  const title = normalizeAnnouncementTitle(announcement.title)
  const preview = useMemo(() => announcementPreview(announcement.content), [announcement.content])
  const needsShortName = !title && (expanded || preview.length > 80)
  const draft = announcement.is_draft
  const scheduled = pending && !draft
  const timestamp = draft ? announcement.updated_at
    : scheduled ? announcement.scheduled_for! : getAnnouncementPublicationTimestamp(announcement)
  const StatusIcon = draft ? FileText : Clock

  return (
    <div className="flex items-start gap-1 px-2 py-1">
      <div className="min-w-0 flex-1">
        <Button
          variant="ghost"
          size="sm"
          fullWidth
          ref={saving ? returnFocusRef : undefined}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="block px-1 py-2 text-left font-normal sm:px-2"
        >
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {pending && (
              <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium',
                draft ? 'bg-surface-2 text-text-muted' : 'bg-warning-bg text-warning')}>
                <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {draft ? 'Draft' : 'Scheduled'}
              </span>
            )}
            <time dateTime={timestamp} className={cn('text-xs sm:order-last sm:ml-auto', scheduled ? 'text-warning' : 'text-text-muted')}>
              {draft && 'Saved '}{formatAnnouncementTimestamp(timestamp)}
              {!pending && announcement.updated_at !== announcement.created_at && ' (edited)'}
            </time>
            {needsShortName && <span className="sr-only">{preview.slice(0, 80)}</span>}
            {expanded && <ChevronUp aria-hidden="true" className="ml-auto h-4 w-4 sm:order-last sm:ml-0" />}
            {(title || !expanded) && (
              <span aria-hidden={needsShortName} className={cn('w-full break-words font-semibold text-text-default sm:min-w-0 sm:flex-1',
                !expanded && 'line-clamp-2 sm:line-clamp-1')}>
                {title ?? preview}
              </span>
            )}
          </span>
          {title && !expanded && (
            <span aria-hidden="true" className="mt-1 line-clamp-2 break-words text-text-muted sm:line-clamp-1">{preview}</span>
          )}
        </Button>
        {expanded && <AnnouncementContent className="px-1 pb-3 sm:px-2" content={announcement.content} />}
      </div>
      {onEdit && (
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 px-2 sm:self-center"
          ref={saving ? undefined : returnFocusRef}
          disabled={saving}
          onClick={() => onEdit(announcement)}
          aria-label={`Edit announcement: ${title ?? preview.slice(0, 80)}`}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
