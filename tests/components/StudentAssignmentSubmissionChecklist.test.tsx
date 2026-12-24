import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  StudentAssignmentSubmissionChecklist,
  type StudentAssignmentSubmissionChecklistHandle,
} from '@/components/StudentAssignmentSubmissionChecklist'
import type {
  AssignmentSubmissionArtifact,
  AssignmentSubmissionRequirement,
} from '@/types'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.sessionStorage.clear()
})

function requirement(
  overrides: Partial<AssignmentSubmissionRequirement>
): AssignmentSubmissionRequirement {
  return {
    id: overrides.id ?? 'req-link',
    assignment_id: 'assignment-1',
    type: overrides.type ?? 'link',
    label: overrides.label ?? 'CodeHS public view',
    instructions: overrides.instructions ?? '',
    required: overrides.required ?? true,
    position: overrides.position ?? 0,
    validation_policy_json: overrides.validation_policy_json ?? {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
  }
}

function artifact(
  overrides: Partial<AssignmentSubmissionArtifact>
): AssignmentSubmissionArtifact {
  return {
    id: overrides.id ?? 'artifact-1',
    assignment_doc_id: 'doc-1',
    requirement_id: overrides.requirement_id ?? 'req-link',
    student_id: 'student-1',
    type: overrides.type ?? 'link',
    url: overrides.url ?? (overrides.type === 'repo_link' ? 'https://github.com/team/project' : 'https://codehs.com/sandbox/example'),
    storage_path: overrides.storage_path ?? null,
    metadata_json: overrides.metadata_json ?? {},
    validation_status: overrides.validation_status ?? 'valid',
    validation_message: overrides.validation_message ?? null,
    validated_at: '2026-06-01T00:00:00.000Z',
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
  }
}

describe('StudentAssignmentSubmissionChecklist', () => {
  it('lets students fold and recheck saved work, and reveals items that need attention', () => {
    const props = {
      assignmentId: 'assignment-1', requirements: [requirement({})],
      githubIdentity: null, onArtifactsChange: vi.fn(), onError: vi.fn(),
    }
    const { rerender } = render(<StudentAssignmentSubmissionChecklist {...props} artifacts={[]} />)
    const header = () => screen.queryByRole('button', { name: /Turn in.*1 of 1 added/ })
    expect(header()).toBeNull()
    rerender(<StudentAssignmentSubmissionChecklist {...props} artifacts={[artifact({})]} />)
    expect(header()).toHaveAttribute('aria-expanded', 'true')
    const input = screen.getByLabelText('URL')
    fireEvent.click(header()!)
    expect(header()).toHaveAttribute('aria-expanded', 'false')
    expect(input).not.toBeVisible()
    fireEvent.click(header()!)
    expect(input).toBeVisible()
    fireEvent.click(header()!)
    rerender(<StudentAssignmentSubmissionChecklist {...props} artifacts={[artifact({ validation_status: 'warning' })]} />)
    expect(header()).toBeNull()
    expect(screen.getByText('Needs review')).toBeVisible()
    rerender(<StudentAssignmentSubmissionChecklist {...props} artifacts={[]} />)
    expect(screen.getByText('Missing')).toBeVisible()
  })

  it('keeps the checklist open until both overlapping image replacements finish', async () => {
    const images = ['north', 'south'].map(id => requirement({ id, type: 'image', label: id }))
    const saved = images.map(item => artifact({ requirement_id: item.id, type: 'image', storage_path: item.id }))
    const pending: Array<(response: Response) => void> = []
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => pending.push(resolve))))
    render(<StudentAssignmentSubmissionChecklist
      assignmentId="assignment-1" requirements={images} artifacts={saved} githubIdentity={null}
      onArtifactsChange={vi.fn()} onError={vi.fn()}
    />)
    const north = screen.getByLabelText('Replace north')
    const south = screen.getByLabelText('Replace south')
    for (const input of [north, south]) {
      fireEvent.change(input, { target: { files: [new File(['x'], 'test.png', { type: 'image/png' })] } })
    }
    await act(async () => pending[1](Response.json({ artifact: saved[1] })))
    expect(north).toBeDisabled()
    expect(south).toBeEnabled()
    expect(screen.queryByRole('button', { name: /Turn in/ })).toBeNull()
    await act(async () => pending[0](Response.json({ artifact: saved[0] })))
    expect(screen.getByRole('button', { name: /Turn in/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps a saved attachment available while validation is pending', () => {
    render(
      <StudentAssignmentSubmissionChecklist
        assignmentId="assignment-1"
        requirements={[requirement({})]}
        artifacts={[artifact({ validation_status: 'pending' })]}
        githubIdentity={null}
        onArtifactsChange={vi.fn()}
        onError={vi.fn()}
      />
    )

    const status = screen.getByText('Checking')
    expect(status).toBeInTheDocument()
    expect(status.parentElement?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByDisplayValue('https://codehs.com/sandbox/example')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('uses the teacher label and generic URL copy for link requirements', () => {
    render(
      <StudentAssignmentSubmissionChecklist
        assignmentId="assignment-1"
        requirements={[requirement({})]}
        artifacts={[artifact({
          metadata_json: { validation_level: 'format_only' },
        })]}
        githubIdentity={null}
        onArtifactsChange={vi.fn()}
        onError={vi.fn()}
      />
    )

    expect(screen.getByText('CodeHS public view')).toBeInTheDocument()
    expect(screen.getByLabelText('URL')).toBeInTheDocument()
    expect(screen.queryByLabelText('Public URL')).not.toBeInTheDocument()
    expect(screen.getByText('Saved')).toBeInTheDocument()
  })

  it('debounces link edits and saves the last URL without a button', async () => {
    vi.useFakeTimers()
    const nextArtifact = artifact({ url: 'https://codehs.com/sandbox/updated' })
    const fetchMock = vi.fn(async () => ({
      ok: true, json: async () => ({ artifact: nextArtifact }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const onArtifactsChange = vi.fn()
    render(<StudentAssignmentSubmissionChecklist
      assignmentId="assignment-1" requirements={[requirement({})]} artifacts={[artifact({})]}
      githubIdentity={null} onArtifactsChange={onArtifactsChange} onError={vi.fn()}
    />)
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    const url = screen.getByLabelText('URL')
    fireEvent.change(url, { target: { value: 'https://codehs.com/sandbox/up' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    fireEvent.change(url, { target: { value: nextArtifact.url } })
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1/artifacts/req-link',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ url: nextArtifact.url }) }),
    )
    expect(onArtifactsChange).toHaveBeenCalledWith([nextArtifact])
  })

  it('autosaves a manually corrected GitHub account, preserving the repository URL', async () => {
    const saved = artifact({ type: 'repo_link', metadata_json: { github_login: 'saved-user' } })
    const changed = { ...saved, metadata_json: { github_login: 'updated-user' } }
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ artifact: changed }) }))
    vi.stubGlobal('fetch', fetchMock)
    const onArtifactsChange = vi.fn()
    render(<StudentAssignmentSubmissionChecklist
      assignmentId="assignment-1" requirements={[requirement({ type: 'repo_link' })]}
      artifacts={[saved]} githubIdentity={null} onArtifactsChange={onArtifactsChange} onError={vi.fn()}
    />)
    expect(screen.getByText('saved-user')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change GitHub account' }))
    const account = screen.getByLabelText('GitHub username')
    fireEvent.change(account, { target: { value: 'updated-user' } })
    fireEvent.blur(account)
    await waitFor(() => expect(onArtifactsChange).toHaveBeenCalledWith([changed]))
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1/artifacts/req-link',
      expect.objectContaining({ body: JSON.stringify({ url: saved.url, github_login: 'updated-user', save_github_login: true }) }),
    )
  })

  it('keeps an explicit attachment account on a URL edit without changing the profile account', async () => {
    const url = 'https://github.com/team/new-repo'
    const saved = artifact({ type: 'repo_link', metadata_json: { github_login: 'team-account' } })
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ artifact: { ...saved, url } }) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<StudentAssignmentSubmissionChecklist
      assignmentId="assignment-1" requirements={[requirement({ type: 'repo_link' })]} artifacts={[saved]}
      githubIdentity={{ github_id: 1234, github_login: 'profile-account' }}
      onArtifactsChange={vi.fn()} onError={vi.fn()}
    />)
    const input = screen.getByLabelText('Repository URL')
    fireEvent.change(input, { target: { value: url } })
    fireEvent.blur(input)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1/artifacts/req-link',
      expect.objectContaining({ body: JSON.stringify({ url, github_login: 'team-account', save_github_login: false }) }),
    ))
  })

  it('shows policy warning results as needs review without removing the saved URL', () => {
    render(
      <StudentAssignmentSubmissionChecklist
        assignmentId="assignment-1"
        requirements={[requirement({})]}
        artifacts={[artifact({
          validation_status: 'warning',
          validation_message: 'This page may require login.',
          metadata_json: { validation_level: 'review' },
        })]}
        githubIdentity={null}
        onArtifactsChange={vi.fn()}
        onError={vi.fn()}
      />
    )

    expect(screen.getByText('Needs review')).toBeInTheDocument()
    expect(screen.getByText('This page may require login.')).toBeInTheDocument()
    expect(screen.getByDisplayValue('https://codehs.com/sandbox/example')).toBeInTheDocument()
  })

  it('saves pending URL edits before the parent checks for missing attachments', async () => {
    const nextArtifact = artifact({ url: 'https://example.com/final' })
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ artifact: nextArtifact }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    const onArtifactsChange = vi.fn()

    render(
      <StudentAssignmentSubmissionChecklist
        ref={ref}
        assignmentId="assignment-1"
        requirements={[requirement({})]}
        artifacts={[artifact({})]}
        githubIdentity={null}
        onArtifactsChange={onArtifactsChange}
        onError={vi.fn()}
      />
    )

    fireEvent.change(screen.getByLabelText('URL'), {
      target: { value: 'https://example.com/final' },
    })

    let savedArtifacts: AssignmentSubmissionArtifact[] = []
    await act(async () => {
      savedArtifacts = await ref.current!.savePendingArtifacts()
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1/artifacts/req-link',
      expect.objectContaining({ method: 'PUT' })
    )
    expect(savedArtifacts).toContainEqual(nextArtifact)
    await waitFor(() => expect(onArtifactsChange).toHaveBeenCalledWith(expect.arrayContaining([nextArtifact])))
  })

  it('does not send GitHub fields when saving a standard link', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true,
      json: async () => ({ artifact: artifact({ url: 'https://example.com/final' }) }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    render(
      <StudentAssignmentSubmissionChecklist
        assignmentId="assignment-1"
        requirements={[requirement({})]}
        artifacts={[]}
        githubIdentity={null}
        onArtifactsChange={vi.fn()}
        onError={vi.fn()}
      />
    )

    fireEvent.change(screen.getByLabelText('URL'), {
      target: { value: 'https://example.com/final' },
    })
    fireEvent.blur(screen.getByLabelText('URL'))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const request = fetchMock.mock.calls[0]?.[1]
    expect(JSON.parse(String(request?.body))).toEqual({
      url: 'https://example.com/final',
    })
  })

  it('blocks a failed image upload until the student explicitly continues without it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      json: async () => ({ error: 'Image upload failed' }),
    })))
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    const onError = vi.fn()

    render(
      <StudentAssignmentSubmissionChecklist
        ref={ref}
        assignmentId="assignment-1"
        requirements={[requirement({ id: 'req-image', type: 'image', label: 'Image' })]}
        artifacts={[]}
        githubIdentity={null}
        onArtifactsChange={vi.fn()}
        onError={onError}
      />
    )

    fireEvent.change(screen.getByLabelText('Upload Image'), {
      target: { files: [new File(['image'], 'work.png', { type: 'image/png' })] },
    })
    await waitFor(() => expect(onError).toHaveBeenCalledWith('Image upload failed'))

    expect(screen.getByText('Upload failed')).toBeVisible()
    await expect(ref.current!.savePendingArtifacts()).rejects.toThrow('Retry the failed image upload')
    expect(screen.getByRole('button', { name: 'Continue without image' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Continue without image' }))
    await expect(ref.current!.savePendingArtifacts()).resolves.toEqual([])
  })
  it('uses the repository owner by default even when a different profile account exists', async () => {
    const url = 'https://github.com/oscart11/finalproject'
    const saved = artifact({ type: 'repo_link', url, metadata_json: {
      github_login: 'oscart11', github_login_selection: 'repository_owner',
    } })
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ artifact: saved }) }))
    vi.stubGlobal('fetch', fetchMock)
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    render(<StudentAssignmentSubmissionChecklist
      ref={ref} assignmentId="assignment-1" requirements={[requirement({type: 'repo_link'})]}
      artifacts={[]} githubIdentity={{github_id: 1234, github_login: 'saved-account'}}
      onArtifactsChange={vi.fn()} onError={vi.fn()}
    />)
    fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: url } })
    expect(screen.getByText('oscart11')).toBeInTheDocument()
    expect(screen.queryByLabelText('GitHub username')).not.toBeInTheDocument()
    await act(async () => { await expect(ref.current!.savePendingArtifacts()).resolves.toEqual([saved]) })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/assignment-docs/assignment-1/artifacts/req-link',
      expect.objectContaining({ body: JSON.stringify({ url, use_repository_owner: true }) }),
    )
  })

  it.each([{}, {github_login: null}, {github_login: ''}, {github_login: 'saved-account', github_login_selection: 'none'}])(
    'keeps the missing account visible on a legacy attachment until the student chooses one: %j',
    async (metadata) => {
      const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
      const saved = artifact({type: 'repo_link', metadata_json: metadata})
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)
      render(<StudentAssignmentSubmissionChecklist
        ref={ref} assignmentId="assignment-1" requirements={[requirement({type: 'repo_link'})]}
        artifacts={[saved]} githubIdentity={null} onArtifactsChange={vi.fn()} onError={vi.fn()}
      />)
      expect(screen.getByText('Fix needed')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Use repository owner' })).toBeEnabled()
      await expect(ref.current!.savePendingArtifacts()).resolves.toEqual([saved])
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it('keeps an existing attachment while a manually entered account is blank', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    render(<StudentAssignmentSubmissionChecklist
      ref={ref} assignmentId="assignment-1" requirements={[requirement({ type: 'repo_link' })]}
      artifacts={[artifact({ type: 'repo_link', metadata_json: { github_login: 'saved-account' } })]}
      githubIdentity={null} onArtifactsChange={vi.fn()} onError={vi.fn()}
    />)
    fireEvent.click(screen.getByRole('button', { name: 'Change GitHub account' }))
    fireEvent.change(screen.getByLabelText('GitHub username'), { target: { value: '   ' } })
    await act(async () => {
      await expect(ref.current!.savePendingArtifacts()).rejects.toThrow('Enter a valid GitHub username for your repository.')
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid GitHub username')
    expect(screen.getByLabelText('GitHub username')).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('serializes edits to one link and flushes the latest value before submission', async () => {
    const old = artifact({ url: 'https://example.com/first' })
    const latest = artifact({ url: 'https://example.com/latest' })
    let finishFirstSave!: (response: { ok: boolean; json: () => Promise<{ artifact: AssignmentSubmissionArtifact }> }) => void
    const firstSave = new Promise<{ ok: boolean; json: () => Promise<{ artifact: AssignmentSubmissionArtifact }> }>(
      (resolve) => { finishFirstSave = resolve },
    )
    const fetchMock = vi.fn()
      .mockReturnValueOnce(firstSave)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ artifact: latest }) })
    vi.stubGlobal('fetch', fetchMock)
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    const onArtifactsChange = vi.fn()
    render(<StudentAssignmentSubmissionChecklist
      ref={ref} assignmentId="assignment-1" requirements={[requirement({})]} artifacts={[]}
      githubIdentity={null} onArtifactsChange={onArtifactsChange} onError={vi.fn()}
    />)
    const input = screen.getByLabelText('URL')
    fireEvent.change(input, { target: { value: old.url } })
    fireEvent.blur(input)
    fireEvent.change(input, { target: { value: latest.url } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => {
      const flushed = ref.current!.savePendingArtifacts()
      finishFirstSave({ ok: true, json: async () => ({ artifact: old }) })
      await expect(flushed).resolves.toEqual([latest])
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(onArtifactsChange).toHaveBeenLastCalledWith([latest])
  })

  it('restores the latest link when returning to an assignment before its first save resolves', async () => {
    const earlier = artifact({ url: 'https://example.com/earlier' })
    const latest = artifact({ url: 'https://example.com/latest' })
    let finishFirst!: () => void
    const first = new Promise((resolve) => {
      finishFirst = () => resolve({ ok: true, json: async () => ({ artifact: earlier }) })
    })
    const fetchMock = vi.fn().mockReturnValueOnce(first)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ artifact: latest }) })
    vi.stubGlobal('fetch', fetchMock)
    const initialPublish = vi.fn()
    const props = { assignmentId: 'assignment-1', studentId: 'student-1',
      requirements: [requirement({})], artifacts: [], githubIdentity: null, onError: vi.fn() }
    const mounted = render(<StudentAssignmentSubmissionChecklist {...props} onArtifactsChange={initialPublish} />)
    let input = screen.getByLabelText('URL')
    fireEvent.change(input, { target: { value: earlier.url } })
    fireEvent.blur(input)
    fireEvent.change(input, { target: { value: latest.url } })
    mounted.unmount()
    const unrelated = render(<StudentAssignmentSubmissionChecklist
      {...props} assignmentId="assignment-2" onArtifactsChange={vi.fn()}
    />)
    expect(screen.getByLabelText('URL')).toHaveValue('')
    unrelated.unmount()
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    render(<StudentAssignmentSubmissionChecklist {...props} ref={ref} onArtifactsChange={vi.fn()} />)
    input = screen.getByLabelText('URL')
    expect(input).toHaveValue(latest.url)
    expect(screen.getByText('An unsaved link edit was restored.')).toBeVisible()
    await act(async () => {
      const flushing = ref.current!.savePendingArtifacts()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      finishFirst()
      await expect(flushing).resolves.toEqual([latest])
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(initialPublish).not.toHaveBeenCalled()
  })

  it('displays the submitted attachment while preserving an unsaved edit for later', () => {
    const saved = artifact({ url: 'https://example.com/submitted' })
    const props = { assignmentId: 'assignment-1', studentId: 'student-1',
      requirements: [requirement({})], artifacts: [saved], githubIdentity: null,
      onArtifactsChange: vi.fn(), onError: vi.fn() }
    const editing = render(<StudentAssignmentSubmissionChecklist {...props} />)
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'https://example.com/unsaved' } })
    editing.unmount()

    const submitted = render(<StudentAssignmentSubmissionChecklist {...props} readOnly />)
    expect(screen.getByLabelText('URL')).toHaveValue(saved.url)
    expect(screen.getByLabelText('URL')).toBeDisabled()
    expect(screen.queryByText('An unsaved link edit was restored.')).not.toBeInTheDocument()

    submitted.rerender(<StudentAssignmentSubmissionChecklist {...props} />)
    expect(screen.getByLabelText('URL')).toHaveValue('https://example.com/unsaved')
    expect(screen.getByText('An unsaved link edit was restored.')).toBeVisible()
  })

  it.each(['revert', 'clear'])('reasserts the latest link on Submit after an earlier PUT loses its response: %s', async (action) => {
    const previous = artifact({ url: 'https://example.com/saved' })
    let failFirst!: () => void
    const first = new Promise((_resolve, reject) => {
      failFirst = () => reject(new Error('Response lost after the write'))
    })
    const fetchMock = vi.fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ artifact: previous }) })
    vi.stubGlobal('fetch', fetchMock)
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    render(<StudentAssignmentSubmissionChecklist
      ref={ref} assignmentId="assignment-1" requirements={[requirement({})]}
      artifacts={action === 'revert' ? [previous] : []}
      githubIdentity={null} onArtifactsChange={vi.fn()} onError={vi.fn()}
    />)
    const input = screen.getByLabelText('URL')
    fireEvent.change(input, { target: { value: 'https://example.com/superseded' } })
    fireEvent.blur(input)
    fireEvent.change(input, { target: { value: action === 'revert' ? previous.url : '' } })
    await act(async () => {
      const flushing = ref.current!.savePendingArtifacts()
      failFirst()
      await expect(flushing).resolves.toEqual(action === 'revert' ? [previous] : [])
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][1]).toMatchObject(action === 'revert'
      ? { method: 'PUT', body: JSON.stringify({ url: previous.url }) }
      : { method: 'DELETE' })
  })

  it('does not publish a save that resolves after the checklist unmounts', async () => {
    const saved = artifact({ url: 'https://example.com/old-assignment' })
    let finish!: () => void
    const fetchMock = vi.fn(() => new Promise((resolve) => {
      finish = () => resolve({ ok: true, json: async () => ({ artifact: saved }) })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const onArtifactsChange = vi.fn()
    const { unmount } = render(<StudentAssignmentSubmissionChecklist
      assignmentId="assignment-1" requirements={[requirement({})]} artifacts={[]}
      githubIdentity={null} onArtifactsChange={onArtifactsChange} onError={vi.fn()}
    />)
    const input = screen.getByLabelText('URL')
    fireEvent.change(input, { target: { value: saved.url } })
    fireEvent.blur(input)
    expect(fetchMock).toHaveBeenCalledOnce()
    unmount()
    await act(async () => { finish() })
    expect(onArtifactsChange).not.toHaveBeenCalled()
  })

  it('removes the saved attachment when its URL is cleared', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }))
    vi.stubGlobal('fetch', fetchMock)
    const onArtifactsChange = vi.fn()
    render(<StudentAssignmentSubmissionChecklist
      assignmentId="assignment-1" requirements={[requirement({})]} artifacts={[artifact({})]}
      githubIdentity={null} onArtifactsChange={onArtifactsChange} onError={vi.fn()}
    />)
    const input = screen.getByLabelText('URL')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    await waitFor(() => expect(onArtifactsChange).toHaveBeenCalledWith([]))
    expect(fetchMock).toHaveBeenCalledWith('/api/assignment-docs/assignment-1/artifacts/req-link', { method: 'DELETE' })
  })

  it('does not block missing-attachment confirmation for a completely empty repository row', async () => {
    const ref = createRef<StudentAssignmentSubmissionChecklistHandle>()
    render(<StudentAssignmentSubmissionChecklist ref={ref} assignmentId="assignment-1"
      requirements={[requirement({ type: 'repo_link' })]} artifacts={[]} githubIdentity={null}
      onArtifactsChange={vi.fn()} onError={vi.fn()} />)
    await expect(ref.current!.savePendingArtifacts()).resolves.toEqual([])
  })
})
