import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { LeftSidebar } from '@/components/layout/LeftSidebar'
import { TooltipProvider } from '@/ui'
import type { AnchorHTMLAttributes } from 'react'

const nextLinkRender = vi.hoisted(() => vi.fn())

vi.mock('next/link', () => ({
  default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => {
    nextLinkRender()
    return <a {...props} />
  },
}))

const close = vi.fn()
const onNavigateHome = vi.fn(() => true)
let isLeftOpen = true

vi.mock('@/components/layout/ThreePanelProvider', () => ({
  useLeftSidebar: () => ({ isExpanded: true, toggle: vi.fn() }),
  useMobileDrawer: () => ({ isLeftOpen, close }),
}))

describe('LeftSidebar mobile drawer', () => {
  beforeEach(() => {
    close.mockReset()
    nextLinkRender.mockClear()
    onNavigateHome.mockClear()
    isLeftOpen = true
  })

  it('uses the shared modal contract and focuses its close control', async () => {
    const { container, unmount } = render(
      <TooltipProvider>
        <LeftSidebar>
          <a href="/attendance">Attendance</a>
        </LeftSidebar>
      </TooltipProvider>,
    )

    const dialog = screen.getByRole('dialog', { name: 'Navigation menu' })
    expect(dialog).toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Close navigation' })).toHaveFocus())
    expect(container).toHaveAttribute('aria-hidden', 'true')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close navigation' }))
    expect(close).toHaveBeenCalledOnce()
    close.mockClear()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(close).toHaveBeenCalledOnce()

    unmount()
    expect(document.body.style.overflow).toBe('')
  })

  it('offers a Pika home link in the mobile drawer', () => {
    render(
      <TooltipProvider>
        <LeftSidebar mobileHomeHref="/classrooms" onNavigateHome={onNavigateHome}>
          <a href="/attendance">Attendance</a>
        </LeftSidebar>
      </TooltipProvider>,
    )

    const homeLink = within(screen.getByRole('dialog', { name: 'Navigation menu' }))
      .getByRole('link', { name: 'Classrooms' })

    expect(homeLink).toHaveAttribute('href', '/classrooms')
    expect(homeLink).toHaveTextContent('Classrooms')
    expect(homeLink).toHaveClass('bg-surface-2', 'hover:bg-surface-hover')
    expect(within(homeLink).getByRole('img', { name: 'Pika' })).toBeInTheDocument()
    expect(homeLink.querySelector('.lucide-chevron-right')).not.toBeInTheDocument()
    expect(within(screen.getByRole('dialog', { name: 'Navigation menu' })).getByText('Navigation'))
      .toBeInTheDocument()

    homeLink.addEventListener('click', (event) => event.preventDefault())
    fireEvent.click(homeLink)

    expect(onNavigateHome).toHaveBeenCalledWith('/classrooms')
    expect(close).toHaveBeenCalledOnce()
  })

  it('uses one native navigation for the teacher Today shortcut, including modified clicks', () => {
    render(
      <TooltipProvider>
        <LeftSidebar mobileHomeHref="/classrooms?view=classrooms" nativeMobileHomeLink>
          <a href="/attendance">Attendance</a>
        </LeftSidebar>
      </TooltipProvider>,
    )

    const homeLink = screen.getByRole('link', { name: 'Classrooms' })
    expect(homeLink).toHaveAttribute('href', '/classrooms?view=classrooms')
    expect(nextLinkRender).not.toHaveBeenCalled()

    const defaultPrevented: boolean[] = []
    const observeClick = (event: MouseEvent) => {
      defaultPrevented.push(event.defaultPrevented)
      event.preventDefault() // Keep jsdom from navigating.
    }
    document.addEventListener('click', observeClick)
    fireEvent.click(homeLink)
    fireEvent.click(homeLink, { ctrlKey: true })
    document.removeEventListener('click', observeClick)
    expect(defaultPrevented).toEqual([false, false])
    expect(close).toHaveBeenCalledTimes(2)
    expect(onNavigateHome).not.toHaveBeenCalled()
  })

  it('keeps the drawer open when home navigation is blocked', () => {
    onNavigateHome.mockReturnValueOnce(false)
    render(
      <TooltipProvider>
        <LeftSidebar mobileHomeHref="/classrooms" onNavigateHome={onNavigateHome}>
          <a href="/attendance">Attendance</a>
        </LeftSidebar>
      </TooltipProvider>,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Classrooms' }))

    expect(close).not.toHaveBeenCalled()
  })
})
