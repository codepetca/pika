'use client'

import { School, Sun } from 'lucide-react'
import { SegmentedControl } from '@/ui'
import { teacherHomeCookieName, type TeacherHomeView } from '@/lib/teacher-today'

export function TeacherHomeSwitcher({ userId, view }: { userId: string; view: TeacherHomeView }) {
  return <SegmentedControl ariaLabel="Teacher home view" value={view} options={[
    { value: 'today', label: 'Today', icon: <Sun className="h-4 w-4" />, className: 'min-h-11 px-2' },
    { value: 'classrooms', label: 'Classrooms', icon: <School className="h-4 w-4" />, className: 'min-h-11 px-2' },
  ]} onChange={next => {
    try { document.cookie = `${teacherHomeCookieName(userId)}=${next}; Path=/; Max-Age=31536000; SameSite=Lax` } catch { /* Preferences are optional. */ }
    if (next !== view) window.location.assign(`/classrooms?view=${next}`)
  }} />
}
