'use client'

import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { format, parseISO } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { Button, ConfirmDialog, DialogPanel, FormField, Input, Select } from '@/ui'
import { canUndoDate, itemDate, refreshCalendarItem, saveCalendarMove, type CalendarItem, type CalendarMove } from '@/lib/calendar-move'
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
  const title = useId()
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } }))
  const [drag, setDrag] = useState<{ item: CalendarItem; touch: boolean } | null>(null)
  const [target, setTarget] = useState('')
  const [picker, setPicker] = useState<Request | null>(null)
  const [confirmation, setConfirmation] = useState<{ request: Request; move: CalendarMove } | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const region = useRef<HTMLDivElement>(null)
  const enabled = !classroom.archived_at
  const start = classroom.start_date ?? undefined
  const end = classroom.end_date ?? undefined
  const choices = picker ? items.filter(item => itemDate(item)).sort((a, b) => itemDate(a).localeCompare(itemDate(b))) : []

  useLayoutEffect(() => () => { pending.current?.abort() }, [enabled])
  useEffect(() => {
    if (!feedback || feedback.error) return
    const timer = window.setTimeout(() => setFeedback(null), 10000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  const open = useCallback((item: CalendarItem) => {
    if (!enabled || pending.current || !item) return
    setFeedback(null)
    setPicker({ item, date: itemDate(item) })
  }, [enabled])
  useImperativeHandle(ref, () => ({ open: () => {
    const first = items.find(item => itemDate(item))
    if (first) open(first)
  } }))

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
        <DialogPanel isOpen onClose={() => setPicker(null)} ariaLabelledBy={title} maxWidth="max-w-sm">
          <h2 id={title} className="mb-4 text-base font-semibold">Move date</h2>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(picker) }}>
            <FormField label="Assignment or test">
              <Select value={keyOf(picker.item)} options={choices.map(item => ({
                value: keyOf(item), label: `${'due_at' in item ? 'Due' : 'Test'} · ${item.title} · ${dayLabel(itemDate(item))}`,
              }))} onChange={event => {
                const item = choices.find(row => keyOf(row) === event.target.value)
                if (item) open(item)
              }} />
            </FormField>
            <FormField label={'due_at' in picker.item ? 'Due date' : 'Test date'} hint={`Currently ${dateLabel(picker.item)}`}>
              <Input required type="date" min={start} max={end} value={picker.date}
                onChange={event => setPicker({ ...picker, date: event.target.value })} />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setPicker(null)}>Cancel</Button>
              <Button type="submit" disabled={!picker.date || picker.date === itemDate(picker.item)}>Move</Button>
            </div>
          </form>
        </DialogPanel>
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
