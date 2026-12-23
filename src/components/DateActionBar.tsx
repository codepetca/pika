'use client'

import { useId, useRef } from 'react'
import { format, parseISO } from 'date-fns'
import { Button } from '@/ui'
import { CalendarDays } from 'lucide-react'
import { DateLabelButton } from '@/components/DateLabelButton'

interface DateActionBarProps {
  disabled?: boolean
  value: string
  onChange: (next: string) => void
  rightActions?: React.ReactNode
  className?: string
  layout?: 'default' | 'compact' | 'due'
  subtitle?: string | null
}

export function DateActionBar({
  disabled = false,
  value,
  onChange,
  rightActions,
  className = '',
  layout = 'default',
  subtitle,
}: DateActionBarProps) {
  const subtitleId = useId()
  const dateInputRef = useRef<HTMLInputElement>(null)
  const formattedDate = value ? format(parseISO(value), 'EEE MMM d') : ''
  const isCompact = layout !== 'default'
  const containerClassName = isCompact
    ? 'flex items-center gap-2'
    : 'flex w-full flex-wrap items-center justify-between gap-4'
  const buttonClassName = isCompact
    ? 'w-[6.75rem] text-center sm:w-[8.25rem]'
    : 'min-w-[7rem] text-center'

  function openDatePicker() {
    const input = dateInputRef.current
    if (!input || input.disabled) return
    if (input.showPicker) input.showPicker()
    else {
      input.focus()
      input.click()
    }
  }

  return (
    <div className={[containerClassName, className].join(' ')}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={dateInputRef}
          type="date"
          aria-label={layout === 'due' ? 'Due date' : undefined}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="sr-only"
          tabIndex={-1}
        />

        {layout === 'due' ? (
          <Button type="button" variant="secondary" size="sm" className="h-11 gap-1.5 whitespace-nowrap px-2 sm:px-3"
            aria-describedby={subtitle ? subtitleId : undefined}
            disabled={disabled} onClick={openDatePicker} aria-label={`Due ${formattedDate || 'date'}`}>
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            <span className="text-text-muted">Due</span>
            {value ? format(parseISO(value), 'MMM d') : 'date'}
            {subtitle && <span id={subtitleId} className="sr-only">{subtitle}</span>}
          </Button>
        ) : <DateLabelButton
          type="button"
          disabled={disabled}
          variant="subtle"
          size="sm"
          className={`${buttonClassName}${subtitle ? ' flex-col gap-0' : ''}`}
          onClick={openDatePicker}
          label={formattedDate || 'Select date'}
          subtitle={subtitle}
          reserveSubtitleSpace
          ariaLabel={formattedDate || 'Select date'}
        />}
      </div>

      {rightActions && <div className="flex items-center gap-2">{rightActions}</div>}
    </div>
  )
}
