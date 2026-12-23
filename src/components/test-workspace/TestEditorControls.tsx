'use client'

import type { ComponentProps, ReactNode, Ref } from 'react'
import { CircleStar, Eye } from 'lucide-react'
import { AuthoringModeControl } from '@/components/creation/AuthoringModeControl'
import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { Button, FormField, Input, Tooltip, type InputProps } from '@/ui'

type TestEditorActionsProps = Omit<ComponentProps<typeof AuthoringModeControl>, 'ariaLabel' | 'iconOnly'> & {
  previewRef?: Ref<HTMLButtonElement>
  onPreview: () => void
  previewDisabled?: boolean
  openingPreview?: boolean
  draft: boolean
  publication: ReactNode
  error?: string
  children?: ReactNode
}

/** On phones the modes and draft actions share a row. Larger editors keep actions at the foot of the pane. */
export function TestEditorActions({
  previewRef, onPreview, previewDisabled, openingPreview, draft, publication, error, children, ...modes
}: TestEditorActionsProps) {
  const mobile = useIsBreakpoint('max', 640)
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:contents">
      <AuthoringModeControl ariaLabel="Test editing mode" iconOnly={mobile} {...modes} />
      <div className="contents sm:mt-1 sm:block sm:shrink-0 lg:mt-auto">
        {error && <p role="alert" className="order-last w-full text-sm text-danger sm:mb-2">{error}</p>}
        <div className={draft ? 'flex items-center gap-2 sm:grid sm:grid-cols-2' : 'contents sm:grid sm:gap-2'}>
          <Tooltip content="Preview" disabled={!mobile}>
            <Button ref={previewRef} type="button" variant="secondary" size="sm"
              aria-label={openingPreview ? 'Opening preview…' : 'Preview'}
              className="w-11 px-0 sm:w-full sm:px-3"
              disabled={previewDisabled || openingPreview} onClick={onPreview}>
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{openingPreview ? 'Opening...' : 'Preview'}</span>
            </Button>
          </Tooltip>
          <Tooltip content="Publish" disabled={!mobile || !draft}>
            <div className={draft ? 'min-w-0' : 'w-full'}>{publication}</div>
          </Tooltip>
        </div>
        {children}
      </div>
    </div>
  )
}

export function TestQuestionPoints(input: InputProps) {
  return (
    <Tooltip content="Maximum points" side="top">
      <div className="relative w-20 shrink-0">
        <CircleStar aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 size-[18px] -translate-y-1/2 text-text-muted" />
        <FormField label="Maximum points" hideLabel collapseHiddenLabel>
          <Input {...input} type="number" min="1" step="1" className="w-full pl-7 pr-2 text-right" />
        </FormField>
      </div>
    </Tooltip>
  )
}
