'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, FormField, Input, PageState } from '@/ui'

interface ClassroomJoinCodeFormProps {
  codeOnly: boolean
  submitLabel: string
}

export function ClassroomJoinCodeForm({ codeOnly, submitLabel }: ClassroomJoinCodeFormProps) {
  const router = useRouter()
  const [code, setCode] = useState('')

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = code.trim()
    if (!trimmed) return
    router.push(`/join/${encodeURIComponent(trimmed)}${codeOnly ? '?mode=code' : ''}`)
  }

  return (
    <form className="w-full space-y-3 text-left" onSubmit={submit}>
      <FormField label="Join code">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABC123"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
        />
      </FormField>

      <Button type="submit" fullWidth disabled={!code.trim()}>
        {submitLabel}
      </Button>
    </form>
  )
}

export function ClassroomJoinPrompt({ codeOnly }: { codeOnly: boolean }) {
  return (
    <PageState
      kind="empty"
      title={codeOnly ? 'No active classrooms' : 'No classrooms yet'}
      description="Enter the code from your teacher. If you have a class link, open it directly."
      action={<ClassroomJoinCodeForm codeOnly={codeOnly} submitLabel="Join classroom" />}
    />
  )
}
