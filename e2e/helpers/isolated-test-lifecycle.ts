import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { createClient } from '@supabase/supabase-js'
import { hashPassword } from '../../src/lib/crypto'
import type { Database } from '../../src/types/database'

// Called only at test runtime. Collection must never connect to or mutate a DB.
export async function createIsolatedLifecycleFixture({ paperScan = false } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY
  if (process.env.PIKA_E2E_LIFECYCLE_FIXTURES !== 'true' || !url || !key) {
    throw new Error('Lifecycle tests require explicit local fixture opt-in and Supabase credentials')
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Lifecycle fixtures require a loopback Supabase endpoint')
  }
  const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const teacherId = randomUUID(), studentId = randomUUID(), classroomId = randomUUID()
  const tag = randomUUID().replaceAll('-', '').slice(0, 12)
  const teacherEmail = `lifecycle-teacher-${tag}@example.test`
  const studentEmail = `lifecycle-student-${tag}@example.test`
  const classmate = paperScan ? { id: randomUUID(), email: `lifecycle-classmate-${tag}@example.test` } : null
  const studentName = 'Fixture Writer'
  const accounts = [[teacherId, teacherEmail], [studentId, studentEmail]]
  if (classmate) accounts.push([classmate.id, classmate.email])
  const accountIds = accounts.map(([id]) => id)
  const classroomTitle = `Isolated lifecycle ${tag}`
  const password = `Lifecycle-${randomUUID()}`
  let ownsUsers = false, ownsClassroom = false
  async function cleanupClassroom() {
    if (ownsClassroom) {
      const { data, error } = await db.from('classrooms').select('id, teacher_id, title').eq('id', classroomId).maybeSingle()
      if (error || (data && (data.teacher_id !== teacherId || data.title !== classroomTitle))) throw new Error('Lifecycle fixture Classroom ownership could not be verified')
      if (data) {
        const { error: deletionError } = await db.from('classrooms').delete().eq('id', classroomId).eq('teacher_id', teacherId)
        if (deletionError) throw new Error('Lifecycle fixture Classroom teardown failed')
      }
      const { count, error: residueError } = await db.from('tests').select('id', { head: true, count: 'exact' }).eq('classroom_id', classroomId)
      if (residueError || count !== 0) throw new Error('Lifecycle fixture Test residue remains')
    }
  }

  async function completeScanCleanup(id: string) {
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      const { data: scan, error } = await db.from('managed_storage_objects').select('storage_path, status, lease_expires_at')
        .eq('classroom_id', classroomId).eq('storage_bucket', 'paper-test-scans').eq('id', id).maybeSingle()
      if (error) throw new Error('Could not verify lifecycle fixture scan ownership', { cause: error })
      if (!scan || scan.status === 'deleted') return
      if (scan.status === 'cleanup_processing' && scan.lease_expires_at && Date.parse(scan.lease_expires_at) > Date.now()) {
        await delay(250)
        continue
      }

      if (scan.status !== 'cleanup_pending') {
        const { error: queueError } = await db.rpc('queue_managed_storage_cleanup', { p_object_id: id, p_error_code: 'isolated_browser_fixture' })
        if (queueError) throw new Error('Could not queue the lifecycle fixture scan for cleanup', { cause: queueError })
      }

      // The production worker claims the global queue. Lease only the owned
      // row and retry if the worker already picked it up.
      const lease = randomUUID()
      const { data: leased, error: leaseError } = await db.from('managed_storage_objects')
        .update({ status: 'cleanup_processing', lease_token: lease, lease_expires_at: new Date(Date.now() + 120_000).toISOString() })
        .eq('id', id).eq('classroom_id', classroomId).eq('storage_bucket', 'paper-test-scans')
        .eq('status', 'cleanup_pending').select('id').maybeSingle()
      if (leaseError) throw new Error('Could not lease the lifecycle fixture scan for cleanup', { cause: leaseError })
      if (!leased) {
        await delay(250)
        continue
      }

      const { error: removalError } = await db.storage.from('paper-test-scans').remove([scan.storage_path])
      if (removalError) {
        await db.rpc('fail_managed_storage_cleanup', { p_object_id: id, p_lease_token: lease, p_error_code: 'isolated_browser_fixture' })
        throw new Error('Lifecycle fixture scan teardown failed', { cause: removalError })
      }
      const { data: completed, error: completionError } = await db.rpc('complete_managed_storage_cleanup', { p_object_id: id, p_lease_token: lease })
      if (completionError || !completed) throw new Error('Lifecycle fixture scan absence could not be verified', { cause: completionError })
      return
    }
    throw new Error('Timed out waiting for the lifecycle fixture scan cleanup lease')
  }

  async function cleanupPaperScans() {
    if (!ownsClassroom || !paperScan) return
    const { data: scans, error: scansError } = await db.from('managed_storage_objects')
      .select('id').eq('classroom_id', classroomId).eq('storage_bucket', 'paper-test-scans')
    if (scansError) throw new Error('Could not list lifecycle fixture scans', { cause: scansError })
    for (const scan of scans) {
      await completeScanCleanup(scan.id)
      const { error: ledgerError } = await db.from('managed_storage_objects').delete()
        .eq('id', scan.id).eq('classroom_id', classroomId).eq('storage_bucket', 'paper-test-scans').eq('status', 'deleted')
      if (ledgerError) throw new Error('Lifecycle fixture scan ledger teardown failed', { cause: ledgerError })
    }
  }

  async function cleanupAccounts() {
    if (ownsUsers) {
      for (const [id, email] of accounts) {
        const { error } = await db.from('users').delete().eq('id', id).eq('email', email)
        if (error) throw new Error('Lifecycle fixture account teardown failed')
      }
      const { count, error } = await db.from('users').select('id', { head: true, count: 'exact' }).in('id', accountIds)
      if (error || count !== 0) throw new Error('Lifecycle fixture account residue remains')
    }
  }

  async function cleanup() {
    // Test deletion must release the scan bindings and classroom ownership
    // before either form of cleanup can proceed.
    await cleanupClassroom()
    const outcomes = await Promise.allSettled([cleanupPaperScans(), cleanupAccounts()])
    const errors = outcomes.flatMap(outcome => outcome.status === 'rejected' ? [outcome.reason] : [])
    if (errors.length) throw new AggregateError(errors, 'Lifecycle fixture teardown failed')
  }
  try {
    // Random UUID ownership is still checked before any insert; never upsert shared auth.
    const { count, error: collisionError } = await db.from('users').select('id', { head: true, count: 'exact' }).in('id', accountIds)
    if (collisionError || count !== 0) throw new Error('Lifecycle fixture IDs are unavailable')
    const { data: existing, error: classroomCollisionError } = await db.from('classrooms').select('id').eq('id', classroomId).maybeSingle()
    if (classroomCollisionError || existing) throw new Error('Lifecycle fixture Classroom ID is unavailable')
    const passwordHash = await hashPassword(password)
    ownsUsers = true // Covers an uncertain successful insert response as well.
    const { error: userError } = await db.from('users').insert([
      { id: teacherId, email: teacherEmail, role: 'teacher', password_hash: passwordHash },
      { id: studentId, email: studentEmail, role: 'student', password_hash: passwordHash },
      ...(classmate ? [{ id: classmate.id, email: classmate.email, role: 'student' as const,
        password_hash: passwordHash }] : []),
    ])
    if (userError) throw new Error('Lifecycle fixture account creation failed')
    if (classmate) {
      const { error: profileError } = await db.from('student_profiles').insert([
        { user_id: studentId, first_name: 'Fixture', last_name: 'Writer' },
        { user_id: classmate.id, first_name: 'Fixture', last_name: 'Classmate' },
      ])
      if (profileError) throw new Error('Lifecycle fixture paper roster creation failed')
    }
    ownsClassroom = true
    const { error: classroomError } = await db.from('classrooms').insert({ id: classroomId, teacher_id: teacherId, title: classroomTitle, class_code: tag.slice(0, 8).toUpperCase() })
    if (classroomError) throw new Error('Lifecycle fixture Classroom creation failed')
    const { error: enrollmentError } = await db.from('classroom_enrollments').insert(
      [studentId, ...(classmate ? [classmate.id] : [])].map(id => ({ classroom_id: classroomId, student_id: id })),
    )
    if (enrollmentError) throw new Error('Lifecycle fixture enrollment failed')
    return { teacherId, studentId, studentName, classmate, classroomId, classroomTitle, teacherEmail, studentEmail, password, cleanup }
  } catch (error) {
    try { await cleanup() } catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Lifecycle fixture setup and cleanup failed') }
    throw error
  }
}
