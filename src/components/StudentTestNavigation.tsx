'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Circle, CircleCheck, Flag } from 'lucide-react'
import { Button, Tabs, TabPanel } from '@/ui'

type Filter = 'all' | 'unanswered' | 'flagged'

interface Props {
  title?: ReactNode
  references?: ReactNode
  questions: { id: string; number: number; answered: boolean; flagged: boolean }[]
  disabled: boolean
  onJump: (id: string) => void
}

export function StudentTestNavigation({ title, references, questions, disabled, onJump }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState(false)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const unanswered = questions.filter(question => !question.answered)
  const flagged = questions.filter(question => question.flagged)
  const rows = { all: questions, unanswered, flagged }[filter]
  const tabId = (key: Filter) => id + '-' + key
  const panelId = () => id + '-panel'

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  useEffect(() => {
    if (!open) return
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  return (
    <>
      {title && <h2 className="mb-1 text-base font-bold lg:hidden">{title}</h2>}
      <div className="sticky top-0 z-local-menu flex items-center justify-between gap-1 border-b border-border bg-surface lg:gap-3">
        {title && <h2 className="hidden min-w-0 flex-1 py-2 text-lg font-bold lg:block">{title}</h2>}
        <div
          ref={root}
          onKeyDown={event => {
            if (open && event.key === 'Escape') {
              event.stopPropagation()
              setOpen(false)
              trigger.current?.focus()
            }
          }}
        >
          <Button
            ref={trigger}
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1 whitespace-nowrap px-1 text-text-default"
            disabled={disabled}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={() => {
              setFilter('all')
              setOpen(!open)
            }}
          >
            {questions.length - unanswered.length} of {questions.length} answered
            <ChevronDown aria-hidden="true" className={open ? 'size-4 rotate-180' : 'size-4'} />
          </Button>
          {open && (
            <div id={id} className="absolute right-0 top-full mt-1 flex max-h-[min(28rem,70cqh)] w-full max-w-sm flex-col overflow-y-auto rounded-xl border border-border bg-surface p-2 shadow-lg">
              <Tabs<Filter>
                ariaLabel="Filter questions"
                value={filter}
                onValueChange={setFilter}
                getTabId={tabId}
                getPanelId={panelId}
                className="shrink-0 justify-between border-b border-border [&>button]:px-1 [&>button]:text-xs sm:[&>button]:text-sm"
                items={[
                  { value: 'all', label: 'All ' + questions.length },
                  { value: 'unanswered', label: 'Unanswered ' + unanswered.length },
                  { value: 'flagged', label: 'Flagged ' + flagged.length },
                ]}
              />
              <TabPanel key={filter} id={panelId()} labelledBy={tabId(filter)} className="min-h-0 overflow-y-auto">
                {rows.length === 0 && (
                  <p className="p-3 text-sm text-text-muted">
                    {filter === 'flagged' ? 'No flagged questions' : 'All questions answered'}
                  </p>
                )}
                {rows.map(question => {
                  const Status = question.answered ? CircleCheck : Circle
                  const label = question.answered ? 'Answered' : 'Unanswered'
                  return (
                    <Button
                      key={question.id}
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="grid w-full grid-cols-[1fr_auto_1fr] px-2 text-left text-text-default focus-visible:ring-inset"
                      aria-label={`Question ${question.number}, ${label}${question.flagged ? ', flagged' : ''}`}
                      onClick={() => {
                        setOpen(false)
                        onJump(question.id)
                      }}
                    >
                      <span>Question {question.number}</span>
                      <Status aria-hidden="true" className="size-[18px] text-text-muted" />
                      {question.flagged && <Flag aria-hidden="true" className="size-4 justify-self-end fill-current text-primary" />}
                    </Button>
                  )
                })}
              </TabPanel>
            </div>
          )}
        </div>
        {references}
      </div>
    </>
  )
}
