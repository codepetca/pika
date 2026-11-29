import { describe, expect, it } from 'vitest'
import { resolveAttendanceScanPath } from '@/lib/attendance-scanner'

const pika = 'https://pika.example'
const bara = 'https://bara.example'
const room = 'room1234567890123456'
const proof = 'a'.repeat(64)
const poster = 'a'.repeat(40)
const entry = `/attendance/check-in/${'a'.repeat(100)}`
const classroom = `/attendance/classroom/${'a'.repeat(43)}`

describe('mobile attendance QR routing', () => {
  it.each([entry, classroom, `/attendance/room/${room}/scan?proof=${proof}`])('keeps Pika entry %s', path => {
    expect(resolveAttendanceScanPath(`${pika}${path}`, pika, bara)).toBe(path)
  })

  it.each([`proof=${proof}`, `poster=${poster}`])('hands a recognized Bara room scan to Pika with %s', query => {
    expect(resolveAttendanceScanPath(`${bara}/rooms/${room}/scan?${query}`, pika, bara))
      .toBe(`/attendance/room/${room}/scan?${query}`)
  })

  it.each([
    `${pika}.invalid${entry}`, `https://pika.example:444${entry}`, `https://name@pika.example${entry}`,
    `${pika}${entry}#fragment`, `${pika}${entry}?next=https://elsewhere.example`, `javascript:alert(1)`, entry,
    `${pika}/login`, `${bara}${entry}`, `${pika}/rooms/${room}/scan?proof=${proof}`,
    `${bara}/rooms/${room}/scan?proof=${proof}&poster=${poster}`,
    `${bara}/rooms/${room}/scan?poster=${poster}&poster=${poster}`,
    `${bara}/rooms/short/scan?proof=${proof}`, `${bara}/rooms/${room}/scan?proof=${proof.toUpperCase()}`,
  ])('ignores unrecognized QR %s', value => {
    expect(resolveAttendanceScanPath(value, pika, bara)).toBeNull()
  })

  it('requires an explicitly configured Bara origin', () => {
    expect(resolveAttendanceScanPath(`${bara}/rooms/${room}/scan?proof=${proof}`, pika, null)).toBeNull()
  })
})
