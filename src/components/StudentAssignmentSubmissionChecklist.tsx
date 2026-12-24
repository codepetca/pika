'use client'

import { ChangeEvent, forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Upload } from 'lucide-react'
import { StudentAssignmentSection } from '@/components/StudentAssignmentSection'
import { AssignmentRequirementIcon } from '@/components/AssignmentRequirementIcon'
import { Button, buttonVariants, CircularProgress, FormField, Input, SaveStatus } from '@/ui'
import { normalizeGitHubLogin, parseGitHubRepoReference, REQUIRED_REPOSITORY_GITHUB_LOGIN_MESSAGE } from '@/lib/github-repos'
import { safeSessionGetJson, safeSessionRemove, safeSessionSetJson } from '@/lib/client-storage'
import {
  getSubmissionRequirementCompletion,
} from '@/lib/assignment-submission-requirements'
import type {
  AssignmentSubmissionArtifact,
  AssignmentSubmissionRequirement,
  UserGitHubIdentity,
} from '@/types'

interface StudentAssignmentSubmissionChecklistProps {
  assignmentId: string
  studentId?: string | null
  requirements: AssignmentSubmissionRequirement[]
  artifacts: AssignmentSubmissionArtifact[]
  githubIdentity: UserGitHubIdentity | null
  disabled?: boolean
  readOnly?: boolean
  onArtifactsChange: (artifacts: AssignmentSubmissionArtifact[]) => void
  onError: (message: string) => void
}

export interface StudentAssignmentSubmissionChecklistHandle {
  savePendingArtifacts: () => Promise<AssignmentSubmissionArtifact[]>
}

type LinkDraft = { url: string; githubLogin: string | null }
type LinkEdit = LinkDraft & { editId: string }
type LinkSaveError = { message: string; field?: keyof LinkDraft }
type PendingLinkSave = { draft: LinkEdit; done: Promise<void> }
type LinkRecovery = { draft: LinkEdit; uncertain: boolean }

const LINK_AUTOSAVE_DELAY_MS = 650
// Same-tab reopens must wait for any request started by the previous editor.
const activeLinkSaves = new Map<string, PendingLinkSave>()

function updateLinkRecovery(key: string, id: string, next: LinkRecovery | null, editId?: string) {
  const recoveries = safeSessionGetJson<Record<string, LinkRecovery>>(key) ?? {}
  if (editId !== undefined && recoveries[id]?.draft.editId !== editId) return
  if (next) recoveries[id] = next
  else delete recoveries[id]
  if (Object.keys(recoveries).length) safeSessionSetJson(key, recoveries)
  else safeSessionRemove(key)
}

function StatusIcon({ item }: { item: ReturnType<typeof getSubmissionRequirementCompletion>['items'][number] }) {
  if (item.artifact?.validation_status === 'pending') {
    return <CircularProgress className="h-4 w-4 text-text-muted" />
  }
  if (item.isPresent && !item.isBlocking && item.artifact?.validation_status === 'valid') {
    return <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
  }
  if (item.isPresent && !item.isBlocking && !item.artifact?.validation_status) {
    return <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
  }
  return <AlertCircle className="h-4 w-4 text-warning" aria-hidden="true" />
}

function savedLink(artifact: AssignmentSubmissionArtifact | undefined): LinkDraft {
  const metadata = artifact?.metadata_json
  const githubLogin = artifact?.type !== 'repo_link' || metadata?.github_login_selection === 'repository_owner'
    ? null
    : metadata?.github_login_selection !== 'none' && typeof metadata?.github_login === 'string'
      ? metadata.github_login
      : ''
  return { url: artifact?.url ?? '', githubLogin }
}

function linkChanged(draft: LinkDraft, artifact: AssignmentSubmissionArtifact | undefined) {
  const saved = savedLink(artifact)
  const url = draft.url.trim()
  return url !== saved.url.trim() ||
    (Boolean(url) && (draft.githubLogin?.trim() ?? null) !== (saved.githubLogin?.trim() ?? null))
}

function linkDraftError(requirement: AssignmentSubmissionRequirement, draft: LinkDraft): LinkSaveError | null {
  const url = draft.url.trim()
  if (!url) return null
  try {
    const { protocol } = new URL(url)
    if (protocol !== 'https:' && protocol !== 'http:') return { field: 'url', message: 'Enter a public http or https URL.' }
  } catch {
    return { field: 'url', message: 'Enter a public http or https URL.' }
  }
  if (url.length > 2_048) return { field: 'url', message: 'Enter a URL of 2,048 characters or fewer.' }
  if (requirement.type === 'repo_link') {
    const repo = parseGitHubRepoReference(url)
    if (!repo) return { field: 'url', message: 'Repo link must point to a GitHub repository.' }
    if (!normalizeGitHubLogin(draft.githubLogin ?? repo.owner)) {
      return draft.githubLogin === null
        ? { field: 'url', message: 'Enter a valid GitHub repository URL.' }
        : { field: 'githubLogin', message: REQUIRED_REPOSITORY_GITHUB_LOGIN_MESSAGE }
    }
  }
  return null
}

