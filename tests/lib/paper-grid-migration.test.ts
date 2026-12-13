import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('issued answer sheet lookup', () => {
  it('limits coordinates to the requested form and binds returned pages to the correct attempt', () => {
    const sql = readFileSync('supabase/migrations/348_paper_test_grid.sql', 'utf8')
    expect(sql).toContain('security definer set search_path')
    expect(sql).toContain('f.test_id = p_test_id')
    expect(sql).toContain('s.attempt_id = p_attempt_id')
    expect(sql).toContain('s.booklet = p_booklet')
    expect(sql).toContain('s.form_code = f.form_code')
    expect(sql).not.toMatch(/f\.source|correct_option|answer_key/i)
    expect(sql).toContain('from public, anon, authenticated')
    expect(sql).toContain('to service_role')
  })
})
