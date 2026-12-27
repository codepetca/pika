'use client'

import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { Button, ConfirmDialog, DialogPanel, FormField, Input } from '@/ui'
import { calendarMoveChoices, canUndoDate, itemDate, refreshCalendarItem, saveCalendarMove, type CalendarItem, type CalendarMove } from '@/lib/calendar-move'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { CLASSROOM_CALENDAR_TIMEZONE } from '@/lib/calendar-items'
import type { Classroom } from '@/types'

const Picker = createContext<((item: CalendarItem) => void) | null>(null)
const keyOf = (item: CalendarItem) => ('due_at' in item ? 'assignment:' : 'test:') + item.id
const dayLabel = (date: string) => format(parseISO(date), 'EEE MMM d')
const dateLabel = (item: CalendarItem) => 'due_at' in item
  ? formatInTimeZone(item.due_at, CLASSROOM_CALENDAR_TIMEZONE, 'EEE MMM d, h:mm a')
  : dayLabel(itemDate(item))

type CellProps = ComponentProps<'div'> & { 'data-calendar-date'?: string }
export function CalendarDayTarget(props: CellProps) {
  const enabled = useContext(Picker)
  const date = props['data-calendar-date']
  return enabled && date ? <DropDay date={date} {...props} /> : <div {...props} />
}

function DropDay({ date, ...props }: CellProps & { date: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: date })
  return <div {...props} ref={setNodeRef} data-drop-target={isOver || undefined} />
}

type ChipProps = { item: CalendarItem; children: ReactNode }
export function CalendarChip({ item, children }: ChipProps) {
  const open = useContext(Picker)
  return open ? <DragChip item={item} open={open}>{children}</DragChip> : <>{children}</>
}

function DragChip({ item, children, open }: ChipProps & { open: (item: CalendarItem) => void }) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: keyOf(item), data: { item } })
  return (
    <div ref={setNodeRef} {...listeners} data-calendar-chip={keyOf(item)}
      className={`min-w-0 max-w-full select-none [&_button]:cursor-grab ${isDragging ? 'opacity-50' : ''}`}
      onContextMenu={event => {
        event.preventDefault()
        if (!isDragging) open(item)
      }}
      onKeyDown={event => {
        if (event.key === 'F10' && event.shiftKey) {
          event.preventDefault()
          open(item)
        }
      }}>
      {children}
    </div>
  )
}

type Props = { classroom: Classroom; items: CalendarItem[]; children: ReactNode }
export type CalendarMoveHandle = { open: () => void }
type Request = { item: CalendarItem; date: string; restore?: CalendarItem }
type Feedback = { text: string; error?: boolean; undo?: Request }

