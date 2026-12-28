'use client'

import { createContext, forwardRef, useContext, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { Button, ConfirmDialog, DialogPanel, FormField, Input } from '@/ui'
import { calendarMoveChoices, canUndoDate, itemDate, refreshCalendarItem, sameDeadline, saveCalendarMove, type CalendarItem, type CalendarMove } from '@/lib/calendar-move'
import { useTorontoToday } from '@/hooks/use-toronto-today'
import { CLASSROOM_CALENDAR_TIMEZONE } from '@/lib/calendar-items'
import type { Classroom } from '@/types'

const Picker = createContext<((item: CalendarItem) => void) | null>(null)
const DragRoom = createContext<{ roomId?: string; multi: boolean }>({ multi: false })
const keyOf = (item: CalendarItem) => ('due_at' in item ? 'assignment:' : 'test:') + item.id
const same = (a: CalendarItem, b: CalendarItem) => keyOf(a) === keyOf(b) &&
  ('due_at' in a && 'due_at' in b ? sameDeadline(a.due_at, b.due_at) && a.is_draft === b.is_draft :
    'status' in a && 'status' in b && a.test_date === b.test_date && a.status === b.status)
const dayLabel = (date: string) => format(parseISO(date), 'EEE MMM d')
const dateLabel = (item: CalendarItem) => 'due_at' in item
  ? formatInTimeZone(item.due_at, CLASSROOM_CALENDAR_TIMEZONE, 'EEE MMM d, h:mm a')
  : dayLabel(itemDate(item))

type CellProps = ComponentProps<'div'> & { 'data-calendar-date'?: string; 'data-calendar-room'?: string }
export function CalendarDayTarget(props: CellProps) {
  const enabled = useContext(Picker)
  const date = props['data-calendar-date']
  return enabled && date ? <DropDay date={date} {...props} /> : <div {...props} />
}

function DropDay({ date, ...props }: CellProps & { date: string }) {
  const id = useId()
  const drag = useContext(DragRoom)
  const roomId = props['data-calendar-room']
  const allowed = drag.multi ? !!roomId && roomId === drag.roomId : !roomId || roomId === drag.roomId
  const { setNodeRef, isOver } = useDroppable({ id, data: { date, roomId }, disabled: !allowed })
  return <div {...props} ref={setNodeRef} data-drop-target={(allowed && isOver) || undefined} />
}

type ChipProps = { item: CalendarItem; children: ReactNode }
export function CalendarChip({ item, children }: ChipProps) {
  const open = useContext(Picker)
  return open ? <DragChip item={item} open={open}>{children}</DragChip> : <>{children}</>
}

function DragChip({ item, children, open }: ChipProps & { open: (item: CalendarItem) => void }) {
  const id = useId()
  const { listeners, setNodeRef, isDragging } = useDraggable({ id, data: { item } })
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

export type CalendarMoveRoom = Pick<Classroom, 'id' | 'start_date' | 'end_date' | 'title'> & { items: CalendarItem[] }
type Props = ({ classroom: Classroom; items: CalendarItem[]; rooms?: never } | { rooms: CalendarMoveRoom[]; classroom?: never; items?: never }) & { children: ReactNode; onBusyChange?: (busy: boolean) => void }
export type CalendarMoveHandle = { open: (item?: CalendarItem) => void }
type Request = { item: CalendarItem; date: string; roomId?: string; restore?: CalendarItem; previousItems?: CalendarItem[] }
type Feedback = { text: string; error?: boolean; undo?: Request }

export const CalendarMoves = forwardRef<CalendarMoveHandle, Props>(function CalendarMoves({ classroom, items, rooms, children, onBusyChange }, ref) {
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } }))
  const [drag, setDrag] = useState<{ item: CalendarItem; roomId: string; touch: boolean } | null>(null)
  const [target, setTarget] = useState('')
  const [picker, setPicker] = useState<{ item?: CalendarItem; roomId?: string } | null>(null)
  const [confirmation, setConfirmation] = useState<{ request: Request; move: CalendarMove } | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const region = useRef<HTMLDivElement>(null)
  const focusAfterSave = useRef<CalendarItem | null>(null)
  const isWeek = !!rooms
  const enabled = rooms ? true : !classroom?.archived_at
  const allRooms: CalendarMoveRoom[] = rooms ?? (classroom ? [{ ...classroom, items: items ?? [] }] : [])
  const findRoom = (item: CalendarItem) => {
    const exact = allRooms.filter(room => room.items.includes(item))
    if (exact.length === 1) return exact[0]
    if (rooms) return undefined
    const matching = allRooms.filter(room => room.items.some(row => keyOf(row) === keyOf(item)))
    return matching.length === 1 ? matching[0] : undefined
  }
  const pickerRoom = picker?.roomId ? allRooms.find(room => room.id === picker.roomId) : allRooms[0]

  const busyCallback = useRef(onBusyChange)
  busyCallback.current = onBusyChange
  useLayoutEffect(() => () => {
    if (pending.current) {
      pending.current.abort()
      pending.current = null
      busyCallback.current?.(false)
    }
  }, [enabled])
  useEffect(() => {
    if (!feedback || feedback.error) return
    const timer = window.setTimeout(() => setFeedback(null), 10000)
    return () => window.clearTimeout(timer)
  }, [feedback])
  useEffect(() => {
    const item = focusAfterSave.current
    if (!feedback || feedback.error || !item) return
    focusAfterSave.current = null
    const frame = requestAnimationFrame(() => {
      const root = region.current
      if (!root || (document.activeElement !== document.body && !root.contains(document.activeElement))) return
      const chip = Array.from(root.querySelectorAll<HTMLElement>('[data-calendar-chip]'))
        .find(node => node.dataset.calendarChip === keyOf(item))
      if (document.activeElement === document.body || chip?.contains(document.activeElement)) {
        (isWeek ? root :
          chip?.querySelector('button') ?? root.querySelector<HTMLElement>('[aria-label="Calendar dates"]'))?.focus()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [feedback, isWeek])

  function open(item?: CalendarItem) {
    if (!enabled || pending.current) return
    const room = item ? findRoom(item) : rooms ? undefined : allRooms[0]
    if (!room) return
    setFeedback(null)
    setPicker({ item, roomId: room.id })
  }
  useImperativeHandle(ref, () => ({ open }))

  async function submit(request: Request, approved?: CalendarMove) {
    const { item, date, restore } = request
    if (pending.current || !enabled || date === itemDate(item)) return
    const room = allRooms.find(row => row.id === request.roomId)
    const matches = room?.items.filter(row => keyOf(row) === keyOf(item)) ?? []
    const current = matches.length === 1 ? matches[0] : undefined
    // Only the current Undo may fall back to the server's expected-value guard
    // when the moved item has left the loaded range. Never follow it to another room.
    const unloadedUndo = !!restore && (feedback?.undo === request ||
      (!!approved && confirmation?.request === request && confirmation.move === approved)) && matches.length === 0 &&
      !allRooms.some(row => row.id !== room?.id && row.items.some(candidate => keyOf(candidate) === keyOf(item)))
    if (!room || (!unloadedUndo && (!current || (!same(current, item) && !(restore && request.previousItems === room.items && same(current, restore)))))) {
      setPicker(null)
      setConfirmation(null)
      setFeedback({ error: true, text: 'This item changed. Refresh the calendar and try again.' })
      return
    }
    const start = room.start_date ?? undefined
    const end = room.end_date ?? undefined
    const owner = new AbortController()
    pending.current = owner
    busyCallback.current?.(true)
    const returnFocus = document.activeElement?.matches(':focus-visible') || !!picker || !!confirmation
    setFeedback(null)
    setBusy(true)
    setPicker(null)
    setConfirmation(null)
    try {
      if ((start && date < start) || (end && date > end)) throw new Error('Choose a day in this term.')
      const move = await saveCalendarMove(room.id, item, date, approved?.affected, restore)
      if (move.warning) {
        if (!owner.signal.aborted) setConfirmation({ request, move })
        return
      }
      refreshCalendarItem(room.id, move.next, true)
      if (!owner.signal.aborted) {
        if (returnFocus) focusAfterSave.current = item
        setFeedback({
          text: `${item.title} moved to ${dayLabel(date)}`,
          undo: !restore && move.canUndo && canUndoDate(item, start, end)
            ? { item: move.next, date: itemDate(item), roomId: room.id, restore: item, previousItems: room.items } : undefined,
        })
      }
    } catch (error) {
      refreshCalendarItem(room.id, item)
      if (owner.signal.aborted) return
      setFeedback({ error: true, text: error instanceof Error ? error.message : 'Could not move this item.' })
    } finally {
      if (!owner.signal.aborted) {
        pending.current = null
        setBusy(false)
        busyCallback.current?.(false)
      }
    }
  }

  if (!enabled) return <>{children}</>
  return (
    <Picker.Provider value={open}>
      <DragRoom.Provider value={{ roomId: drag?.roomId, multi: !!rooms }}>
      <DndContext sensors={sensors} collisionDetection={pointerWithin}
        autoScroll={drag?.touch ? false : { threshold: { x: 0.04, y: 0.045 }, acceleration: 5 }}
        onDragStart={({ active, activatorEvent }) => {
          setTarget('')
          const item: CalendarItem | undefined = active.data.current?.item
          const room = item && findRoom(item)
          if (item && room) setDrag({ item: { ...item }, roomId: room.id, touch: activatorEvent.type === 'touchstart' })
        }}
        onDragOver={({ over }) => setTarget(over?.data.current?.date ?? '')}
        onDragCancel={() => setDrag(null)}
        onDragEnd={({ active, over, activatorEvent }) => {
          setDrag(null)
          const item = drag?.item
          const live: CalendarItem | undefined = active.data.current?.item
          const room = drag && allRooms.find(row => row.id === drag.roomId)
          const date = over?.data.current?.date as string | undefined
          const targetRoom = over?.data.current?.roomId as string | undefined
          const matches = item && room?.items.filter(row => keyOf(row) === keyOf(item))
          if (!item || !live || !same(item, live) || !room || matches?.length !== 1 || !same(item, matches[0]) ||
            !date || (rooms && targetRoom !== room.id) || (targetRoom && targetRoom !== room.id)) return
          if (date !== itemDate(item)) void submit({ item, date, roomId: room.id })
          else if (activatorEvent.type === 'touchstart') open(matches[0])
        }}>
        <div ref={region} className={rooms ? undefined : 'contents'} {...(rooms ? { 'aria-label': 'Week dates', tabIndex: -1 } : {})}>{children}</div>
        <DragOverlay dropAnimation={null} className="pointer-events-none">
          {drag && <div className={`rounded-control bg-calendar-assessment-bg px-2 py-1 text-sm text-calendar-assessment shadow-dialog ${drag.touch ? '-translate-y-full' : ''}`}>
            <div className="truncate">{drag.item.title}</div>
            {target && <div className="font-semibold">{dayLabel(target)}</div>}
          </div>}
        </DragOverlay>
      </DndContext>
      </DragRoom.Provider>
      {picker && pickerRoom && (
        <MovePicker items={pickerRoom.items} initialItem={picker.item} start={pickerRoom.start_date ?? undefined} end={pickerRoom.end_date ?? undefined}
          roomTitle={rooms ? pickerRoom.title : undefined}
          onClose={() => setPicker(null)} onMove={request => void submit({ ...request, roomId: pickerRoom.id })} />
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

function MovePicker({ items, initialItem, start, end, roomTitle, onClose, onMove }: {
  items: CalendarItem[]
  initialItem?: CalendarItem
  roomTitle?: string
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
      {roomTitle && <p className="mb-3 text-sm text-text-muted">{roomTitle}</p>}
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
