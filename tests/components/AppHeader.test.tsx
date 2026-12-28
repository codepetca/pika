import { act, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { AppHeader } from '@/components/AppHeader'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { TooltipProvider } from '@/ui'
import { APP_HOME_SELECTED_EVENT } from '@/lib/events'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </ThemeProvider>
  )
}

describe('AppHeader home navigation', () => {
  it('keeps account-menu relationships unique across header instances', () => {
    const user = { email: 'teacher@example.com', role: 'teacher' as const }
    render(
      <>
        <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} user={user} />
        <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} user={user} />
      </>,
      { wrapper: Wrapper },
    )
    const triggers = screen.getAllByRole('button', { name: 'User menu' })
    expect(new Set(triggers.map(trigger => trigger.id)).size).toBe(2)
    for (const trigger of triggers) {
      const menu = document.getElementById(trigger.getAttribute('aria-controls') ?? '')
      expect(menu).toHaveAttribute('aria-labelledby', trigger.id)
      expect(menu).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it.each([true, false])('projects the server billing gate to the teacher menu (%s)', billingAvailable => {
    render(<AppHeader initialNow={Date.parse('2026-11-08T16:00:00Z')} billingAvailable={billingAvailable}
      user={{ email: 'teacher@example.com', role: 'teacher' }} />, { wrapper: Wrapper })
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }))
    const item = screen.queryByRole('menuitem', { name: 'Plans and billing' })
    if (billingAvailable) expect(item).toHaveAttribute('href', '/billing')
    else expect(item).not.toBeInTheDocument()
  })

  it('names a non-classroom sidebar trigger for its destination', () => {
    const onOpenSidebar = vi.fn()
    render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} onOpenSidebar={onOpenSidebar} sidebarTriggerLabel="Open admin navigation" />,
      { wrapper: Wrapper },
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open admin navigation' }))
    expect(onOpenSidebar).toHaveBeenCalledOnce()
  })

  it('announces a primary Pika logo selection to the current classrooms page', () => {
    const handleHomeSelected = vi.fn()
    window.addEventListener(APP_HOME_SELECTED_EVENT, handleHomeSelected)

    render(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} pageTitle="Classrooms" />, { wrapper: Wrapper })
    const homeLink = screen.getByRole('link', { name: 'Home' })
    homeLink.addEventListener('click', (event) => event.preventDefault())
    fireEvent.click(homeLink)

    expect(handleHomeSelected).toHaveBeenCalledOnce()
    window.removeEventListener(APP_HOME_SELECTED_EVENT, handleHomeSelected)
  })

  it('does not announce home when the current workflow blocks navigation', () => {
    const handleHomeSelected = vi.fn()
    window.addEventListener(APP_HOME_SELECTED_EVENT, handleHomeSelected)

    render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} pageTitle="Classrooms" onNavigateHome={() => false} />,
      { wrapper: Wrapper }
    )
    fireEvent.click(screen.getByRole('link', { name: 'Home' }))

    expect(handleHomeSelected).not.toHaveBeenCalled()
    window.removeEventListener(APP_HOME_SELECTED_EVENT, handleHomeSelected)
  })
})

describe('AppHeader exam mode', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('briefly highlights the exit count only when the exam exit count increases', () => {
    vi.useFakeTimers()

    const { rerender } = render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} examModeHeader={{ testTitle: 'Unit Test', exitsCount: 1, awayTotalSeconds: 0 }} />,
      { wrapper: Wrapper }
    )

    expect(screen.getByLabelText('Exits 1')).toHaveClass('text-text-muted')
    expect(screen.queryByText('Exit detected')).not.toBeInTheDocument()

    rerender(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} examModeHeader={{ testTitle: 'Unit Test', exitsCount: 2, awayTotalSeconds: 0 }} />)

    expect(screen.getByLabelText('Exits 2')).toHaveClass('bg-warning-bg', 'text-warning')
    expect(screen.getByText('Exit detected')).toHaveClass('sr-only')

    rerender(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} examModeHeader={{ testTitle: 'Unit Test', exitsCount: 1, awayTotalSeconds: 0 }} />)

    expect(screen.getByLabelText('Exits 1')).toHaveClass('text-text-muted')
    expect(screen.queryByText('Exit detected')).not.toBeInTheDocument()

    rerender(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} examModeHeader={{ testTitle: 'Unit Test', exitsCount: 2, awayTotalSeconds: 0 }} />)

    expect(screen.getByLabelText('Exits 2')).toHaveClass('bg-warning-bg', 'text-warning')
    expect(screen.getByText('Exit detected')).toHaveClass('sr-only')

    act(() => {
      vi.advanceTimersByTime(1600)
    })

    expect(screen.getByLabelText('Exits 2')).toHaveClass('text-text-muted')
    expect(screen.queryByText('Exit detected')).not.toBeInTheDocument()
  })

  it('prevents the exam-mode Home link when guarded navigation is blocked', () => {
    const onNavigateHome = vi.fn(() => false)

    render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')}
        examModeHeader={{ testTitle: 'Unit Test', exitsCount: 0, awayTotalSeconds: 0 }}
        onNavigateHome={onNavigateHome}
      />,
      { wrapper: Wrapper },
    )

    const homeLink = screen.getByRole('link', { name: 'Home' })
    expect(fireEvent.click(homeLink)).toBe(false)
    expect(onNavigateHome).toHaveBeenCalledWith('/classrooms')
  })
})

