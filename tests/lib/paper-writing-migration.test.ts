import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('keeps handwriting drafts with the private scan and checks the original import boundary', () => {
  const sql = readFileSync('supabase/migrations/349_paper_writing_review.sql', 'utf8')
  expect(sql).toContain('references private.paper_scan_batches(id) on delete cascade')
  expect(sql).toContain('public.paper_test_booklet_import_v1(')
  expect(sql).toContain('security definer set search_path')
  expect(sql).toContain('from public, anon, authenticated, service_role')
  expect(sql).toContain('to service_role')
  expect(sql).not.toMatch(/(?:insert into|update) public\.test_(?:attempts|responses)/i)
})
