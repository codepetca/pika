'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { ClassroomJoinCodeForm } from '@/components/ClassroomJoinCodeForm'

export default function JoinPage() {
  return <Suspense><JoinCodeEntry /></Suspense>
}

function JoinCodeEntry() {
  const codeOnly = useSearchParams().get('mode') === 'code'

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-page">
      <div className="max-w-md w-full bg-surface rounded-lg shadow-sm p-8">
        <h1 className="text-2xl font-bold text-text-default">Join a classroom</h1>
        <p className="text-text-muted mt-2">
          Enter the join code your teacher gave you.
        </p>

        <div className="mt-6">
          <ClassroomJoinCodeForm codeOnly={codeOnly} submitLabel="Join" />
        </div>
      </div>
    </div>
  )
}
