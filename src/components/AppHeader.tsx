'use client'

import Link from 'next/link'
import { ClockAlert, LogOut, Maximize, Menu, Minimize, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { formatInTimeZone } from 'date-fns-tz'
import { UserMenu } from './UserMenu'
import { PikaLogo } from './PikaLogo'
import { Tooltip } from '@/ui'
import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { useFullscreen } from '@/hooks/use-fullscreen'
import { useKeyboardShortcutHint } from '@/hooks/use-keyboard-shortcut-hint'
import { getClassroomThemeDefinition, getClassroomThemeStyle, type ClassroomThemeColor } from '@/lib/classroom-theme'
import { TeacherHomeSwitcher } from '@/app/classrooms/TeacherHomeSwitcher'
import { APP_HOME_SELECTED_EVENT } from '@/lib/events'

interface AppHeaderProps {
  /** Server snapshot reused by the first client render, in epoch milliseconds. */
  initialNow: number
  user?: {
    id?: string
    email: string
    role: 'student' | 'teacher'
    first_name?: string | null
    last_name?: string | null
  }
  classrooms?: Array<{
    id: string
    title: string
    code: string
    themeColor: ClassroomThemeColor
  }>
  currentClassroomId?: string
  onOpenSidebar?: () => void
  sidebarTriggerLabel?: string
  onNavigateHome?: (href: string) => boolean
  examModeHeader?: {
    testTitle: string
    gradebookCode?: string
    exitsCount: number
    awayTotalSeconds: number
  } | null
  pageTitle?: ReactNode
  billingAvailable?: boolean
  teacherHomeView?: 'today' | 'classrooms'
  teacherTodayShortcut?: boolean
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  if (safe < 60) return `${safe}s`
  if (safe < 3600) return `${Math.floor(safe / 60)}m`
  return `${Math.floor(safe / 3600)}h`
}

const EXIT_COUNT_PULSE_MS = 1600
const TEACHER_TODAY_HREF = '/classrooms?view=today'

function isPlainClick(event: React.MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/**
 * Compact global header (48px) with logo, classroom title, date, and user menu.
 */
export function AppHeader({
  initialNow,
  user,
  classrooms,
  currentClassroomId,
  onOpenSidebar,
  sidebarTriggerLabel = 'Open classroom navigation',
  onNavigateHome,
  examModeHeader,
  pageTitle,
  billingAvailable,
  teacherHomeView,
  teacherTodayShortcut,
}: AppHeaderProps) {
  const [now, setNow] = useState(() => new Date(initialNow))
  const [exitCountPulseActive, setExitCountPulseActive] = useState(false)
  const previousExamExitCountRef = useRef<number | null>(null)
  const { isFullscreen, toggle: toggleFullscreen } = useFullscreen()
  const hints = useKeyboardShortcutHint()

  useEffect(() => {
    setNow(new Date())
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const isExamMode = Boolean(examModeHeader)
  const showHomeSwitcher = !isExamMode && user?.role === 'teacher' && Boolean(user.id && teacherHomeView)
  const compactExam = useIsBreakpoint('max', 360) && isExamMode
  const examExitCount = examModeHeader?.exitsCount ?? null
  const isTextPageTitle = typeof pageTitle === 'string'
  const pageTitleClassName =
    pageTitle === 'Classrooms'
      ? 'text-base sm:text-lg'
      : 'text-sm'
  const themedClassroom = classrooms?.find((classroom) => classroom.id === currentClassroomId)
  const currentClassroom = themedClassroom ?? classrooms?.[0]
  const classroomTheme = themedClassroom ? getClassroomThemeDefinition(themedClassroom.themeColor) : null
  const headerStyle = classroomTheme ? getClassroomThemeStyle(classroomTheme.value) : undefined
  const usesMobileClassroomNavigation = Boolean(onOpenSidebar) && !isExamMode && !pageTitle
  const usesFullWidthClassroomTitle = Boolean(currentClassroom) && !isExamMode && !pageTitle

  useEffect(() => {
    if (isExamMode) return
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        const target = e.target as HTMLElement
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
          return
        }
        e.preventDefault()
        void toggleFullscreen()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [toggleFullscreen, isExamMode])

  useEffect(() => {
    if (examExitCount === null) {
      previousExamExitCountRef.current = null
      setExitCountPulseActive(false)
      return
    }

    const previousExitCount = previousExamExitCountRef.current
    previousExamExitCountRef.current = examExitCount

    if (previousExitCount === null) return

    if (examExitCount <= previousExitCount) {
      setExitCountPulseActive(false)
      return
    }

    setExitCountPulseActive(true)
    const timeoutId = window.setTimeout(() => {
      setExitCountPulseActive(false)
    }, EXIT_COUNT_PULSE_MS)

    return () => window.clearTimeout(timeoutId)
  }, [examExitCount])

  return (
    <header
      className={[
        'sticky top-0 z-app-chrome grid h-12 items-center bg-surface px-4',
        isExamMode ? 'grid-cols-[minmax(0,1fr)_auto_auto] gap-2'
          : showHomeSwitcher ? 'grid-cols-[44px_minmax(0,1fr)_44px] px-1 sm:grid-cols-[1fr_minmax(0,2fr)_1fr] sm:px-4'
          : usesFullWidthClassroomTitle ? 'grid-cols-[minmax(0,1fr)_auto] gap-3'
          : pageTitle === 'Classrooms' && !isExamMode ? 'grid-cols-[1fr_minmax(0,2fr)_1fr] sm:grid-cols-[1fr_minmax(0,1fr)_1fr]'
            : 'grid-cols-[1fr_minmax(0,1fr)_1fr]',
        classroomTheme ? 'classroom-theme classroom-theme-appbar' : '',
      ].filter(Boolean).join(' ')}
      data-classroom-theme-color={classroomTheme?.value}
      style={headerStyle}
    >
      {/* Left section */}
      <div
        className={[
          'flex min-w-0 items-center gap-3',
          usesMobileClassroomNavigation && !usesFullWidthClassroomTitle ? 'col-span-2 lg:col-span-1' : '',
        ].filter(Boolean).join(' ')}
      >
        {/* Mobile sidebar trigger (classroom pages) */}
        {onOpenSidebar && (
          <Tooltip content="Open navigation">
            <button
              type="button"
              onClick={onOpenSidebar}
              className="-ml-2 flex min-h-11 min-w-11 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-default lg:hidden"
              aria-label={sidebarTriggerLabel}
            >
              <Menu className="w-5 h-5" />
            </button>
          </Tooltip>
        )}

        {/* Logo - click to return to classrooms index */}
        <Tooltip content="Home">
          <Link
            href="/classrooms"
            aria-label="Home"
            className={[
              'h-11 w-11 flex-shrink-0 items-center justify-center',
              usesMobileClassroomNavigation ? 'hidden lg:flex' : 'flex',
            ].join(' ')}
            onClick={(event) => {
              if (teacherTodayShortcut && !isExamMode && user?.role === 'teacher' && onNavigateHome) {
                if (isPlainClick(event)) {
                  event.preventDefault()
                  onNavigateHome('/classrooms')
                }
                return
              }
              const allow = onNavigateHome?.('/classrooms')
              if (allow === false) {
                event.preventDefault()
                return
              }

              if (
                event.button === 0
                && !event.metaKey
                && !event.ctrlKey
                && !event.shiftKey
                && !event.altKey
              ) {
                window.dispatchEvent(new Event(APP_HOME_SELECTED_EVENT))
              }
            }}
          >
            <PikaLogo className="w-8 h-8" />
          </Link>
        </Tooltip>

        {/* Classroom title */}
        {currentClassroom && !compactExam && (
          <div
            title={currentClassroom.title}
            className={`ml-1 max-w-full min-w-0 truncate font-bold text-text-default sm:ml-4 ${isExamMode ? 'text-base' : 'text-xl'}`}
          >
            {currentClassroom.title}
          </div>
        )}
      </div>

      {/* Center section - page title or exam mode status */}
      {!usesFullWidthClassroomTitle && (
        <div
          className={[
            'min-w-0 items-center justify-center px-2',
            usesMobileClassroomNavigation ? 'hidden lg:flex' : 'flex',
          ].join(' ')}
        >
          {examModeHeader ? (
            <div className="text-sm text-text-default">
              <div className="inline-flex items-center gap-3 whitespace-nowrap text-text-muted tabular-nums">
                <span
                  className={[
                    'inline-flex items-center gap-1 rounded-md border px-2 py-1 transition-all duration-300',
                    exitCountPulseActive
                      ? 'motion-safe:scale-[1.03] border-warning bg-warning-bg font-semibold text-warning shadow-sm ring-2 ring-warning'
                      : 'border-transparent text-text-muted',
                  ].join(' ')}
                  aria-label={`Exits ${examModeHeader.exitsCount}`}
                  aria-live="polite"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{examModeHeader.exitsCount}</span>
                  {exitCountPulseActive ? <span className="sr-only">Exit detected</span> : null}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ClockAlert className="h-3.5 w-3.5" />
                  <span>{formatDuration(examModeHeader.awayTotalSeconds)}</span>
                </span>
              </div>
            </div>
          ) : showHomeSwitcher && user?.id && teacherHomeView ? <TeacherHomeSwitcher userId={user.id} view={teacherHomeView} /> : pageTitle && isTextPageTitle ? (
            <h1 className={`truncate font-semibold text-text-default ${pageTitleClassName}`}>{pageTitle}</h1>
          ) : pageTitle ? (
            <div className="min-w-0 max-w-full">{pageTitle}</div>
          ) : null}
        </div>
      )}

      {/* Right section */}
      <div className="flex items-center justify-end gap-0">
        {teacherTodayShortcut && !isExamMode && user?.role === 'teacher' && <Link href={TEACHER_TODAY_HREF} prefetch={false} onClick={event => {
          if (!isPlainClick(event)) return
          event.preventDefault()
          if (onNavigateHome) onNavigateHome(TEACHER_TODAY_HREF)
          else window.location.assign(TEACHER_TODAY_HREF)
        }} className="inline-flex min-h-11 items-center gap-1 px-2 text-sm text-text-default hover:underline"><Sun className="h-4 w-4" aria-hidden="true" />Today</Link>}
        {!isExamMode && (
          <Tooltip content={`${isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} (${hints.fullscreen})`}>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="mr-1 hidden min-h-11 min-w-11 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-default sm:flex"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </Tooltip>
        )}
        {(isFullscreen || isExamMode) && (
          <span data-testid="header-date-time" className="mr-2 hidden whitespace-nowrap text-base font-semibold tabular-nums text-text-default sm:inline-flex">
            <span>{formatInTimeZone(now, 'America/Toronto', 'EEE MMM d')}</span>
            <span className="ml-2">{formatInTimeZone(now, 'America/Toronto', 'h:mm a')}</span>
          </span>
        )}
        <UserMenu user={user} billingAvailable={billingAvailable} />
      </div>
    </header>
  )
}