export const CalendarMoves = forwardRef<CalendarMoveHandle, Props>(function CalendarMoves({ classroom, items, children }, ref) {
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } }))
  const [drag, setDrag] = useState<{ item: CalendarItem; touch: boolean } | null>(null)
  const [target, setTarget] = useState('')
  const [picker, setPicker] = useState<{ item?: CalendarItem } | null>(null)
  const [confirmation, setConfirmation] = useState<{ request: Request; move: CalendarMove } | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const region = useRef<HTMLDivElement>(null)
  const enabled = !classroom.archived_at
  const start = classroom.start_date ?? undefined
  const end = classroom.end_date ?? undefined

  useLayoutEffect(() => () => { pending.current?.abort() }, [enabled])
  useEffect(() => {
    if (!feedback || feedback.error) return
    const timer = window.setTimeout(() => setFeedback(null), 10000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  const open = useCallback((item?: CalendarItem) => {
    if (!enabled || pending.current) return
    setFeedback(null)
    setPicker({ item })
  }, [enabled])
  useImperativeHandle(ref, () => ({ open: () => open() }), [open])

  async function submit(request: Request, approved?: CalendarMove) {
    const { item, date, restore } = request
    if (pending.current || !enabled || date === itemDate(item)) return
    const owner = new AbortController()
    pending.current = owner
    const returnFocus = document.activeElement?.matches(':focus-visible') || !!picker || !!confirmation
    setFeedback(null)
    setBusy(true)
    setPicker(null)
    setConfirmation(null)
    try {
      if ((start && date < start) || (end && date > end)) throw new Error('Choose a day in this term.')
      const move = await saveCalendarMove(classroom.id, item, date, approved?.affected, restore)
      if (move.warning) {
        if (!owner.signal.aborted) setConfirmation({ request, move })
        return
      }
      refreshCalendarItem(classroom.id, move.next, true)
      if (!owner.signal.aborted) {
        setFeedback({
          text: `${item.title} moved to ${dayLabel(date)}`,
          undo: !restore && move.canUndo && canUndoDate(item, start, end)
            ? { item: move.next, date: itemDate(item), restore: item } : undefined,
        })
        if (returnFocus) requestAnimationFrame(() => {
          const root = region.current
          if (!root || (document.activeElement !== document.body && !root.contains(document.activeElement))) return
          const chip = Array.from(root.querySelectorAll<HTMLElement>('[data-calendar-chip]'))
            .find(node => node.dataset.calendarChip === keyOf(item))
          if (document.activeElement === document.body || chip?.contains(document.activeElement)) {
            (chip?.querySelector('button') ?? root.querySelector<HTMLElement>('[aria-label="Calendar dates"]'))?.focus()
          }
        })
      }
    } catch (error) {
      refreshCalendarItem(classroom.id, item)
      if (owner.signal.aborted) return
      setFeedback({ error: true, text: error instanceof Error ? error.message : 'Could not move this item.' })
    } finally {
      pending.current = null
      if (!owner.signal.aborted) setBusy(false)
    }
  }

  if (!enabled) return <>{children}</>
  return (
    <Picker.Provider value={open}>
      <DndContext sensors={sensors} collisionDetection={pointerWithin}
        autoScroll={drag?.touch ? false : { threshold: { x: 0.04, y: 0.045 }, acceleration: 5 }}
        onDragStart={({ active, activatorEvent }) => {
          setTarget('')
          setDrag({ item: active.data.current?.item, touch: activatorEvent.type === 'touchstart' })
        }}
        onDragOver={({ over }) => setTarget(over ? String(over.id) : '')}
        onDragCancel={() => setDrag(null)}
        onDragEnd={({ active, over, activatorEvent }) => {
          setDrag(null)
          const item: CalendarItem = active.data.current?.item
          if (!over || !item) return
          if (over.id !== itemDate(item)) void submit({ item, date: String(over.id) })
          else if (activatorEvent.type === 'touchstart') open(item)
        }}>
        <div ref={region} className="contents">{children}</div>
        <DragOverlay dropAnimation={null} className="pointer-events-none">
          {drag && <div className={`rounded-control bg-calendar-assessment-bg px-2 py-1 text-sm text-calendar-assessment shadow-dialog ${drag.touch ? '-translate-y-full' : ''}`}>
            <div className="truncate">{drag.item.title}</div>
            {target && <div className="font-semibold">{dayLabel(target)}</div>}
          </div>}
        </DragOverlay>
      </DndContext>
      {picker && (
        <MovePicker items={items} initialItem={picker.item} start={start} end={end}
          onClose={() => setPicker(null)} onMove={request => void submit(request)} />
      )}
      {confirmation && <ConfirmDialog isOpen title={`Move ${confirmation.move.item.title}?`}
        description={`${dayLabel(itemDate(confirmation.move.item))} → ${dateLabel(confirmation.move.next)}\n${confirmation.move.warning}`} confirmLabel="Move" onCancel={() => setConfirmation(null)}
        onConfirm={() => submit(confirmation.request, confirmation.move)} />}
      {(busy || feedback) && <div className="fixed inset-x-3 bottom-4 z-sticky-table flex justify-center pointer-events-none">
        <div className="pointer-events-auto flex min-w-0 items-center gap-3 rounded-dialog border border-border bg-surface px-4 py-1 text-sm shadow-dialog">
          <span role={feedback?.error ? 'alert' : 'status'} className="min-w-0 break-words py-2">{busy ? 'Checking date…' : feedback?.text}</span>
          {feedback?.undo && <Button variant="ghost" onClick={() => void submit(feedback.undo!)}>Undo</Button>}
          {feedback?.error && <Button variant="ghost" onClick={() => setFeedback(null)}>Dismiss</Button>}
        </div>
      </div>}
    </Picker.Provider>
  )
})

const previewCount = 5

function MovePicker({ items, initialItem, start, end, onClose, onMove }: {
  items: CalendarItem[]
  initialItem?: CalendarItem
  start?: string
  end?: string
  onClose: () => void
  onMove: (request: Request) => void
}) {
  const title = useId()
  const today = useTorontoToday()
  const { upcoming, earlier } = useMemo(() => calendarMoveChoices(items, today), [items, today])
  // An empty Upcoming group may just mean the other source is still loading.
  const [past, setPast] = useState(() =>
    !!initialItem && earlier.some(row => keyOf(row.item) === keyOf(initialItem)))
  const [expanded, setExpanded] = useState(() => !!initialItem &&
    (past ? earlier : upcoming).findIndex(row => keyOf(row.item) === keyOf(initialItem)) >= previewCount)
  const [item, setItem] = useState(initialItem)
  const [date, setDate] = useState(initialItem ? itemDate(initialItem) : '')
  const showEarlier = earlier.length > 0 && (past || !upcoming.length)
  const choices = showEarlier ? earlier : upcoming
  const visible = expanded ? choices : choices.slice(0, previewCount)
  const rows = useRef<HTMLUListElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const focusRow = useRef<string | null>(null)

  useLayoutEffect(() => {
    if (!focusRow.current) return
    if (item) {
      input.current?.focus()
    } else {
      const buttons = Array.from(rows.current?.querySelectorAll('button') ?? [])
      const target = buttons.find(button => button.dataset.choice === focusRow.current) ?? buttons[0]
      target?.focus()
      focusRow.current = null
    }
  }, [item, expanded, showEarlier])

  return (
    <DialogPanel isOpen onClose={onClose} ariaLabelledBy={title} maxWidth="max-w-sm">
      <h2 id={title} className="mb-3 text-base font-semibold">Move date</h2>
      {item ? (
        <form className="min-h-0 space-y-4 overflow-y-auto p-1"
          onSubmit={event => { event.preventDefault(); onMove({ item, date }) }}>
          <Button type="button" variant="ghost" size="sm" fullWidth
            className="justify-start px-0 text-left text-text-default"
            aria-label={`Choose another assignment or test, currently ${item.title}`}
            onClick={() => {
              focusRow.current = keyOf(item)
              setItem(undefined)
            }}>
            <ChevronLeft aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{item.title}</span>
          </Button>
          <FormField label={'due_at' in item ? 'Due date' : 'Test date'} hint={`Currently ${dateLabel(item)}`}>
            <Input ref={input} required type="date" min={start} max={end} value={date}
              onChange={event => setDate(event.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!date || date === itemDate(item)}>Move</Button>
          </div>
        </form>
      ) : (
        <>
          <div><h3 className="mb-1 text-xs font-semibold text-text-muted">{showEarlier ? 'Earlier' : 'Upcoming'}</h3></div>
          <ul ref={rows} className="min-h-0 divide-y divide-border overflow-y-auto border-b border-border p-1">
            {visible.map(row => (
              <li key={keyOf(row.item)}>
                <Button data-choice={keyOf(row.item)} variant="ghost" size="sm" fullWidth
                  className="gap-3 px-0 py-3 text-left font-normal text-text-default"
                  onClick={() => {
                    focusRow.current = keyOf(row.item)
                    setPast(showEarlier)
                    setItem(row.item)
                    setDate(row.date)
                  }}>
                  <span className="min-w-0 flex-1 break-words">
                    <strong className="font-semibold">{'due_at' in row.item ? 'Due' : 'Test'}</strong> · {row.item.title}
                  </span>
                  <time dateTime={row.date} className="shrink-0 text-xs text-text-muted">{dayLabel(row.date)}</time>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                </Button>
              </li>
            ))}
            {!choices.length && <li className="text-sm text-text-muted">No dated assignments or tests.</li>}
          </ul>
          <div className="mt-2 flex shrink-0 flex-wrap justify-between gap-1">
            {earlier.length > 0 && upcoming.length > 0 && (
              <Button variant="ghost" size="sm" className="px-0 text-primary" onClick={() => {
                focusRow.current = keyOf((showEarlier ? upcoming : earlier)[0].item)
                setPast(!showEarlier)
                setExpanded(false)
              }}>
                {showEarlier ? 'Upcoming' : 'Earlier'} ({showEarlier ? upcoming.length : earlier.length})
              </Button>
            )}
            {choices.length > previewCount && (
              <Button variant="ghost" size="sm" className="ml-auto px-0 text-primary" aria-expanded={expanded}
                onClick={() => {
                  focusRow.current = keyOf(choices[expanded ? 0 : previewCount].item)
                  setPast(showEarlier)
                  setExpanded(!expanded)
                }}>
                {expanded ? 'Show less' : `Show ${choices.length - previewCount} more`}
              </Button>
            )}
          </div>
        </>
      )}
    </DialogPanel>
  )
}
