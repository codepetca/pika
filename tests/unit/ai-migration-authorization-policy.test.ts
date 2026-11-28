import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const readRepoFile = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8')

const policy = readRepoFile('docs/guidance/schema-rollout-checklist.md')
const authorization = policy.replace(/\s+/g, ' ')

describe('AI migration application authorization policy', () => {
  it('grants standing authority for an owned, fresh disposable local replay after verification', () => {
    expect(authorization).toContain('human-controlled by default')
    expect(authorization).toContain('standing authorization')
    expect(authorization).toContain('fresh, isolated local database that it owns and has verified contains no existing or real data')
    expect(authorization).toContain('verify the target is loopback and belongs to that disposable instance')
    expect(authorization).toContain('complete migration inventory and numbering against the checkout and `origin/main`')
    expect(authorization).toContain('Run the explicit `--local` dry-run and ensure it matches that inventory')
    expect(authorization).toContain('confirm the applied history matches the expected set')
    expect(authorization).toContain('Partial applications require fresh approval to retry')
  })

  it('retains current, one-time authorization for exact migrations outside the disposable replay', () => {
    expect(authorization).toContain('does not cover shared or canonical local databases, hosted or production targets')
    expect(authorization).toContain("For all other migration applications, the user must give a direct, one-time instruction in the current task naming the target and exact migration number(s) or filename(s)")
    expect(authorization).toContain(
      'Permission expires after one attempted non-dry-run application command',
    )
    expect(authorization).toContain('"apply migrations", "continue"')
    expect(authorization).toContain('approval from an earlier task')
    expect(authorization).toContain('supabase migration list')
    expect(authorization).toContain('supabase db push --dry-run')
    expect(authorization).toContain("the owner's permission must explicitly acknowledge the impact of any destructive or irreversible SQL")
  })

  it('does not let migration approval authorize destructive maintenance', () => {
    expect(policy).toContain('supabase db reset')
    expect(policy).toContain('migration history repair')
    expect(policy).toContain('rollback/down')
    expect(policy).toContain('seeding')
    expect(policy).toContain('data cleanup')
    expect(policy).toContain('Storage deletion')
    expect(policy).toContain('requires separate explicit approval')
    expect(policy).toContain('Do not add `--include-all`')
    expect(policy).toContain('`--include-seed`')
    expect(policy).toContain('alternate `--db-url`')
    expect(policy).toMatch(/Do not\s+paste migration SQL into the Dashboard SQL editor/)
  })

  it('removes the blanket prohibition from active agent guidance', () => {
    const activeGuidance = [
      'AGENTS.md',
      '.ai/CURRENT.md',
      'docs/ai-instructions.md',
      'docs/core/agents.md',
      'docs/core/project-context.md',
      'docs/guidance/legacy-quiz-contract-cleanup.md',
      'docs/guidance/schema-rollout-checklist.md',
    ]
      .map(readRepoFile)
      .join('\n')

    expect(activeGuidance).not.toMatch(/humans apply migrations manually/i)
    expect(activeGuidance).not.toMatch(/AI does not apply migrations/i)
    expect(activeGuidance).not.toMatch(/Do not apply migrations as an AI agent/i)
    expect(activeGuidance).not.toMatch(/Run or apply migrations \(human does this\)/i)
  })
})
