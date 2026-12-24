import { Sparkles } from 'lucide-react'
import { Button, Tooltip } from '@/ui'

export function BlueprintDraftButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip content="Draft with Blueprint">
      <Button type="button" size="sm" variant="secondary" aria-label="Draft with Blueprint"
        className="w-11 px-0 sm:w-auto sm:px-3" onClick={onClick} disabled={disabled}>
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Draft with Blueprint</span>
      </Button>
    </Tooltip>
  )
}
