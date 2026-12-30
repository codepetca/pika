import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { intentContext } from '../../scripts/intent-context.mjs'

const testDir = dirname(fileURLToPath(import.meta.url))

function readRepoFile(relativePath: string) {
  return readFileSync(resolve(testDir, '../..', relativePath), 'utf8')
}

describe('ui guidance docs and prompts', () => {
  it('points UI work to the canonical root design entrypoint and stable guidance', () => {
    const aiInstructions = readRepoFile('docs/ai-instructions.md')
    const design = readRepoFile('DESIGN.md')
    const coreDesign = readRepoFile('docs/core/design.md')
    const docsReadme = readRepoFile('docs/README.md')
    const uiCanon = readRepoFile('docs/guidance/ui/README.md')

    expect(aiInstructions).toContain('DESIGN.md')
    expect(aiInstructions).toContain('docs/guidance/ui/README.md')
    expect(aiInstructions).toContain('docs/guidance/ui/stable.md')
    expect(design).toContain('## Authority Model')
    expect(design).toContain('src/styles/tokens.css')
    expect(design).toContain('src/ui/README.md')
    expect(design).toContain('docs/guidance/ui/README.md')
    expect(design).toContain('docs/guidance/ui/legacy.md')
    expect(design).toContain('## External Widget Contract')
    expect(coreDesign).toContain('Compatibility redirect')
    expect(coreDesign).toContain('DESIGN.md')
    expect(coreDesign.split('\n').length).toBeLessThanOrEqual(40)
    expect(coreDesign).not.toMatch(/^## /m)
    expect(docsReadme).toMatch(/DESIGN\.md\s+# Canonical product design entry point/)
    expect(docsReadme).toMatch(/design\.md\s+# Compatibility redirect to \/DESIGN\.md/)
    expect(uiCanon).toContain('composite-widget-accessibility.md')
  })

  it('keeps observed design, stable contracts, and migration gaps distinguishable', () => {
    const design = readRepoFile('DESIGN.md')

    expect(design).toContain('## How To Read This Contract')
    expect(design).toContain('**Observed invariant:**')
    expect(design).toContain('Historical captures are baseline')
    expect(design).toContain('**Stable contract:**')
    expect(design).toContain('**Migration gap:**')
    expect(design).toContain('**Governed legacy:**')
    expect(design).toContain('**Experimental guidance:**')
    expect(design).toContain('## Design Conformance Loop')
    expect(design).toContain('confirmed, executable-only, stable target, legacy')
    expect(design).toContain('evidence rather than')
    expect(design).toContain('confirmed as contract version 1')
    expect(design).toContain('@codepet/pal-widget/theme-contract')
    expect(design).toContain('pal-widget-theme.module.css')
    expect(design).toContain('auth text controls remain registered migration debt')
    expect(design).toContain('implementation commit, capture date')
    expect(design).toContain('must be refreshed before they can prove current')
    expect(design).toContain('marked `n/a` with a reason')

    const productEvidence = readRepoFile(
      'docs/guidance/ui/product-experience-evidence-2026-07.md',
    )
    expect(productEvidence).toContain('historical evidence set')
    expect(productEvidence).toContain('did not record a per-capture date')
    expect(productEvidence).toContain('not as fresh conformance proof')
  })

  it('requires provenance for durable visual evidence and PR conformance claims', () => {
    const design = readRepoFile('DESIGN.md')
    const testingGuide = readRepoFile('docs/guides/ai-ui-testing.md')
    const evidenceTemplate = readRepoFile(
      'docs/guidance/ui/visual-evidence-template.md',
    )
    const pullRequestTemplate = readRepoFile('.github/pull_request_template.md')

    expect(design).toContain('visual-evidence-template.md')
    expect(testingGuide).toContain('visual-evidence-template.md')
    for (const field of [
      'Implementation commit',
      'Capture date',
      'Viewport or container',
      'Historical baseline or current conformance evidence',
    ]) {
      expect(evidenceTemplate).toContain(field)
    }
    for (const dimension of [
      'Teacher',
      'Student',
      'Desktop',
      'Mobile',
      'Light',
      'Dark',
      'Focus/keyboard',
      'Reduced motion',
    ]) {
      expect(pullRequestTemplate).toContain(dimension)
    }
    expect(pullRequestTemplate).toContain('Raw design-value exception changed')
  })

  it('retires the historical design-system document without weakening legacy governance', () => {
    const historicalPath = resolve(testDir, '../..', 'docs/design-system.md')
    const legacyGuidance = readRepoFile('docs/guidance/ui/legacy.md')

    expect(existsSync(historicalPath)).toBe(false)
    expect(legacyGuidance).toContain('retired `docs/design-system.md`')
    expect(legacyGuidance).toContain('Git history')
    expect(legacyGuidance).toContain('Do not create')
  })

  it('keeps active AI and issue workflows routed through DESIGN.md', () => {
    const files = [
      'AGENTS.md',
      '.ai/START-HERE.md',
      'docs/ai-instructions.md',
      'docs/workflow/handle-issue.md',
      'docs/issue-worker.md',
      '.codex/prompts/session-start.md',
      '.codex/prompts/work-on-issue.md',
      '.codex/prompts/ui-verify.md',
    ]

    for (const file of files) {
      const content = readRepoFile(file)
      expect(content, file).toContain('DESIGN.md')
      expect(content, file).not.toContain('docs/design-system.md')
    }
  })

  it('requires the UI guidance declaration in issue and Codex workflows', () => {
    const files = [
      'docs/workflow/handle-issue.md',
      'docs/issue-worker.md',
      '.codex/prompts/session-start.md',
      '.codex/prompts/work-on-issue.md',
    ]

    for (const file of files) {
      const content = readRepoFile(file)
      expect(content).toContain('UI guidance declaration')
      expect(content).toContain('stable guidance followed')
      expect(content).toContain('experimental guidance introduced: yes/no')
      expect(content).toContain('human promotion needed: yes/no')
    }
  })

  it('keeps the audit prompt aligned with the composite-widget accessibility gate', () => {
    const auditPrompt = readRepoFile('.codex/prompts/audit.md')
    const auditSkill = readRepoFile('.codex/skills/pika-audit/SKILL.md')

    expect(auditPrompt).toContain('composite-widget-accessibility.md')
    expect(auditPrompt).toContain('semantic/keyboard regression coverage added: yes/no')
    expect(auditPrompt).toContain('full validation pass completed: yes/no')
    expect(auditPrompt).toContain('path-aware guardrail, not as proof')
    expect(auditSkill).toContain('missing-a11y-tests')
    expect(auditSkill).toContain('missing-risk-tests')
    expect(auditSkill).toContain('without a relevant changed test')
    expect(auditSkill).toContain('path-aware guardrail, not a proof system')
  })

  it('keeps teacher work-surface review prompts aligned with the assignments/tests canon', () => {
    const uiCanon = readRepoFile('docs/guidance/ui/teacher-work-surfaces.md')
    const auditDoc = readRepoFile('docs/guidance/ui/audit-teacher-work-surfaces.md')
    const reviewPrompt = readRepoFile('.codex/prompts/teacher-work-surface-promotion-review.md')

    for (const content of [uiCanon, auditDoc, reviewPrompt]) {
      expect(content).toContain('teacher assignments')
      expect(content).toContain('teacher tests')
    }

    expect(reviewPrompt).not.toContain('teacher quizzes')
    expect(reviewPrompt).toContain('current implementation of teacher assignments and teacher tests')
  })

  it('defines governed page states without collapsing errors into empty results', () => {
    const stableGuidance = readRepoFile('docs/guidance/ui/stable.md')
    const pageStateGuidance = readRepoFile('docs/guidance/ui/page-state-conventions.md')
    const uiReadme = readRepoFile('src/ui/README.md')

    for (const state of ['loading', 'error', 'empty', 'forbidden']) {
      expect(pageStateGuidance).toContain(`\`${state}\``)
    }

    expect(pageStateGuidance).toContain('loading.tsx')
    expect(pageStateGuidance).toContain('error.tsx')
    expect(pageStateGuidance).toContain('Never use empty copy as a fallback for a failed request')
    expect(stableGuidance).toContain('PageState')
    expect(uiReadme).toContain('page-state-conventions.md')
  })

  it('keeps composite-control ownership and keyboard contracts explicit', () => {
    const stableGuidance = readRepoFile('docs/guidance/ui/stable.md')
    const compositeGuidance = readRepoFile(
      'docs/guidance/ui/composite-control-conventions.md',
    )
    const uiReadme = readRepoFile('src/ui/README.md')

    for (const contract of ['## Tabs', '## Menus', '## Segmented Controls', '## Tables', '## Split Panes']) {
      expect(compositeGuidance).toContain(contract)
    }

    expect(compositeGuidance).toContain('Home')
    expect(compositeGuidance).toContain('End')
    expect(compositeGuidance).toContain('aria-valuenow')
    expect(compositeGuidance).toContain('moves focus to that row')
    expect(compositeGuidance).toContain('44px pointer target')
    expect(stableGuidance).toContain('composite-control-conventions.md')
    expect(uiReadme).toContain('Tabs` plus `TabPanel')
  })
})

describe('product intent hierarchy', () => {
  const product = 'docs/product-intent.md'
  const index = 'docs/guidance/ui/screen-intent.md'
  const today = 'docs/guidance/ui/changes/teacher-today.md'

  it('routes shared entry points to both owners and keeps unrelated work out of Today', () => {
    const hints = intentContext(['src/components/LessonSharing.tsx', 'src/app/classrooms/TeacherFollowUpEmail.tsx'])
    expect(hints).toContain(today + '#offer-a-selective-lesson-update')
    expect(hints).toContain(today + '#prepare-email')
    expect(hints).toContain('docs/guidance/ui/changes/calendar-planning.md#offer-a-selective-lesson-update')
    expect(hints).toContain('docs/guidance/ui/changes/teacher-screen-intent.md#follow-up-from-a-classroom')
    expect(intentContext(['src/app/classrooms/TeacherTodayPeriods.tsx'])).toContain(today + '#account-timetable')
    expect(intentContext(['src/app/classrooms/TeacherTodayLesson.tsx'])).toContain(today + '#edit-the-current-lesson')
    const guard = intentContext(['src/hooks/useFollowUpHistoryGuard.ts'])
    expect(guard).toContain(today + '#prepare-email')
    expect(guard).toContain('docs/guidance/ui/changes/teacher-screen-intent.md#review-before-returning')
    expect(hints).not.toContain('docs/guidance/ui/changes/teacher-screen-intent.md#review-before-returning')
    const generic = intentContext(['src/ui/Button.tsx'])
    expect(generic).toContain(index)
    expect(generic.some((link: string) => link.startsWith(today))).toBe(false)
    expect(intentContext(['docs/dev-workflow.md'])).toEqual([])
  })

  it('resolves local links and task headings, including unmigrated screen notes', () => {
    for (const file of [product, index, today]) {
      const content = readRepoFile(file)
      for (const [, href] of content.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^https?:/.test(href)) continue
        const [path, anchor] = href.split('#')
        const target = path ? resolve(testDir, '../..', dirname(file), path) : resolve(testDir, '../..', file)
        expect(existsSync(target), file + ' → ' + href).toBe(true)
        if (!anchor) continue
        const headings = [...readFileSync(target, 'utf8').matchAll(/^#{1,6} (.+)$/gm)]
          .map(([, heading]) => heading.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-'))
        expect(headings, file + ' → ' + href).toContain(anchor)
      }
    }
  })

  it('connects the product and design owners to the role index and Today tasks', () => {
    expect(readRepoFile('AGENTS.md')).toContain(product)
    expect(readRepoFile('docs/ai-instructions.md')).toContain('product-intent.md')
    expect(readRepoFile(product)).toContain('../DESIGN.md')
    expect(readRepoFile(product)).toContain('guidance/ui/screen-intent.md')
    expect(readRepoFile(today)).toContain('product-intent.md#teacher')
    const tasks = readRepoFile(index).split('## Before editing')[0].split('\n').filter(line => /^\| [A-Z]/.test(line)).slice(1)
    expect(tasks.length).toBeGreaterThan(0)
    for (const row of tasks) expect(row).toMatch(/\]\(\.\/changes\/[\w-]+\.md#[\w-]+\)/)
    for (const task of ['find-and-resume-the-day', 'account-timetable', 'live-period',
      'split-class-attendance', 'edit-the-current-lesson', 'plan-the-week',
      'offer-a-selective-lesson-update', 'follow-up', 'prepare-email']) {
      expect(readRepoFile(index)).toContain('teacher-today.md#' + task + ')')
    }
  })
})
