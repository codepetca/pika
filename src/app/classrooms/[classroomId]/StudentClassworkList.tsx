'use client'

import { useEffect, useMemo, useState } from 'react'
import { List } from 'lucide-react'
import { ClassworkTypeIcon } from '@/components/ClassworkTypeIcon'
import { AssessmentTitle } from '@/components/gradebook/AssessmentTitle'
import { TeacherWorkSurfaceIconMenuButton } from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { getAssignmentStatusBadgeClass } from '@/lib/assignments'
import { safeLocalGetJson, safeLocalSetJson } from '@/lib/client-storage'
import {
  studentClassworkSections,
  studentClassworkStatus,
  studentClassworkTiming,
  type ClassworkView,
  type StudentClassworkItem,
} from '@/lib/student-classwork'
import { getSurveyStatusBadgeClass, getSurveyStatusLabel } from '@/lib/surveys'
import { Button, cn } from '@/ui'

interface Props {
  studentId?: string
  items: StudentClassworkItem[]
  isActive: boolean
  navigate: (target: { assignmentId?: string; materialId?: string; surveyId?: string }) => void
}

const views = [
  { id: 'task', label: 'By task' },
  { id: 'newest', label: 'Newest first' },
] as const

export function StudentClassworkList({ studentId, items, isActive, navigate }: Props) {
  const key = studentId ? `pika:student-classwork-view:${studentId}` : null
  const [view, setView] = useState<ClassworkView>(() =>
    key && safeLocalGetJson<unknown>(key) === 'newest' ? 'newest' : 'task'
  )
  const sections = useMemo(() => studentClassworkSections(items, view), [items, view])
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (!isActive) return
    const refresh = () => setNow(new Date())
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [isActive])

  return (
    <div className="flex flex-col gap-5 pb-4">
      {sections.map((section, index) => (
        <section key={index === 0 ? 'first' : section.title} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 pl-1">
            <h2 className="text-base font-semibold text-text-default">{section.title}</h2>
            {index === 0 && (
              <TeacherWorkSurfaceIconMenuButton
                icon={<><List aria-hidden="true" className="h-4 w-4" /><span className="hidden sm:inline">View</span></>}
                ariaLabel={`View classwork, ${view === 'task' ? 'By task' : 'Newest first'}`}
                tooltip="Classwork view"
                menuAriaLabel="Classwork view"
                interactionActive={isActive}
                className="sm:w-auto sm:px-3"
                items={views.map(({ id, label }) => ({
                  id,
                  label,
                  checked: view === id,
                  checkedRole: 'menuitemradio',
                  onSelect: () => {
                    setView(id)
                    if (key) safeLocalSetJson(key, id)
                  },
                }))}
              />
            )}
          </div>
          {section.items.map(item => (
            <ClassworkRow key={`${item.type}:${item.id}`} item={item} now={now} navigate={navigate} />
          ))}
        </section>
      ))}
    </div>
  )
}

function ClassworkRow({ item, now, navigate }: {
  item: StudentClassworkItem
  now: Date
  navigate: Props['navigate']
}) {
  const timing = item.type === 'assignment' ? studentClassworkTiming(item.assignment, now) : null
  return (
    <Button
      variant="ghost"
      fullWidth
      type="button"
      data-testid={`${item.type}-card`}
      onClick={() => {
        if (item.type === 'assignment') navigate({ assignmentId: item.id })
        else if (item.type === 'material') navigate({ materialId: item.id })
        else navigate({ surveyId: item.id })
      }}
      className={cn(
        'flex-wrap justify-between gap-1.5 rounded-card border-0 bg-surface-panel px-3 py-3 text-left font-normal hover:bg-surface-accent sm:px-5 lg:flex-nowrap lg:gap-4',
        item.type === 'material' ? 'lg:py-4' : 'lg:py-5',
      )}
    >
      <span className={cn(
        'flex min-w-0 items-start gap-2 text-base text-text-default lg:flex-1',
        item.type === 'material' ? 'font-medium' : 'font-semibold',
        item.type === 'assignment' && 'basis-full lg:basis-auto',
      )}>
        <ClassworkTypeIcon type={item.type} className={cn(
          'mt-1 h-4 w-4 shrink-0', item.type === 'material' ? 'text-primary' : 'text-text-muted'
        )} />
        {item.type === 'assignment' ? (
          <AssessmentTitle title={item.title} code={item.assignment.gradebook_code} wrap />
        ) : (
          <>
            <span className="sr-only">{item.type === 'material' ? 'Material' : 'Survey'} </span>
            <span className="min-w-0 break-words">{item.title}</span>
          </>
        )}
      </span>
      {item.type === 'assignment' && (
        <>
          <span className={cn('text-sm lg:w-56', timing?.urgent ? 'font-semibold text-warning' : 'text-text-muted')}>
            {timing?.dateTime ? <time dateTime={timing.dateTime}>{timing.label}</time> : timing?.label}
          </span>
          <span className="ml-auto text-right lg:w-32">
            <span className={getAssignmentStatusBadgeClass(item.assignment.status)}>
              {studentClassworkStatus(item.assignment, Boolean(timing?.dateTime))}
            </span>
          </span>
        </>
      )}
      {item.type === 'survey' && (
        <span className={`ml-auto shrink-0 rounded-badge px-2.5 py-1 text-xs font-semibold ${getSurveyStatusBadgeClass(item.survey.status)}`}>
          {item.survey.student_status === 'not_started'
            ? getSurveyStatusLabel(item.survey.status)
            : item.survey.student_status === 'can_update'
              ? 'Update'
              : item.survey.student_status === 'can_view_results' ? 'Results' : 'Done'}
        </span>
      )}
    </Button>
  )
}
