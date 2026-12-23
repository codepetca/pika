'use client'

import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react'
import { ChevronLeft, ChevronRight, Ellipsis, Eye, List, Plus } from 'lucide-react'
import { AuthoringModeControl } from '@/components/creation/AuthoringModeControl'
import {
  TeacherWorkSurfaceIconMenuButton, TeacherWorkSurfaceMenuButton, type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { summarizeQuestionPrompt } from '@/lib/test-questions'
import { Button, DialogPanel, SaveStatus, Tooltip, cn } from '@/ui'

interface QuestionListProps {
  prompts: string[]
  selectedIndex: number
  onSelect: (index: number) => void
}

function QuestionList({ prompts, selectedIndex, onSelect }: QuestionListProps) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedIndex])

  return (
    <nav aria-label="Questions" className="min-h-0 flex-1 overflow-y-auto">
      {prompts.map((prompt, index) => {
        const selected = selectedIndex === index
        const summary = summarizeQuestionPrompt(prompt)
        return (
          <Button variant="ghost" size="sm" fullWidth key={index} ref={selected ? current : undefined} type="button"
            aria-current={selected ? 'step' : undefined} aria-label={`Question ${index + 1}: ${summary}`}
            onClick={() => onSelect(index)}
            className={cn('flex items-start justify-start rounded-md border-0 p-2 text-left focus-visible:ring-inset',
              selected ? 'bg-info-bg font-semibold text-primary hover:bg-info-bg hover:text-primary' : 'font-normal hover:bg-surface')}>
            <span className="min-w-5 shrink-0 whitespace-nowrap tabular-nums">{index + 1}</span>
            <span className="line-clamp-2 [overflow-wrap:anywhere]">{summary}</span>
          </Button>
        )
      })}
    </nav>
  )
}

type Props = QuestionListProps & Omit<ComponentProps<typeof AuthoringModeControl>, 'ariaLabel' | 'iconOnly'> & {
  title: ReactNode
  references: ReactNode
  status: ComponentProps<typeof SaveStatus>['status']
  questionType: string
  points: ReactNode
  numberField: ReactNode
  addItems: TeacherWorkSurfaceActionItem[]
  questionItems: TeacherWorkSurfaceActionItem[]
  interactionActive?: boolean
  previewRef?: Ref<HTMLButtonElement>
  onPreview: () => void
  previewDisabled?: boolean
  openingPreview?: boolean
  draft: boolean
  publication: ReactNode
  error?: string
  children: ReactNode
}

