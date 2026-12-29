import { createHash } from 'node:crypto'
import { getGuardianRecipient } from '@/lib/gradebook-email'
import type { FollowUpFact } from '@/lib/server/teacher-follow-up-facts'

export type FollowUpAudience = 'student' | 'guardian'
const singleEmail = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

/** Binds an enrollment and its current address/roster identity without storing the address. */
export function resolveFollowUpRecipient(fact: FollowUpFact, audience: FollowUpAudience) {
  const roster = audience === 'guardian' ? fact.guardians : []
  const guardian = audience === 'guardian' ? getGuardianRecipient(roster.map(row => ({ student_id: fact.student_id, counselor_email: row.counselor_email })), fact.student_id) : null
  const email = (guardian ? guardian.email : fact.email).trim()
  if (!singleEmail.test(email) || (guardian && guardian.status !== 'Review address')) return null
  const binding = createHash('sha256').update(JSON.stringify([fact.enrollment_id, fact.student_id, audience, email.toLowerCase(), roster.map(row => row.roster_id).sort()])).digest('hex')
  return { email, binding }
}

export function deduplicateFollowUpAddresses(addresses: string[]) {
  const seen = new Set<string>()
  return addresses.filter(address => { const key = address.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true })
}