describe('AppHeader classroom theme', () => {
  it('renders the current classroom title as static text when multiple classrooms are available', () => {
    render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')}
        classrooms={[
          { id: 'class-1', title: 'Alpha', code: 'AAA111', themeColor: 'teal' },
          { id: 'class-2', title: 'Beta', code: 'BBB222', themeColor: 'rose' },
        ]}
        currentClassroomId="class-2"
      />,
      { wrapper: Wrapper }
    )

    const title = screen.getByText('Beta')
    expect(title).toHaveClass('truncate', 'text-xl', 'font-bold')
    expect(title).toHaveAttribute('title', 'Beta')
    expect(screen.queryByRole('button', { name: 'Select classroom' })).not.toBeInTheDocument()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    fireEvent.click(title)

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('themes the appbar from the current classroom color', () => {
    render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')}
        classrooms={[
          { id: 'class-1', title: 'Alpha', code: 'AAA111', themeColor: 'teal' },
          { id: 'class-2', title: 'Beta', code: 'BBB222', themeColor: 'rose' },
        ]}
        currentClassroomId="class-2"
      />,
      { wrapper: Wrapper }
    )

    const header = screen.getByRole('banner')

    expect(header).toHaveAttribute('data-classroom-theme-color', 'rose')
    expect(header).toHaveClass('classroom-theme-appbar', 'z-app-chrome')
    expect(header).not.toHaveClass('border')
    expect(header.getAttribute('style')).toContain('--classroom-accent-light')
    expect(header.getAttribute('style')).toContain('--classroom-accent-dark')
    expect(screen.getByRole('img', { name: 'Pika' })).toHaveClass('pika-logo')
  })

  it('gives the classroom name more mobile space and moves home into the drawer', () => {
    render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')}
        classrooms={[
          { id: 'class-1', title: 'A Longer Classroom Name', code: 'AAA111', themeColor: 'teal' },
        ]}
        currentClassroomId="class-1"
        onOpenSidebar={vi.fn()}
      />,
      { wrapper: Wrapper }
    )

    const leftSection = screen.getByRole('button', { name: 'Open classroom navigation' }).parentElement
    expect(screen.getByRole('banner')).toHaveClass('grid-cols-[minmax(0,1fr)_auto]')
    expect(leftSection).not.toHaveClass('col-span-2')
    expect(screen.getByRole('link', { name: 'Home' })).toHaveClass('hidden', 'lg:flex')
    expect(screen.getByText('A Longer Classroom Name')).toHaveClass('max-w-full')
  })

  it('keeps the brand logo on unthemed appbars', () => {
    render(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} pageTitle="Classrooms" />, { wrapper: Wrapper })

    expect(screen.getByRole('img', { name: 'Pika' })).toHaveClass('pika-logo')
    expect(screen.getByRole('link', { name: 'Home' })).toHaveClass('h-11', 'w-11')
    expect(screen.getByRole('button', { name: 'Enter fullscreen' })).toHaveClass(
      'hidden',
      'min-h-11',
      'min-w-11',
      'sm:flex'
    )
    expect(screen.getByRole('link', { name: 'Login' })).toHaveClass('min-h-11', 'min-w-11')
  })

  it('themes the brand logo through design tokens instead of component dark utilities', () => {
    const logoSource = readFileSync(resolve(process.cwd(), 'src/components/PikaMark.tsx'), 'utf8')
    const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

    expect(logoSource).toContain('pika-logo')
    expect(logoSource).not.toContain('dark:')
    expect(tokens).toMatch(/\.pika-logo\s*\{\s*color: var\(--color-text-default\);/)
    render(<AppHeader initialNow={Date.now()} />, { wrapper: Wrapper })
    const logo = screen.getByRole('img', { name: 'Pika' })
    expect(logo).toHaveAttribute('fill', 'currentColor')
    expect(logo.querySelector('image')).toBeNull()
  })

  it('keeps appbar classroom theme to the gradient without an accent underline', () => {
    const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
    const appbarRule = tokens.match(/\.classroom-theme-appbar \{(?<body>[\s\S]*?)\}/)?.groups?.body ?? ''

    expect(appbarRule).toContain('linear-gradient')
    expect(appbarRule).not.toContain('border-color')
    expect(appbarRule).not.toContain('border-left-color')
    expect(appbarRule).not.toContain('box-shadow')
    expect(appbarRule).not.toContain('border-bottom-color')
  })

  it('keeps classroom card theme to the gradient without accent borders', () => {
    const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
    const cardRule = tokens.match(/\.classroom-theme-card \{(?<body>[\s\S]*?)\}/)?.groups?.body ?? ''

    expect(cardRule).toContain('linear-gradient')
    expect(cardRule).not.toContain('border-color')
    expect(cardRule).not.toContain('border-left-color')
  })
})


