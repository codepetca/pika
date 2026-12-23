'use client'

import { useState } from 'react'
import { AssignmentForm } from '@/components/AssignmentForm'
import { AssignmentSubmissionRequirementsEditor } from '@/components/AssignmentSubmissionRequirementsEditor'
import { CreationModalShell } from '@/components/creation/CreationModalShell'
import { AssignmentPreview, AssignmentPublishMenu } from '@/components/AssignmentDraftControls'
import { useIsBreakpoint } from '@/hooks/use-is-breakpoint'
import { ScheduleDateTimePicker } from '@/components/ScheduleDateTimePicker'
import type { AssignmentSubmissionRequirementDraft } from '@/lib/assignment-submission-requirements'
import { Button, Card, DialogPanel, SaveStatus } from '@/ui'

const SAMPLE_INSTRUCTIONS = 'Read the field guide before our next class.\n\nBring one observation and one question to discuss.'
const SAMPLE_DUE_DATE = '2026-09-01'
const SAMPLE_ATTACHMENTS: AssignmentSubmissionRequirementDraft[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    type: 'link',
    label: 'Link',
    instructions: 'Legacy helper text stays stored but is no longer edited here.',
    required: false,
    position: 0,
    validation_policy_json: { mode: 'expected_domain', expected_domains: ['example.com'] },
  },
  { id: '10000000-0000-4000-8000-000000000002', type: 'repo_link', label: 'Repo link', position: 1 },
  { id: '10000000-0000-4000-8000-000000000003', type: 'image', label: 'Image', position: 2 },
]
/** Production form owners with local-only state: never creates an assignment draft. */
export function AssignmentCreationPattern() {
  const [open, setOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [title, setTitle] = useState('Field observations')
  const [instructions, setInstructions] = useState(SAMPLE_INSTRUCTIONS)
  const [dueAt, setDueAt] = useState(SAMPLE_DUE_DATE)
  const [requirements, setRequirements] = useState<AssignmentSubmissionRequirementDraft[]>(SAMPLE_ATTACHMENTS)
  const [changed, setChanged] = useState(false)
  const mobile = useIsBreakpoint('max', 640)
  const [scheduleDate, setScheduleDate] = useState(SAMPLE_DUE_DATE)
  const [scheduleTime, setScheduleTime] = useState('07:00')
  const [error, setError] = useState('')
  const [result, setResult] = useState('Example only—nothing is saved or posted.')

  function openExample() {
    setTitle('Field observations')
    setInstructions(SAMPLE_INSTRUCTIONS)
    setDueAt(SAMPLE_DUE_DATE)
    setRequirements(SAMPLE_ATTACHMENTS.map((requirement) => ({ ...requirement })))
    setChanged(false)
    setScheduleDate(SAMPLE_DUE_DATE)
    setScheduleTime('07:00')
    setError('')
    setPreviewOpen(false)
    setScheduleOpen(false)
    setOpen(true)
  }

  function finishExample(selected: 'Publish' | 'Schedule') {
    setResult(`${selected} selected. Example only—nothing was saved or posted.`)
    setScheduleOpen(false)
    setOpen(false)
  }

  return (
    <section id="assignment-creation">
      <Card tone="panel" padding="md">
        <h3 className="font-semibold">Assignment creation</h3>
        <p className="mt-2 text-sm text-text-muted">
          Write or paste a draft, check its deadline and requirements, then preview the student instructions.
        </p>
        <Button className="mt-3" variant="surface" onClick={openExample}>Open assignment example</Button>
        <p role="status" className="mt-2 text-xs text-text-muted">{result}</p>
      </Card>
      <CreationModalShell
        isOpen={open}
        onClose={() => setOpen(false)}
        title="New Assignment"
        titleId="pattern-assignment-title"
        closeLabel="Close assignment example"
        maxWidth="!max-w-4xl"
        panelClassName="!p-0"
        tall
        contentClassName="!overflow-hidden !p-0"
      >
        <AssignmentForm
          classroomName="Health for Life · Period 2 · Community, wellbeing and lifelong learning"
          fillHeight
          draftRequirementCount={requirements.length}
          title={title}
          instructionsMarkdown={instructions}
          dueAt={dueAt}
          saveStatusContent={(
            <div className="flex items-center gap-1">
              <SaveStatus presentation={mobile ? 'indicator' : 'text'} status={changed ? 'unsaved' : 'saved'} />
            </div>
          )}
          onTitleChange={(value) => { setTitle(value); setChanged(true); setError('') }}
          onInstructionsMarkdownChange={(value) => { setInstructions(value); setChanged(true) }}
          onDueAtChange={(value) => { setDueAt(value); setChanged(true) }}
          onPreviewInstructions={() => setPreviewOpen(true)}
          error={error}
          extraFields={(
            <AssignmentSubmissionRequirementsEditor
              inFooter
              requirements={requirements}
              onChange={(value) => { setRequirements(value); setChanged(true) }}
            />
          )}
          topRowActions={(
            <AssignmentPublishMenu
              active={open && !previewOpen && !scheduleOpen}
              onSelect={(action) => {
                if (!title.trim()) {
                  setError('Add a title before publishing or scheduling this assignment.')
                  return
                }
                if (action === 'schedule') setScheduleOpen(true)
                else finishExample('Publish')
              }}
            />
          )}
        />
      </CreationModalShell>
      <AssignmentPreview
        open={open && previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={title}
        instructions={instructions}
        dueAt={dueAt}
        requirements={requirements}
        showDetails
      />
      <DialogPanel
        isOpen={open && scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        maxWidth="max-w-sm"
        className="p-4"
        ariaLabelledBy="pattern-assignment-schedule-title"
      >
        <h3 id="pattern-assignment-schedule-title" className="mb-2 text-sm font-semibold text-text-default">Schedule Release</h3>
        <p className="mb-3 text-xs text-text-muted">Example only—this will not schedule an assignment.</p>
        <ScheduleDateTimePicker
          date={scheduleDate}
          time={scheduleTime}
          isFutureValid
          onDateChange={setScheduleDate}
          onTimeChange={setScheduleTime}
          onConfirm={() => finishExample('Schedule')}
          confirmLabel="Schedule"
          dateLabel="Date"
          timeLabel="Time"
          showHeader={false}
          showTimezoneLabel={false}
          className="border-0 bg-transparent p-0 shadow-none"
        />
      </DialogPanel>
    </section>
  )
}
