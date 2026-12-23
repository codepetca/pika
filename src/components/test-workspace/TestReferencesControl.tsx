'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Paperclip, X } from 'lucide-react'
import { Button, IconButton, Input, Tooltip } from '@/ui'

interface TestReferencesControlProps {
  titles: string[]
  disabled?: boolean
  add: ReactNode
  children: (search: string) => ReactNode
}

export function TestReferencesControl({ titles, disabled, add, children }: TestReferencesControlProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const buttonRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const headingId = useId()
  const label = titles.length ? `References, ${titles.length}` : 'Add reference'
  const hasSearch = titles.length > 6

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !(event.target instanceof Element) || !panelRef.current?.contains(event.target) || event.target.closest('[role="menu"]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setOpen(false)
      setSearch('')
      buttonRef.current?.focus()
    }
    document.addEventListener('keydown', handleEscape, true)
    return () => document.removeEventListener('keydown', handleEscape, true)
  }, [open])

  function close() {
    setOpen(false)
    setSearch('')
    buttonRef.current?.focus()
  }

  return (
    <div className="relative shrink-0">
      <Tooltip content={label} disabled={open} side="top">
        <Button ref={buttonRef} type="button" variant="secondary" size="sm" disabled={disabled}
          aria-label={label} aria-expanded={open} aria-controls={panelId}
          onClick={() => open ? close() : setOpen(true)} className="h-11 gap-1.5 px-2 sm:px-3">
          <Paperclip className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">{titles.length ? 'References' : 'Add reference'}</span>
          {titles.length > 0 && <span>{titles.length}</span>}
        </Button>
      </Tooltip>
      <div ref={panelRef} id={panelId} data-handle-escape role="dialog" aria-labelledby={headingId} hidden={!open}
        className="absolute bottom-full left-0 z-30 mb-2 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-border bg-surface p-3 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h3 id={headingId} className="text-sm font-semibold text-text-default">References</h3>
          <IconButton ref={closeRef} label="Close references" icon={X} variant="ghost" onClick={close} />
        </div>
        {hasSearch && <Input aria-label="Search references" placeholder="Search references" value={search} onChange={(event) => setSearch(event.target.value)} />}
        <div className="mt-2 max-h-[min(24rem,50vh)] overflow-y-auto">{children(hasSearch ? search : '')}</div>
        <div className="mt-3">{add}</div>
      </div>
    </div>
  )
}
