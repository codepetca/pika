'use client'

import { useId } from 'react'
import { CircleStar } from 'lucide-react'
import { FormField, Input, Tooltip, type InputProps } from '@/ui'

export function TestQuestionPoints(input: InputProps) {
  return (
    <Tooltip content="Maximum points" side="top">
      <div className="relative w-20 shrink-0">
        <CircleStar aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 size-[18px] -translate-y-1/2 text-text-muted" />
        <FormField label="Maximum points" hideLabel collapseHiddenLabel>
          <Input {...input} type="number" min="1" step="1" className="w-full pl-7 pr-2 text-right" />
        </FormField>
      </div>
    </Tooltip>
  )
}

export function TestQuestionNumber({ value, total, onChange, onCommit }: {
  value: string
  total: number
  onChange: (value: string) => void
  onCommit: () => void
}) {
  const totalId = useId()
  return (
    <div className="flex items-stretch tabular-nums">
      <FormField label="Question number" hideLabel collapseHiddenLabel className="w-11 sm:w-14">
        <Input
          type="number"
          min="1"
          max={total}
          step="1"
          value={value}
          disabled={total === 0}
          aria-describedby={totalId}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onCommit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              onCommit()
            }
          }}
          className="relative rounded-r-none px-1 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
      </FormField>
      <span id={totalId} className="flex min-w-7 sm:min-w-10 items-center justify-center rounded-r-control border border-l-0 border-border bg-surface-3 px-1 sm:px-2 text-sm text-text-muted">
        <span className="sr-only">Total questions </span>{total}
      </span>
    </div>
  )
}
