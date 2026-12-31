'use client'

import { useId, type ReactNode } from 'react'
import { DialogPanel } from '@/ui'

interface ScheduleDialogProps {
  isOpen: boolean
  onClose: () => void
  busy: boolean
  title: string
  context?: string
  children: ReactNode
  footer?: ReactNode
}

/** Keep the affected date/classes and the action in view while the list scrolls. */
export function TeacherScheduleDialog({ isOpen, onClose, busy, title, context, children, footer }: ScheduleDialogProps) {
  const titleId = useId()
  return (
    <DialogPanel isOpen={isOpen} onClose={onClose} closeDisabled={busy} maxWidth="max-w-lg" ariaLabelledBy={titleId}>
      <div className="mb-3 min-h-control shrink-0 break-words">
        <h2 id={titleId} className="pr-12 text-lg font-semibold leading-6 text-text-default">{title}</h2>
        {context && <p className="mt-0.5 pr-2 text-sm text-text-muted">{context}</p>}
      </div>
      <div className="-mx-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain px-1">{children}</div>
      {footer && <div className="mt-3 flex shrink-0 flex-wrap items-center justify-end gap-2">{footer}</div>}
    </DialogPanel>
  )
}
