import { assessmentTitle } from '@/lib/assignment-labels'

export function AssessmentCodeChip({ code }: { code: string }) {
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-md border border-border bg-surface-2 px-1.5 text-xs font-medium tabular-nums text-text-default">
      {code}
    </span>
  )
}

export function AssessmentTitle({ code, title, wrap = false }: {
  code?: string
  title: string
  wrap?: boolean
}) {
  const name = assessmentTitle(title, code)
  return (
    <span className={`flex min-w-0 max-w-full gap-2 ${wrap ? 'items-baseline' : 'items-center'}`}>
      {code && <><AssessmentCodeChip code={code} />{' '}</>}
      <span className={wrap ? 'min-w-0 whitespace-normal break-words' : 'min-w-0 truncate'}>{name}</span>
    </span>
  )
}