export const StudentAssignmentSubmissionChecklist = forwardRef<StudentAssignmentSubmissionChecklistHandle, StudentAssignmentSubmissionChecklistProps>(function StudentAssignmentSubmissionChecklist({
  assignmentId,
  studentId,
  requirements,
  artifacts,
  githubIdentity,
  disabled: disableEdits = false,
  readOnly = false,
  onArtifactsChange,
  onError,
}, ref) {
  const disabled = disableEdits || readOnly
  const recoveryKey = studentId ? `assignment-link-edits:${studentId}:${assignmentId}` : null
  const [drafts, setDrafts] = useState<Record<string, LinkEdit>>({})
  const [savingLinks, setSavingLinks] = useState<Set<string>>(() => new Set())
  const [linkErrors, setLinkErrors] = useState<Record<string, LinkSaveError | null>>({})
  const [editingAccounts, setEditingAccounts] = useState<Set<string>>(() => new Set())
  const [uploadingImages, setUploadingImages] = useState<Set<string>>(() => new Set())
  const [failedImageRequirementIds, setFailedImageRequirementIds] = useState<Set<string>>(() => new Set())
  const draftsRef = useRef<Record<string, LinkEdit>>({})
  const uncertainLinksRef = useRef(new Set<string>())
  const latestArtifactsRef = useRef(artifacts)
  const mountedRef = useRef(false)
  const linkTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const pendingLinkSavesRef = useRef(new Map<string, PendingLinkSave>())
  const failedImageRequirementIdsRef = useRef(new Set<string>())
  const pendingImageUploadsRef = useRef(new Map<string, Promise<void>>())

  useEffect(() => {
    mountedRef.current = true
    const timers = linkTimersRef.current
    return () => {
      mountedRef.current = false
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [])

  useEffect(() => {
    latestArtifactsRef.current = artifacts
  }, [artifacts])

  useEffect(() => {
    if (!recoveryKey) return
    const recovered = safeSessionGetJson<Record<string, LinkRecovery>>(recoveryKey)
    if (!recovered) return
    const nextDrafts: Record<string, LinkEdit> = {}
    const nextErrors: Record<string, LinkSaveError> = {}
    for (const [id, entry] of Object.entries(recovered)) {
      const draft = entry?.draft
      if (!draft || typeof draft.editId !== 'string' || typeof draft.url !== 'string' ||
          (draft.githubLogin !== null && typeof draft.githubLogin !== 'string')) continue
      if (entry.uncertain) uncertainLinksRef.current.add(id)
      nextDrafts[id] = draft
      nextErrors[id] = { message: 'An unsaved link edit was restored.' }
    }
    draftsRef.current = nextDrafts
    setDrafts(nextDrafts)
    setLinkErrors(nextErrors)
  }, [recoveryKey])

  const completion = useMemo(
    () => getSubmissionRequirementCompletion(requirements, artifacts),
    [artifacts, requirements]
  )

  function publishArtifact(requirementId: string, artifact: AssignmentSubmissionArtifact | null) {
    const remaining = latestArtifactsRef.current.filter((item) => item.requirement_id !== requirementId)
    const next = artifact ? [...remaining, artifact] : remaining
    latestArtifactsRef.current = next
    onArtifactsChange(next)
  }

  function stopLinkTimer(requirementId: string) {
    clearTimeout(linkTimersRef.current.get(requirementId))
    linkTimersRef.current.delete(requirementId)
  }

  function updateDraft(requirement: AssignmentSubmissionRequirement, patch: Partial<LinkDraft>) {
    const id = requirement.id
    const artifact = latestArtifactsRef.current.find((item) => item.requirement_id === id)
    const draft = { ...savedLink(artifact), ...draftsRef.current[id], ...patch, editId: crypto.randomUUID() }
    draftsRef.current = { ...draftsRef.current, [id]: draft }
    if (recoveryKey) updateLinkRecovery(recoveryKey, id, { draft, uncertain: uncertainLinksRef.current.has(id) })
    setDrafts(draftsRef.current)
    setLinkErrors((current) => ({ ...current, [id]: null }))
    stopLinkTimer(id)
    linkTimersRef.current.set(id, setTimeout(() => autoSaveLink(requirement), LINK_AUTOSAVE_DELAY_MS))
  }

  function settleDraft(id: string, draft: LinkEdit) {
    if (recoveryKey) updateLinkRecovery(recoveryKey, id, null, draft.editId)
    if (!mountedRef.current || draftsRef.current[id]?.editId !== draft.editId) return
    const next = { ...draftsRef.current }
    delete next[id]
    draftsRef.current = next
    setDrafts(next)
    setLinkErrors((current) => ({ ...current, [id]: null }))
  }

  async function persistLink(
    requirement: AssignmentSubmissionRequirement,
    draft: LinkEdit,
    artifact: AssignmentSubmissionArtifact | undefined,
  ) {
    const id = requirement.id
    const url = draft.url.trim()
    const login = normalizeGitHubLogin(draft.githubLogin)
    const savedLogin = normalizeGitHubLogin(savedLink(artifact).githubLogin)
    const body = requirement.type === 'repo_link'
      ? { url, ...(draft.githubLogin === null
          ? { use_repository_owner: true }
          : { github_login: login, save_github_login: login?.toLowerCase() !== savedLogin?.toLowerCase() }) }
      : { url }
    const response = await fetch(`/api/assignment-docs/${assignmentId}/artifacts/${id}`, url ? {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    } : { method: 'DELETE' })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'Failed to save the link.')
    uncertainLinksRef.current.delete(id)
    if (mountedRef.current) publishArtifact(id, url ? data.artifact as AssignmentSubmissionArtifact : null)
    settleDraft(id, draft)
  }

  async function flushLink(requirement: AssignmentSubmissionRequirement, beforeSubmit = false) {
    const id = requirement.id
    const pendingSaves = recoveryKey ? activeLinkSaves : pendingLinkSavesRef.current
    const saveKey = recoveryKey ? `${recoveryKey}:${id}` : id
    stopLinkTimer(id)
    while (mountedRef.current) {
      if (!beforeSubmit && linkTimersRef.current.has(id)) return
      let pending = pendingSaves.get(saveKey)
      if (!pending) {
        const draft = draftsRef.current[id]
        const artifact = latestArtifactsRef.current.find((item) => item.requirement_id === id)
        if (!draft) return
        if (!uncertainLinksRef.current.has(id) && !linkChanged(draft, artifact)) {
          settleDraft(id, draft)
          return
        }
        const error = linkDraftError(requirement, draft)
        if (error) {
          setLinkErrors((current) => ({ ...current, [id]: error }))
          throw new Error(error.message)
        }

        setLinkErrors((current) => ({ ...current, [id]: null }))
        setSavingLinks((current) => new Set(current).add(id))
        // A lost HTTP response may follow a committed write. Replay the current
        // edit even when it matches the artifact that was last read.
        uncertainLinksRef.current.add(id)
        if (recoveryKey) updateLinkRecovery(recoveryKey, id, { draft, uncertain: true })
        const done = persistLink(requirement, draft, artifact).catch((error: unknown) => {
          if (mountedRef.current && draftsRef.current[id] === draft) {
            const message = error instanceof Error ? error.message : 'Failed to save the link.'
            setLinkErrors((current) => ({ ...current, [id]: { message } }))
          }
          throw error
        }).finally(() => {
          pendingSaves.delete(saveKey)
          if (!mountedRef.current) return
          setSavingLinks((current) => {
            const next = new Set(current)
            next.delete(id)
            return next
          })
        })
        pending = { draft, done }
        pendingSaves.set(saveKey, pending)
      }
      try {
        await pending.done
      } catch (error) {
        if (draftsRef.current[id]?.editId === pending.draft.editId) throw error
      }
    }
  }

  function autoSaveLink(requirement: AssignmentSubmissionRequirement) {
    void flushLink(requirement).catch(() => {
      // The attachment row shows its own save error.
    })
  }

  useImperativeHandle(ref, () => ({
    async savePendingArtifacts() {
      await Promise.all(pendingImageUploadsRef.current.values())
      if (!mountedRef.current) throw new Error('Attachment saving was interrupted.')
      if (failedImageRequirementIdsRef.current.size > 0) {
        throw new Error('Retry the failed image upload or choose to continue without it.')
      }
      await Promise.all(requirements
        .filter((requirement) => requirement.type !== 'image')
        .map((requirement) => flushLink(requirement, true)))
      if (!mountedRef.current) throw new Error('Attachment saving was interrupted.')
      return latestArtifactsRef.current
    },
  }))

  const canCollapse = completion.requiredCount > 0 &&
    completion.completedRequiredCount === completion.requiredCount &&
    completion.items.every(({ artifact }) => artifact?.validation_status === 'valid') &&
    !uploadingImages.size && !failedImageRequirementIds.size && !savingLinks.size &&
    !Object.keys(drafts).length && !Object.values(linkErrors).some(Boolean)

  const count = (
    <span className="flex items-center gap-1.5 text-xs font-normal text-text-muted">
      {canCollapse && <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-success" />}
      {completion.completedRequiredCount} of {completion.requiredCount} added
    </span>
  )

  if (requirements.length === 0) return null

  function uploadImageArtifact(requirement: AssignmentSubmissionRequirement, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    const input = event.target

    setUploadingImages(current => new Set(current).add(requirement.id))
    failedImageRequirementIdsRef.current.delete(requirement.id)
    setFailedImageRequirementIds((current) => {
      const next = new Set(current)
      next.delete(requirement.id)
      return next
    })
    onError('')

    const upload = (async () => {
      try {
        const formData = new FormData()
        formData.append('file', file)
        const response = await fetch(`/api/assignment-docs/${assignmentId}/artifacts/${requirement.id}`, {
          method: 'POST',
          body: formData,
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Failed to upload image')
        const nextArtifact = data.artifact as AssignmentSubmissionArtifact
        if (mountedRef.current) publishArtifact(requirement.id, nextArtifact)
      } catch (error) {
        if (mountedRef.current) {
          failedImageRequirementIdsRef.current.add(requirement.id)
          setFailedImageRequirementIds((current) => new Set(current).add(requirement.id))
          onError(error instanceof Error ? error.message : 'Failed to upload image')
        }
      } finally {
        input.value = ''
        if (mountedRef.current) {
          setUploadingImages(current => {
            const next = new Set(current)
            next.delete(requirement.id)
            return next
          })
        }
      }
    })()

    pendingImageUploadsRef.current.set(requirement.id, upload)
    void upload.finally(() => {
      if (pendingImageUploadsRef.current.get(requirement.id) === upload) {
        pendingImageUploadsRef.current.delete(requirement.id)
      }
    })
  }

  function dismissFailedImageUpload(requirementId: string) {
    failedImageRequirementIdsRef.current.delete(requirementId)
    setFailedImageRequirementIds((current) => {
      const next = new Set(current)
      next.delete(requirementId)
      return next
    })
    onError('')
  }

  return (
    <StudentAssignmentSection key={assignmentId} title="Turn in" summary={count} collapsible={canCollapse}>
      <div className="divide-y divide-border">
        {completion.items.map((item) => {
          const requirement = item.requirement
          const id = requirement.id
          const draft = (!readOnly ? drafts[id] : undefined) ?? savedLink(item.artifact ?? undefined)
          const isUploading = uploadingImages.has(id)
          const uploadFailed = failedImageRequirementIds.has(id)
          const uploadAction = uploadFailed ? 'Retry' : item.isPresent ? 'Replace' : 'Upload'
          const isRepoLink = requirement.type === 'repo_link'
          const linkError = readOnly ? null : linkErrors[id]
          const editingAccount = !readOnly && (editingAccounts.has(id) || linkError?.field === 'githubLogin')
          const hasLinkChanges = !readOnly && requirement.type !== 'image' &&
            (uncertainLinksRef.current.has(id) || linkChanged(draft, item.artifact ?? undefined))
          const repoOwner = isRepoLink ? parseGitHubRepoReference(draft.url)?.owner : undefined
          const account = draft.githubLogin ?? repoOwner

          return (
            <div key={requirement.id} className={requirement.type === 'image' ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-1.5' : 'grid gap-3 px-4 py-3 lg:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]'}>
              <div className="flex min-w-0 items-start gap-2">
                {requirement.type === 'image' && item.artifact?.url ? (
                  <span
                    className="h-11 w-11 shrink-0 rounded-md border border-border bg-surface-2 bg-contain bg-center bg-no-repeat"
                    style={{ backgroundImage: `url("${encodeURI(item.artifact.url)}")` }}
                  />
                ) : (
                  <span className="mt-0.5 text-text-muted">
                    <AssignmentRequirementIcon type={requirement.type} />
                  </span>
                )}
                <div className="min-w-0">
                  <span className="block break-words text-sm font-medium text-text-default">{requirement.label}</span>
                  {requirement.instructions ? (
                    <p className="mt-0.5 break-words text-xs text-text-muted">{requirement.instructions}</p>
                  ) : null}
                  <div className={requirement.type === 'image' && !item.isPresent && requirement.required && !readOnly && !uploadFailed ? 'sr-only' : 'mt-1 flex items-center gap-1.5 text-xs text-text-muted'}>
                    {uploadFailed ? (
                      <span className="text-danger">{item.isPresent ? 'Replacement failed' : 'Upload failed'}</span>
                    ) : !readOnly && savingLinks.has(id) ? (
                      <SaveStatus status="saving" />
                    ) : linkError ? (
                      <SaveStatus status="error" />
                    ) : hasLinkChanges ? (
                      <SaveStatus status="unsaved" />
                    ) : (
                      <>
                        <StatusIcon item={item} />
                        <span>{item.statusLabel}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {requirement.type === 'image' ? (
                <div className={uploadFailed ? 'col-span-full flex flex-wrap items-center gap-2' : 'flex items-center'}>
                  <label className="inline-flex rounded-control focus-within:ring-2 focus-within:ring-focus">
                    <input
                      type="file"
                      aria-label={`${uploadAction} ${requirement.label}`}
                      accept="image/png,image/jpeg,image/gif,image/webp"
                      className="sr-only"
                      disabled={disabled || isUploading}
                      onChange={(event) => uploadImageArtifact(requirement, event)}
                    />
                    <span className={buttonVariants({
                      variant: item.isPresent ? 'surface' : 'subtle',
                      size: 'sm',
                      className: item.isPresent ? 'min-h-11 cursor-pointer' : 'min-h-11 cursor-pointer !text-primary !border-transparent',
                    })}>
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      {isUploading ? 'Uploading...' : uploadAction}
                    </span>
                  </label>
                  {uploadFailed ? (
                    <Button
                      type="button"
                      variant="secondary" size="sm" className="min-h-11"
                      disabled={disabled || isUploading}
                      onClick={() => dismissFailedImageUpload(requirement.id)}
                    >
                      {item.isPresent ? 'Keep current image' : 'Continue without image'}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div
                  className="min-w-0 space-y-2"
                  onBlur={(event) => {
                    if (!disabled && !event.currentTarget.contains(event.relatedTarget)) autoSaveLink(requirement)
                  }}
                >
                  <FormField label={isRepoLink ? 'Repository URL' : 'URL'} error={linkError?.field === 'url' ? linkError.message : undefined}>
                    <Input
                      value={draft.url}
                      disabled={disabled}
                      placeholder={isRepoLink ? 'https://github.com/owner/repo' : 'https://example.com'}
                      onChange={(event) => updateDraft(requirement, { url: event.target.value })}
                    />
                  </FormField>
                  {isRepoLink && repoOwner ? (
                    editingAccount ? (
                      <>
                        <FormField label="GitHub username" error={linkError?.field === 'githubLogin' ? linkError.message : undefined}>
                          <Input
                            autoFocus
                            value={draft.githubLogin ?? repoOwner}
                            disabled={disabled}
                            placeholder={githubIdentity?.github_login ?? 'username'}
                            onChange={(event) => updateDraft(requirement, { githubLogin: event.target.value })}
                          />
                        </FormField>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          onClick={() => {
                            updateDraft(requirement, { githubLogin: null })
                            setEditingAccounts((current) => {
                              const next = new Set(current)
                              next.delete(id)
                              return next
                            })
                          }}
                        >
                          Use repository owner
                        </Button>
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center gap-x-2">
                        {account ? (
                          <p className="text-xs text-text-muted">Using GitHub account <strong>{account}</strong></p>
                        ) : null}
                        {!disabled ? (
                          <>
                            {!account ? (
                              <Button type="button" variant="ghost" size="sm" onClick={() => updateDraft(requirement, { githubLogin: null })}>
                                Use repository owner
                              </Button>
                            ) : null}
                            <Button type="button" variant="ghost" size="sm" onClick={() => setEditingAccounts((current) => new Set(current).add(id))}>
                              Change GitHub account
                            </Button>
                          </>
                        ) : null}
                      </div>
                    )
                  ) : null}
                  {linkError && !linkError.field ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <p role="alert" className="text-xs text-danger">{linkError.message}</p>
                      {!disabled ? (
                        <Button type="button" variant="ghost" size="sm" onClick={() => autoSaveLink(requirement)}>
                          Retry
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}

              {!hasLinkChanges && item.artifact?.validation_message ? (
                <p className="col-span-full text-xs text-warning">{item.artifact.validation_message}</p>
              ) : null}
            </div>
          )
        })}
      </div>
    </StudentAssignmentSection>
  )
})
