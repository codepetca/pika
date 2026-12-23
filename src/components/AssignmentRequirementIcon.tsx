import { Camera, FolderGit2, Link2 } from 'lucide-react'
import type { AssignmentSubmissionRequirement } from '@/types'

export function AssignmentRequirementIcon({ type }: { type: AssignmentSubmissionRequirement['type'] }) {
  if (type === 'repo_link') return <FolderGit2 className="h-4 w-4" aria-hidden="true" />
  if (type === 'image') return <Camera className="h-4 w-4" aria-hidden="true" />
  return <Link2 className="h-4 w-4" aria-hidden="true" />
}
