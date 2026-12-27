'use client'

import { useEffect } from 'react'
import { School, Sun } from 'lucide-react'
import { SegmentedControl } from '@/ui'
import { teacherHomeCookieName, type TeacherHomeView } from '@/lib/teacher-today'

export function TeacherHomeSwitcher({ userId, view }: { userId: string; view: TeacherHomeView }) {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.getAll('view').length !== 1 || params.get('view') !== view || [...params.keys()].some(key => key !== 'view')) return
    try {
      document.cookie = `${teacherHomeCookieName(userId)}=${view}; Path=/; Max-Age=31536000; SameSite=Lax`
    } catch { /* Preferences are optional. */ }
  }, [userId, view])
  return <SegmentedControl ariaLabel="Teacher home view" value={view} options={[
    { value: 'today', label: 'Today', icon: <Sun className="h-4 w-4" />, className: 'min-h-11 px-2' },
    { value: 'classrooms', label: 'Classrooms', icon: <School className="h-4 w-4" />, className: 'min-h-11 px-2' },
  ]} onChange={next => { if (next !== view) window.location.assign(`/classrooms?view=${next}`) }} />
}
