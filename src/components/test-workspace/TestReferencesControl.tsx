'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronUp, Paperclip, X } from 'lucide-react'
import { Button, IconButton, Input, Tooltip } from '@/ui'

interface TestReferencesControlProps {
  titles: string[]
  disabled?: boolean
  add: (placement: 'up' | 'down') => ReactNode
  children: (search: string) => ReactNode
}

export function TestReferencesControl({ titles, disabled, add, children }: TestReferencesControlProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const headingId = useId()
  const label = titles.length ? `References, ${titles.length}` : 'References'
  const hasSearch = titles.length > 6

  useEffect(() => {
    if (!open) return
    panelRef.current?.focus({ preventScroll: true })
    function handleKeys(event: KeyboardEvent) {
      // A nested editor restores focus programmatically. Only keyboard traversal
      // and direct pointer interaction outside this panel should dismiss it.
      if (event.key === 'Tab' && event.target instanceof Element && panelRef.current?.contains(event.target)) {
        document.addEventListener('focusin', dismissOutside, { once: true, capture: true })
      }
      if (event.key !== 'Escape' || !(event.target instanceof Element) || !panelRef.current?.contains(event.target) || event.target.closest('[role="menu"]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setOpen(false)
      setSearch('')
      buttonRef.current?.focus()
    }
    function dismissOutside(event: Event) {
      const target = event.target
      if (!(target instanceof Element) || panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      // A document editor or file picker can temporarily own focus in its own dialog.
      if (target.closest('[role="dialog"]') !== buttonRef.current?.closest('[role="dialog"]')) return
      setOpen(false)
      setSearch('')
    }
    document.addEventListener('keydown', handleKeys, true)
    document.addEventListener('pointerdown', dismissOutside, true)
    return () => {
      document.removeEventListener('keydown', handleKeys, true)
      document.removeEventListener('pointerdown', dismissOutside, true)
      document.removeEventListener('focusin', dismissOutside, true)
    }
  }, [open])

  function close() {
    setOpen(false)
    setSearch('')
    buttonRef.current?.focus()
  }

  return (
    <div className="shrink-0">
      <Tooltip content={label} disabled={open} side="top">
        <Button ref={buttonRef} type="button" variant="secondary" size="sm" disabled={disabled}
          aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={panelId}
          onClick={() => open ? close() : setOpen(true)} className="h-11 gap-1.5 px-2 sm:px-3">
          <Paperclip className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">References</span>
          {titles.length > 0 && <span className="rounded bg-info-bg px-1.5 text-xs text-primary">{titles.length}</span>}
          <ChevronUp aria-hidden="true" className={open ? 'hidden h-4 w-4 rotate-180 sm:block' : 'hidden h-4 w-4 sm:block'} />
        </Button>
      </Tooltip>
      <div hidden={!open} className="pointer-events-none absolute inset-x-3 bottom-16 top-3 z-popover max-w-sm sm:inset-x-4">
        <div className="flex h-full flex-col justify-end">
          <div ref={panelRef} tabIndex={-1} id={panelId} data-handle-escape role="dialog" aria-labelledby={headingId}
            className="pointer-events-auto flex min-h-0 flex-col rounded-lg border border-border bg-surface p-3 shadow-lg outline-none">
            <div className="flex items-center justify-between gap-2">
              <h3 id={headingId} className="text-sm font-semibold text-text-default">References</h3>
              <div className="ml-auto">{add(titles.length < 2 ? 'up' : 'down')}</div>
              <IconButton label="Close references" icon={X} variant="ghost" onClick={close} />
            </div>
            {hasSearch && <Input aria-label="Search references" placeholder="Search references" value={search} onChange={(event) => setSearch(event.target.value)} />}
            {!titles.length && <p className="py-2 text-sm text-text-muted">No references yet</p>}
            <div className={hasSearch ? 'mt-2 h-96 overflow-y-auto' : 'mt-2 max-h-96 overflow-y-auto'}>
              {hasSearch && !titles.some(title => title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())) &&
                <p className="py-2 text-sm text-text-muted">No matching references</p>}
              {children(hasSearch ? search : '')}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
