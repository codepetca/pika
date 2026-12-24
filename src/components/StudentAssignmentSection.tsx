'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/ui'

/** Keep the contents mounted so folding a section preserves the student's work. */
export function StudentAssignmentSection({
  title,
  summary,
  collapsible = true,
  children,
}: {
  title: string
  summary?: ReactNode
  collapsible?: boolean
  children: ReactNode
}) {
  const panelId = useId()
  const [collapsed, setCollapsed] = useState(false)
  const expanded = !collapsible || !collapsed

  // Attention needed again. Keep the section open even after the issue clears.
  useEffect(() => {
    if (!collapsible) setCollapsed(false)
  }, [collapsible])

  return (
    <section className="shrink-0 rounded-card bg-surface-panel shadow-sm">
      <h2 className={summary && expanded ? 'border-b border-border' : undefined}>
        {collapsible ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            fullWidth
            className="min-h-11 justify-between px-4 font-semibold text-text-default focus-visible:ring-inset focus-visible:ring-offset-0"
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => setCollapsed(value => !value)}
          >
            {title}
            <span className="flex items-center gap-3">
              {summary}
              <ChevronDown aria-hidden="true" className={expanded ? 'h-4 w-4 rotate-180 text-text-muted' : 'h-4 w-4 text-text-muted'} />
            </span>
          </Button>
        ) : (
          <span className="flex min-h-11 items-center justify-between gap-2 px-4 text-sm font-semibold text-text-default">
            <span>{title}</span>
            {summary}
          </span>
        )}
      </h2>
      <div id={panelId} hidden={!expanded}>{children}</div>
    </section>
  )
}
