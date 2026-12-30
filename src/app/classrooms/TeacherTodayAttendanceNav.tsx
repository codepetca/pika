'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/ui'
import { getClassroomThemeStyle } from '@/lib/classroom-theme'
import type { TeacherTodayRoom } from '@/lib/server/teacher-today'
import type { AttendanceState } from './TeacherTodayAttendance'

type Props = {
  name: string
  rooms: TeacherTodayRoom[]
  states: Record<string, AttendanceState>
  labels: ReturnType<typeof attendanceLabels>
}

function periodLabel(name: string) {
  return name.replace(/^Period\s+(\d+)$/i, 'P$1')
}

// Put the distinguishing words first when the shared title would fill the
// shortcut. Identical or still very similar labels need a matching ordinal.
export function attendanceLabels(name: string, rooms: TeacherTodayRoom[]) {
  const period = periodLabel(name)
  const words = rooms.map(({ title }) => (
    title.startsWith(period + ' ') ? title.slice(period.length + 1) : title
  ).trim().split(/\s+/))
  let skip = 0
  if (words.some(parts => parts.join(' ').length > 10)) {
    while (words.every(parts => parts.length > skip + 1 && parts[skip] === words[0][skip])) skip++
  }
  const labels = words.map(parts => parts.slice(skip).join(' '))
  const starts = labels.map(label => label.slice(0, 5).toLowerCase())
  return labels.map((label, i) => {
    const prefix = starts.indexOf(starts[i]) === starts.lastIndexOf(starts[i]) ? '' : `${i + 1}. `
    const full = prefix + rooms[i].title
    return { shortcut: prefix + label, heading: skip || prefix ? prefix + label : full, full }
  })
}

function roster(id: string) {
  return document.getElementById(`today-roster-${id}`)
}

export function TeacherTodayAttendanceNav({ name, rooms, states, labels }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  const jumped = useRef<string | null>(null)
  const [active, setActive] = useState(rooms[0].id)
  useEffect(() => {
    const bar = strip.current?.parentElement
    if (!bar) return
    const sections = rooms.map(room => roster(room.id))
    // A roster can change height after a refresh without a scroll event.
    const update = () => {
      const edge = bar.getBoundingClientRect().bottom
      // With no later periods below the list, the last room may never reach
      // the top. At the end, honor an explicit jump or use the most visible room.
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1
      const target = jumped.current ? roster(jumped.current)?.getBoundingClientRect() : null
      if (atEnd && target && target.top >= edge - 1 && target.top < window.innerHeight) return
      jumped.current = null
      let visible = 0
      let current = 0
      for (const [index, section] of sections.entries()) {
        if (!section) continue
        const { top, bottom } = section.getBoundingClientRect()
        const height = Math.min(bottom, window.innerHeight) - Math.max(top, edge)
        if (height > visible) {
          current = index
          visible = height
          if (!atEnd || window.scrollY === 0) break
        }
      }
      if (visible) setActive(rooms[current].id)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    for (const section of sections) if (section) observer?.observe(section)
    window.addEventListener('scroll', update, { passive: true })
    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', update)
    }
  }, [rooms])

  useEffect(() => {
    const container = strip.current
    const button = container?.querySelector('[aria-current]')
    if (!container || !button) return
    const frame = container.getBoundingClientRect()
    const bounds = button.getBoundingClientRect()
    if (bounds.left < frame.left) container.scrollLeft += bounds.left - frame.left
    if (bounds.right > frame.right) container.scrollLeft += bounds.right - frame.right
  }, [active])

  return <>
    <h2 className="max-w-12 truncate text-sm font-semibold sm:max-w-32" aria-label={name} title={name}>
      <span className="hidden sm:inline">{name}</span>
      <span className="sm:hidden">{periodLabel(name)}</span>
    </h2>
    <div ref={strip} role="group" aria-label="Jump to classroom" className="flex min-w-0 flex-1 gap-1 overflow-x-auto p-0.5 sm:gap-2">
      {rooms.map((room, index) => {
        const current = active === room.id
        const progress = states[room.id]?.progress ?? 'Pending'
        const { shortcut, full } = labels[index]
        return (
          <Button
            key={room.id}
            type="button"
            variant="surface"
            size="sm"
            style={getClassroomThemeStyle(room.theme)}
            className={`classroom-theme h-11 min-w-20 flex-1 flex-col gap-0 px-1 py-0 text-xs sm:min-w-36 sm:max-w-48 sm:flex-row sm:gap-2 sm:px-2 sm:text-sm ${current ? 'border-[var(--classroom-accent-text)] bg-[var(--classroom-accent-soft)] text-[var(--classroom-accent-text)]' : ''}`}
            aria-label={`Jump to ${full}, ${progress}`}
            aria-current={current ? 'location' : undefined}
            aria-controls={`today-roster-${room.id}`}
            onClick={() => {
              const section = roster(room.id)
              if (!section) return
              jumped.current = room.id
              setActive(room.id)
              section.scrollIntoView?.({ block: 'start' })
              section.querySelector('a')?.focus({ preventScroll: true })
            }}
          >
            <span className="max-w-full truncate font-semibold">{shortcut}</span>
            <span className={`shrink-0 whitespace-nowrap text-xs font-normal tabular-nums ${current ? '' : 'text-text-muted'}`}>{progress}</span>
          </Button>
        )
      })}
    </div>
  </>
}
