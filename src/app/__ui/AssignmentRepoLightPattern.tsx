'use client'

import { useState } from 'react'
import { AssignmentRepositoryReport } from '@/components/assignment-workspace/AssignmentRepositoryReport'
import { publicRepositoryBundleSchema } from '@/lib/contracts/repolight/report/bundle-contract'
import { Button, ContentDialog } from '@/ui'
import fixture from '../../../tests/unit/repolight/fixture.json'

const bundle = publicRepositoryBundleSchema.parse({...fixture.bundle, selection:{status:'matched',requestedGithubLogin:'sample-student',contributorId:'github-sample-student',notice:null}})
const timeline = bundle.contributors.find(row => row.contributor.id === 'github-sample-student')!.analysis.facts.timeline.map(({date,commitCount}) => ({date,commitCount}))
const assignmentSummary = {timeline,timelineComplete:false,scopeKey:'contributor:github-sample-student',rulesVersion:'1.1.0' as const,
  text:[
    '• 12 observed commits across 6 days',
    '• First observed checkpoint 9h 22m after release',
    '• Activity through Oct 16',
    '',
    'Oct 5 · release',
    'Oct 5–6    ███    3',
    'Oct 7–8    ██     2',
    'Oct 9–10          0',
    'Oct 11–12         0',
    'Oct 13–14  ██     2',
    'Oct 15–16  █████  5',
    'Oct 17 · due',
    '',
    'Learning notes:',
    '• Name the feature or fix in each commit message. 4 of 12 subjects (33%) matched generic labels.',
  ].join('\n')}

/** Fixed, synthetic wire evidence; no API, authentication or provider calls. */
export function AssignmentRepoLightPattern() {
  const [open,setOpen] = useState(false)
  const [comment,setComment] = useState('Existing Pika comment draft.')
  return <section id="assignment-repolight" data-testid="assignment-repolight-pattern" className="space-y-3">
    <h3 className="font-semibold">Assignment repository report</h3>
    <p className="text-sm text-text-muted">Production report viewer with synthetic evidence and a local append receipt. Nothing is saved or sent.</p>
    <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>View repository report</Button>
    <div data-testid="repolight-pattern-comment" className="whitespace-pre-wrap rounded-lg bg-surface-2 p-3 text-sm">{comment}</div>
    <ContentDialog isOpen={open} onClose={() => setOpen(false)} title="Repository report" subtitle="Synthetic assignment fixture">
      <AssignmentRepositoryReport bundle={bundle} assignmentTitle="Sky Hop Jam" assignmentDates={{releasedAt:bundle.context.period.startAt,dueAt:bundle.context.period.endAt}} assignmentSummary={assignmentSummary} canImport onImportFeedback={async (_scopeKey,text) => {setComment(current => `${current}\n\n${text}`)}} />
    </ContentDialog>
  </section>
}