describe('AppHeader date and time visibility', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function setWindowSize(width: number, height: number) {
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('innerHeight', height)
    vi.stubGlobal('outerWidth', width)
    vi.stubGlobal('outerHeight', height)
    vi.spyOn(window.screen, 'availWidth', 'get').mockReturnValue(1440)
    vi.spyOn(window.screen, 'availHeight', 'get').mockReturnValue(900)
  }

  it.each(['teacher', 'student'] as const)('keeps the clock hidden after loading and resizing a screen-sized browser for %s', (role) => {
    // A normal browser can report screen-sized outer bounds without Pika fullscreen.
    setWindowSize(1440, 900)
    render(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} user={{ email: 'user@example.com', role }} />, { wrapper: Wrapper })
    expect(screen.queryByTestId('header-date-time')).not.toBeInTheDocument()

    fireEvent(window, new Event('resize'))
    fireEvent(window, new Event('focus'))
    expect(screen.queryByTestId('header-date-time')).not.toBeInTheDocument()
  })

  it('shows in fullscreen and hides on exit in a restored window', () => {
    setWindowSize(1000, 700)
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null })
    const fullscreen = vi.spyOn(document, 'fullscreenElement', 'get').mockReturnValue(document.documentElement)
    render(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} />, { wrapper: Wrapper })
    expect(screen.getByTestId('header-date-time')).toBeInTheDocument()

    fullscreen.mockReturnValue(null)
    fireEvent(document, new Event('fullscreenchange'))
    expect(screen.queryByTestId('header-date-time')).not.toBeInTheDocument()
  })

  it.each(['teacher', 'student'] as const)('shows only while Pika fullscreen is active for %s', (role) => {
    setWindowSize(1440, 900)
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null })
    const fullscreen = vi.spyOn(document, 'fullscreenElement', 'get').mockReturnValue(null)
    render(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} user={{ email: 'user@example.com', role }} />, { wrapper: Wrapper })
    expect(screen.queryByTestId('header-date-time')).not.toBeInTheDocument()

    fullscreen.mockReturnValue(document.documentElement)
    fireEvent(document, new Event('fullscreenchange'))
    expect(screen.getByTestId('header-date-time')).toBeInTheDocument()

    fullscreen.mockReturnValue(null)
    fireEvent(document, new Event('fullscreenchange'))
    expect(screen.queryByTestId('header-date-time')).not.toBeInTheDocument()
  })

  it('keeps the clock in exam mode while window compliance is restored', () => {
    setWindowSize(1000, 700)
    const { rerender } = render(
      <AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} examModeHeader={{ testTitle: 'Unit Test', exitsCount: 0, awayTotalSeconds: 0 }} />,
      { wrapper: Wrapper },
    )
    expect(screen.getByTestId('header-date-time')).toBeInTheDocument()
    rerender(<AppHeader initialNow={Date.parse('2026-10-05T16:00:00Z')} />)
    expect(screen.queryByTestId('header-date-time')).not.toBeInTheDocument()
  })


})

describe('teacher Today navigation', () => {
  const teacher = { id: 'teacher-id', email: 'teacher@example.test', role: 'teacher' as const }
  it.each([true, false])('leaves navigation to the callback when it returns %s', result => {
    const callback = vi.fn(() => result)
    render(<AppHeader initialNow={0} user={teacher} teacherTodayShortcut onNavigateHome={callback} />, { wrapper: Wrapper })
    const today = screen.getByRole('link', { name: 'Today' })
    expect(today).toHaveAttribute('href', '/classrooms?view=today')
    expect(fireEvent.click(today)).toBe(false)
    expect(callback).toHaveBeenLastCalledWith('/classrooms?view=today')
    expect(fireEvent.click(screen.getByRole('link', { name: 'Home' }))).toBe(false)
    expect(callback).toHaveBeenLastCalledWith('/classrooms')
    expect(callback).toHaveBeenCalledTimes(2)
  })

  it('preserves modified clicks without calling the navigation callback', () => {
    const callback = vi.fn(() => true)
    render(<AppHeader initialNow={0} user={teacher} teacherTodayShortcut onNavigateHome={callback} />, { wrapper: Wrapper })
    const today = screen.getByRole('link', { name: 'Today' })
    const home = screen.getByRole('link', { name: 'Home' })
    today.addEventListener('click', event => event.preventDefault())
    home.addEventListener('click', event => event.preventDefault())
    fireEvent.click(today, { ctrlKey: true })
    fireEvent.click(home, { metaKey: true })
    expect(callback).not.toHaveBeenCalled()
  })

  it.each(['student', 'exam'] as const)('excludes the shortcut for %s', context => {
    render(<AppHeader initialNow={0} user={context === 'student' ? { ...teacher, role: 'student' } : teacher}
      teacherTodayShortcut examModeHeader={context === 'exam' ? { testTitle: 'Test', exitsCount: 0, awayTotalSeconds: 0 } : null} />, { wrapper: Wrapper })
    expect(screen.queryByRole('link', { name: 'Today' })).not.toBeInTheDocument()
  })
})
