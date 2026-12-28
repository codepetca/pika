'use client'

import Link from 'next/link'
import { useRef, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Menu, X } from 'lucide-react'
import { PikaLogo } from '@/components/PikaLogo'
import { useLeftSidebar, useMobileDrawer } from './ThreePanelProvider'
import { IconButton, ModalLayer, Tooltip, type ModalLayerProps } from '@/ui'

export interface LeftSidebarProps {
  children: ReactNode
  /** Audited mobile presentation independent of the desktop rail state. */
  mobileChildren?: ReactNode
  /** Opt in only after auditing the mobile descendants' cleanup lifetime. */
  exitMotion?: ModalLayerProps['exitMotion']
  className?: string
  mobileHomeHref?: string
  nativeMobileHomeLink?: boolean
  onNavigateHome?: (href: string) => boolean
}

/**
 * Left sidebar with icon rail (collapsed) and full nav (expanded).
 * - Desktop: Docked sidebar that pushes main content
 * - Mobile: Full-screen drawer overlay with backdrop
 */
export function LeftSidebar({
  children,
  mobileChildren,
  exitMotion = 'none',
  className,
  mobileHomeHref,
  nativeMobileHomeLink = false,
  onNavigateHome,
}: LeftSidebarProps) {
  const { isExpanded, toggle } = useLeftSidebar()
  const { isLeftOpen, close } = useMobileDrawer()
  const firstFocusableRef = useRef<HTMLButtonElement | null>(null)
  const HomeLink = nativeMobileHomeLink ? 'a' : Link

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={[
          'hidden lg:flex flex-col',
          'sticky top-12 h-[calc(100vh-3rem)]',
          'bg-surface',
          'transition-[width] duration-200 ease-out',
          'overflow-hidden',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {/* Nav content */}
        <div
          className={[
            'flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden',
            isExpanded ? 'p-3' : 'py-3 px-0.5',
          ].join(' ')}
        >
          {children}
        </div>

        {/* Toggle button */}
        <div
          className={[
            isExpanded ? 'p-3' : 'py-3 px-0.5',
          ].join(' ')}
        >
          <Tooltip content={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}>
            <button
              type="button"
              onClick={toggle}
              aria-label={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
              className={[
                'flex items-center rounded-md text-sm font-medium',
                'text-text-muted',
                'hover:bg-surface-hover',
                'hover:text-text-default',
                'transition-colors',
                isExpanded
                  ? 'w-full h-12 gap-3 px-3'
                  : 'justify-center w-12 h-12 mx-auto',
              ].join(' ')}
            >
              {isExpanded ? (
                <ChevronLeft className="h-6 w-6" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-6 w-6" aria-hidden="true" />
              )}
            </button>
          </Tooltip>
        </div>
      </aside>

      {/* Mobile drawer */}
      <ModalLayer
        isOpen={isLeftOpen}
        exitMotion={exitMotion}
        onClose={close}
        ariaLabel="Navigation menu"
        initialFocusRef={firstFocusableRef}
        backdropLabel="Close navigation"
        rootClassName="lg:hidden"
        backdropClassName="bg-black/40"
        panelClassName={[
          'absolute inset-y-0 left-0 w-72',
          'bg-surface',
          'shadow-xl',
          'flex flex-col',
        ].join(' ')}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-text-default">
            <Menu className="h-6 w-6 text-text-muted" aria-hidden="true" />
            <span>Navigation</span>
          </div>
          <IconButton
            ref={firstFocusableRef}
            onClick={close}
            variant="ghost"
            label="Close navigation"
            icon={X}
          />
        </div>

        {/* Nav content */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
          {mobileHomeHref && (
            <div className="mb-3 pb-3">
              <HomeLink
                href={mobileHomeHref}
                onClick={(event) => {
                  const allow = onNavigateHome?.(mobileHomeHref)
                  if (allow === false) {
                    event.preventDefault()
                    return
                  }
                  close()
                }}
                className="flex h-12 w-full min-w-0 items-center gap-3 rounded-control bg-surface-2 px-3 font-medium text-text-default transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-offset-foundation focus-visible:ring-offset-surface"
                aria-label="Classrooms"
              >
                <PikaLogo className="h-8 w-8 flex-shrink-0" />
                <span className="min-w-0 flex-1 truncate text-left">Classrooms</span>
              </HomeLink>
            </div>
          )}
          {mobileChildren ?? children}
        </div>
      </ModalLayer>
    </>
  )
}
