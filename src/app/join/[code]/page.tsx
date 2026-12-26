'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { Spinner } from '@/components/Spinner'
import { Button, Card, FormField, Input } from '@/ui'
import { rateLimitDescription } from '@/lib/classroom-join'
import { invalidateStudentClassrooms } from '@/lib/student-classrooms-client'

type JoinView =
  | { kind: 'loading' }
  | {
    kind: 'success'
    title: 'You joined this classroom' | 'You’re already in this classroom'
    classroomId: string
    classroomTitle: string
  }
  | { kind: 'profile' }
  | { kind: 'error'; title: string; description: string }

export default function JoinClassroomPage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const code = String(params.code || '')
  const profileRequiredHint = searchParams.get('profile') === 'required'
  const codeOnly = searchParams.get('mode') === 'code'
  return (
    <JoinAttempt
      key={JSON.stringify([code, codeOnly, profileRequiredHint])}
      code={code}
      codeOnly={codeOnly}
      profileRequiredHint={profileRequiredHint}
    />
  )
}

function JoinAttempt({ code, codeOnly, profileRequiredHint }: {
  code: string
  codeOnly: boolean
  profileRequiredHint: boolean
}) {
  const { push } = useRouter()
  const started = useRef(false)
  const active = useRef(false)
  const [view, setView] = useState<JoinView>({ kind: 'loading' })
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [studentNumber, setStudentNumber] = useState('')
  const [profileError, setProfileError] = useState('')
  const [profileSubmitting, setProfileSubmitting] = useState(false)
  const retryRegionRef = useRef<HTMLElement>(null)

  const joinClassroom = useCallback(async (profile?: {
    firstName: string
    lastName: string
    studentNumber?: string
  }) => {
    if (profile) {
      setProfileSubmitting(true)
      setProfileError('')
    } else {
      setView({ kind: 'loading' })
    }
    try {
      const isLegacyClassroomId = !codeOnly &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(code.trim())
      const response = await fetch('/api/student/classrooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isLegacyClassroomId
          ? { classroomId: code.trim(), ...(profile || {}) }
          : { classCode: code, ...(profile || {}) }),
      })
      if (!active.current) return
      if (response.status === 401) {
        const returnQuery = new URLSearchParams()
        if (codeOnly) returnQuery.set('mode', 'code')
        if (profileRequiredHint) returnQuery.set('profile', 'required')
        const query = returnQuery.toString()
        const returnPath = `/join/${encodeURIComponent(code)}${query ? `?${query}` : ''}`
        push(`/login?next=${encodeURIComponent(returnPath)}`)
        return
      }

      const data = await response.json()
      if (!active.current) return
      if (response.ok && data?.classroom?.id && data?.classroom?.title) {
        invalidateStudentClassrooms()
        setView({
          kind: 'success',
          title: data.alreadyEnrolled
            ? 'You’re already in this classroom'
            : 'You joined this classroom',
          classroomId: data.classroom.id,
          classroomTitle: data.classroom.title,
        })
        return
      }
      if (data?.code === 'profile_required') {
        setView({ kind: 'profile' })
        return
      }
      if (data?.code === 'rate_limited') {
        const description = rateLimitDescription(data.retryAfterSeconds)
        if (profile) {
          setProfileError(description)
        } else {
          setView({ kind: 'error', title: 'Too many attempts', description })
        }
        return
      }
      if (data?.code === 'not_on_roster') {
        setView({
          kind: 'error',
          title: 'You’re not on this class roster',
          description: 'Check that you used the classroom link from your teacher and signed in with your school account.',
        })
        return
      }
      if (data?.code === 'roster_ambiguous' || data?.code === 'roster_binding_conflict') {
        setView({
          kind: 'error',
          title: 'We couldn’t match your school account',
          description: 'Your account could not be matched safely to one roster entry. Ask your teacher for help.',
        })
        return
      }
      if (data?.code === 'enrollment_closed') {
        setView({
          kind: 'error',
          title: 'Joining this classroom is closed',
          description: 'Ask your teacher when classroom joining will be available.',
        })
        return
      }
      throw new Error('unavailable')
    } catch {
      if (!active.current) return
      if (profile) {
        setProfileError('We couldn’t complete the join. It is safe to try again.')
      } else {
        setView({
          kind: 'error',
          title: 'We couldn’t complete the join',
          description: 'It is safe to try again. If this keeps happening, ask your teacher for help.',
        })
      }
    } finally {
      if (profile && active.current) setProfileSubmitting(false)
    }
  }, [code, codeOnly, profileRequiredHint, push])

  useEffect(() => {
    active.current = true
    // Joining spends an attempt. Effect replay must not submit the same invitation twice.
    if (!started.current) {
      started.current = true
      if (profileRequiredHint) setView({ kind: 'profile' })
      else void joinClassroom()
    }
    return () => { active.current = false }
  }, [joinClassroom, profileRequiredHint])

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedFirstName = firstName.trim()
    const trimmedLastName = lastName.trim()
    if (!trimmedFirstName || !trimmedLastName) {
      setProfileError('First name and last name are required.')
      return
    }
    void joinClassroom({
      firstName: trimmedFirstName,
      lastName: trimmedLastName,
      studentNumber: studentNumber.trim() || undefined,
    })
  }

  function retryJoin() {
    retryRegionRef.current?.focus({ preventScroll: true })
    void joinClassroom()
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-page px-4 py-10">
      <section
        ref={retryRegionRef}
        aria-label="Join this classroom"
        aria-busy={view.kind === 'loading' || profileSubmitting || undefined}
        tabIndex={-1}
        className="w-full max-w-md rounded-card outline-none focus-visible:ring-foundation focus-visible:ring-focus focus-visible:ring-offset-foundation focus-visible:ring-offset-page"
      >
        <Card className="w-full max-w-md p-6 text-center sm:p-8">
          <p className="text-sm font-semibold text-primary">Join this classroom</p>
          {view.kind === 'loading' ? (
            <div className="py-10" role="status" aria-live="polite" aria-busy="true">
              <Spinner size="lg" />
              <h1 className="mt-5 text-xl font-semibold text-text-default">Checking the class roster…</h1>
              <p className="mt-2 text-sm text-text-muted">Keep this page open while we match your account.</p>
            </div>
          ) : view.kind === 'success' ? (
            <div className="pt-6" role="status" aria-live="polite">
              <CheckCircle2 className="mx-auto h-12 w-12 text-success" aria-hidden="true" />
              <h1 className="mt-4 text-xl font-semibold text-text-default">{view.title}</h1>
              <p className="mt-2 text-sm text-text-muted">{view.classroomTitle}</p>
              <Button className="mt-6 w-full" onClick={() => push(`/classrooms/${view.classroomId}?tab=today`)}>
                Open classroom
              </Button>
            </div>
          ) : view.kind === 'profile' ? (
            <form className="pt-6 text-left" onSubmit={submitProfile} aria-busy={profileSubmitting || undefined}>
              <h1 className="text-xl font-semibold text-text-default">Tell your teacher who you are</h1>
              <p className="mt-2 text-sm text-text-muted">
                This classroom allows students who are not already on the roster to join.
              </p>
              <div className="mt-6 space-y-4">
                <FormField label="First name">
                  <Input
                    value={firstName}
                    onChange={(event) => setFirstName(event.target.value)}
                    autoComplete="given-name"
                    disabled={profileSubmitting}
                    required
                  />
                </FormField>
                <FormField label="Last name">
                  <Input
                    value={lastName}
                    onChange={(event) => setLastName(event.target.value)}
                    autoComplete="family-name"
                    disabled={profileSubmitting}
                    required
                  />
                </FormField>
                <FormField label="Student number or lab ID (optional)">
                  <Input
                    value={studentNumber}
                    onChange={(event) => setStudentNumber(event.target.value)}
                    autoComplete="off"
                    disabled={profileSubmitting}
                  />
                </FormField>
                {profileError ? (
                  <div className="rounded-control border border-danger bg-danger-bg px-3 py-2 text-sm text-danger" role="alert">
                    {profileError}
                  </div>
                ) : null}
                <Button type="submit" className="w-full" disabled={profileSubmitting} aria-busy={profileSubmitting || undefined}>
                  {profileSubmitting ? 'Joining…' : 'Join classroom'}
                </Button>
              </div>
            </form>
          ) : (
            <div className="pt-6" role="alert">
              <AlertCircle className="mx-auto h-12 w-12 text-warning" aria-hidden="true" />
              <h1 className="mt-4 text-xl font-semibold text-text-default">{view.title}</h1>
              <p className="mt-2 text-sm text-text-muted">{view.description}</p>
              <Button className="mt-6 w-full" variant="secondary" onClick={retryJoin}>
                Try again
              </Button>
              <Button
                variant="ghost"
                className="mt-2 w-full"
                onClick={() => push(codeOnly ? '/join?mode=code' : '/join')}
              >
                Enter a different code
              </Button>
            </div>
          )}
        </Card>
      </section>
    </main>
  )
}