export function TestEditorLayout({
  title, references, status, prompts, selectedIndex, onSelect, addItems, questionItems, interactionActive,
  questionType, points, numberField, previewRef, onPreview, previewDisabled, openingPreview, draft, publication, error,
  children, ...modes
}: Props) {
  const mobile = useIsBreakpoint('max', 640)
  const narrow = useIsBreakpoint('max', 768)
  const [showList, setShowList] = useState(false)
  const headingId = useId()
  const writing = modes.value === 'write'
  const editor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (editor.current) editor.current.scrollTop = 0
  }, [selectedIndex, writing])
  useEffect(() => {
    if (!narrow || !writing) setShowList(false)
  }, [narrow, writing])

  const add = (
    narrow ? (
      <TeacherWorkSurfaceIconMenuButton icon={<Plus className="h-6 w-6" aria-hidden="true" />}
        ariaLabel="Add question" tooltip="Add question" variant="subtle" className="h-11 w-11 p-0 text-primary"
        menuPlacement="down" menuAlign="end" items={addItems} interactionActive={interactionActive} exitMotion="opacity" />
    ) : <TeacherWorkSurfaceMenuButton
      label={<><Plus className="h-5 w-5" aria-hidden="true" />Add question</>}
      buttonProps={{ 'aria-label': 'Add question' }}
      variant="subtle" size="sm" className="h-11 w-full font-semibold text-primary"
      menuAriaLabel="Add question" menuPlacement="up" menuAlign="start"
      items={addItems} interactionActive={interactionActive} exitMotion="opacity"
    />
  )
  const list = (
    <QuestionList prompts={prompts} selectedIndex={selectedIndex} onSelect={(index) => {
      setShowList(false)
      onSelect(index)
    }} />
  )
  return (
    <div data-testid="test-split-layout" className="relative flex h-full min-h-0 w-full flex-col">
      <header data-testid="test-editor-details-pane" className="flex shrink-0 flex-col gap-1 px-3 pt-3 sm:px-4 sm:pt-4 md:mr-14 md:flex-row md:items-start md:gap-3 md:pb-3">
        <div className="mr-14 min-w-0 md:mr-0 md:flex-1">{title}</div>
        <div className="flex items-center justify-between gap-1">
          <AuthoringModeControl ariaLabel="Test editing mode" iconOnly={mobile} {...modes} />
          {narrow && writing && (
            <div className="flex items-center gap-1">
              <Tooltip content="Question list">
                <Button type="button" variant="ghost" size="sm" className="h-11 w-11 p-0" aria-label="Question list"
                  aria-haspopup="dialog" onClick={() => setShowList(true)}><List className="h-5 w-5" aria-hidden="true" /></Button>
              </Tooltip>
              {add}
            </div>
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 gap-4 md:px-4 md:pb-3">
        {writing && (narrow ? (
          <DialogPanel isOpen={showList} onClose={() => setShowList(false)} closeLabel="Close question list" ariaLabelledBy={headingId} maxWidth="max-w-md">
            <h2 id={headingId} className="mb-3 shrink-0 pr-12 font-semibold">Questions ({prompts.length})</h2>
            {list}
          </DialogPanel>
        ) : (
          <aside className="flex w-56 shrink-0 flex-col rounded-lg bg-surface-2 p-2 lg:w-64">
            <h2 className="p-2 text-sm font-semibold">Questions ({prompts.length})</h2>
            {list}
            <div className="mt-2 flex shrink-0 flex-col">{add}</div>
          </aside>
        ))}
        <div data-testid="test-editor-content-pane" className="flex min-h-0 min-w-0 flex-1 flex-col">
          {writing && prompts.length > 0 && (
            <div data-testid="test-question-actionbar" className="flex shrink-0 items-center justify-between px-1 pb-1 min-[360px]:px-3 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:px-3 md:px-0 md:pb-2">
              <div className="flex items-center gap-2">
                <strong className="sr-only sm:not-sr-only">Q{selectedIndex + 1}</strong>
                {points}
              </div>
              <div role="group" aria-label="Question navigation" className="flex items-center sm:gap-1">
                <Button type="button" variant="ghost" size="sm" aria-label="Previous question" disabled={selectedIndex <= 0} onClick={() => onSelect(selectedIndex - 1)} className="h-11 w-11 p-0 text-text-muted">
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                {numberField}
                <Button type="button" variant="ghost" size="sm" aria-label="Next question" disabled={selectedIndex >= prompts.length - 1} onClick={() => onSelect(selectedIndex + 1)} className="h-11 w-11 p-0 text-text-muted">
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="flex items-center gap-1 justify-self-end">
                <span className="sr-only text-sm text-text-muted lg:not-sr-only">{questionType}</span>
                <TeacherWorkSurfaceIconMenuButton
                  icon={<Ellipsis className="h-5 w-5" aria-hidden="true" />}
                  ariaLabel="Question actions" tooltip="Question actions" menuAriaLabel="Question actions"
                  variant="ghost" className="h-11 w-11 p-0" menuPlacement="down" menuAlign="end"
                  items={questionItems} interactionActive={interactionActive} exitMotion="opacity"
                />
              </div>
            </div>
          )}
          <div ref={editor} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 pt-1 md:px-1">{children}</div>
        </div>
      </div>
      {error && <p role="alert" className="px-3 py-1 text-sm text-danger">{error}</p>}
      <footer data-testid="test-editor-footer" className="flex shrink-0 items-center gap-2 border-t border-border bg-surface-2 px-3 py-2 sm:gap-3 sm:px-4">
        {references}
        <SaveStatus status={status} presentation={mobile ? 'indicator' : 'text'} className="ml-auto" />
        <Tooltip content="Preview" disabled={!mobile}>
          <Button ref={previewRef} type="button" variant="secondary" size="sm"
            aria-label={openingPreview ? 'Opening preview…' : 'Preview'}
            className="h-11 w-11 shrink-0 px-0 sm:w-auto sm:px-3"
            disabled={previewDisabled || openingPreview} onClick={onPreview}>
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{openingPreview ? 'Opening...' : 'Preview'}</span>
          </Button>
        </Tooltip>
        <Tooltip content="Publish" disabled={!mobile || !draft}>
          <div className="min-w-0">{publication}</div>
        </Tooltip>
      </footer>
    </div>
  )
}
