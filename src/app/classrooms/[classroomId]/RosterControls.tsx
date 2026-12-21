import type { ReactNode } from 'react'
import { ChevronDown, Plus, UserRound } from 'lucide-react'
import { IconButton } from '@/ui'
import {
  TeacherWorkSurfaceActionCluster,
  TeacherWorkSurfaceMenuButton,
  type TeacherWorkSurfaceActionItem,
} from '@/components/teacher-work-surface/TeacherWorkSurfaceActionCluster'
import { TeacherWorkSurfaceContextBar } from '@/components/teacher-work-surface/TeacherWorkSurfaceContextBar'

interface Props {
  activeId?: string
  activeName?: string
  activeActions: TeacherWorkSurfaceActionItem[]
  checkedCount: number
  checkedActions: TeacherWorkSurfaceActionItem[]
  loading?: boolean
  readOnly?: boolean
  onAdd: () => void
  actions: ReactNode
}

/** A highlighted student never contributes to the checked count. */
export function RosterControls({
  activeId, activeName, activeActions, checkedCount, checkedActions, loading, readOnly, onAdd, actions,
}: Props) {
  const label = checkedCount ? `${checkedCount} selected` : 'Student actions'
  return (
    <TeacherWorkSurfaceContextBar
      ariaLabel="Roster controls"
      className="px-1 sm:px-3"
      contextClassName="overflow-visible"
      context={activeName && !checkedCount && (
        <TeacherWorkSurfaceMenuButton
          key={activeId}
          buttonProps={{ 'aria-label': `Actions for ${activeName}`, title: activeName }}
          label={<>
            <UserRound className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden max-w-24 truncate sm:inline xl:max-w-48">{activeName}</span>
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          </>}
          className="gap-0 px-1 sm:gap-2 sm:px-2"
          variant="ghost"
          items={activeActions}
          disabled={loading}
          menuHeading={activeName}
          menuClassName="w-56"
          menuAriaLabel={`Actions for ${activeName}`}
          menuAlign="start"
          menuPlacement="down"
        />
      )}
      primary={
        <TeacherWorkSurfaceActionCluster>
          <IconButton icon={Plus} label="Add students" variant="primary" onClick={onAdd} disabled={readOnly || loading} />
          <TeacherWorkSurfaceMenuButton
            menuAlign="center"
            buttonProps={{ 'aria-label': label }}
            label={<span className="inline-flex items-center gap-2 whitespace-nowrap">
              {checkedCount ? label : (
                <>
                  <span className="sm:hidden">Actions</span>
                  <span className="hidden sm:inline">{label}</span>
                </>
              )}
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </span>}
            items={checkedActions}
            disabled={loading || !checkedCount}
            variant={checkedCount ? 'primary' : 'secondary'}
            className="w-28 px-1 sm:w-36 sm:px-3"
            menuAriaLabel="Student actions"
          />
        </TeacherWorkSurfaceActionCluster>
      }
      actions={actions}
    />
  )
}
