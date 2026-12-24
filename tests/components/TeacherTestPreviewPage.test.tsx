import { renderWithTooltips as render } from '../helpers/renderWithTooltips'
import { startTransition, Suspense, useState } from 'react'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DialogPanel } from '@/ui'
import { TeacherTestPreviewPage } from '@/components/TeacherTestPreviewPage'
import { TEACHER_TESTS_UPDATED_EVENT } from '@/lib/events'

vi.mock('@/components/StudentTestForm', () => ({
  StudentTestForm: ({
    title,
    questions,
    testId,
  }: {
    title: React.ReactNode
    questions: Array<{ question_text?: string }>
    testId: string
  }) => (
    <><h2>{title}</h2><div data-testid="student-test-form">
      {testId}:{questions.map((question) => question.question_text).join('|')}
    </div></>
  ),
}))

vi.mock('@/components/TestTextDocumentViewer', () => ({
  TestTextDocumentViewer: ({ content }: { content: string }) => (
    <div data-testid="text-document-viewer">{content}</div>
  ),
}))

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function previewResponse({
  documents = [],
  question = 'Question',
  title = 'Test Preview',
}: {
  documents?: unknown[]
  question?: string
  title?: string
}) {
  return {
    ok: true,
    json: async () => ({
      test: {
        title,
        documents,
      },
      questions: [
        {
          id: 'question-1',
          question_text: question,
          question_type: 'multiple_choice',
          options: ['A', 'B'],
          position: 0,
        },
      ],
    }),
  }
}

const originalFullscreenElement = Object.getOwnPropertyDescriptor(
  document,
  'fullscreenElement',
)
const originalRequestFullscreen = Object.getOwnPropertyDescriptor(
  document.documentElement,
  'requestFullscreen',
)
const originalMoveTo = Object.getOwnPropertyDescriptor(window, 'moveTo')
const originalResizeTo = Object.getOwnPropertyDescriptor(window, 'resizeTo')
const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth')
const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
const originalScreen = Object.getOwnPropertyDescriptor(window, 'screen')

describe('TeacherTestPreviewPage', () => {
  let fullscreenElement: Element | null

  beforeEach(() => {
    fullscreenElement = document.documentElement
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn(async () => {
        fullscreenElement = document.documentElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }),
    })
    Object.defineProperty(window, 'moveTo', {
      configurable: true,
      value: vi.fn(),
    })
    Object.defineProperty(window, 'resizeTo', {
      configurable: true,
      value: vi.fn(),
    })
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.style.overflow = ''

    if (originalFullscreenElement) {
      Object.defineProperty(document, 'fullscreenElement', originalFullscreenElement)
    } else {
      delete (document as Document & { fullscreenElement?: Element | null })
        .fullscreenElement
    }

    if (originalRequestFullscreen) {
      Object.defineProperty(
        document.documentElement,
        'requestFullscreen',
        originalRequestFullscreen,
      )
    } else {
      delete (
        document.documentElement as HTMLElement & {
          requestFullscreen?: () => Promise<void>
        }
      ).requestFullscreen
    }

    if (originalMoveTo) {
      Object.defineProperty(window, 'moveTo', originalMoveTo)
    } else {
      delete (window as Window & { moveTo?: Window['moveTo'] }).moveTo
    }
    if (originalResizeTo) {
      Object.defineProperty(window, 'resizeTo', originalResizeTo)
    } else {
      delete (window as Window & { resizeTo?: Window['resizeTo'] }).resizeTo
    }
    if (originalInnerWidth) {
      Object.defineProperty(window, 'innerWidth', originalInnerWidth)
    }
    if (originalInnerHeight) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeight)
    }
    if (originalScreen) {
      Object.defineProperty(window, 'screen', originalScreen)
    } else {
      delete (window as Window & { screen?: Window['screen'] }).screen
    }
  })

  it('keeps maximize and close usable while the preview request is pending', async () => {
    fullscreenElement = null
    const pending = deferred<ReturnType<typeof previewResponse>>()
    vi.mocked(fetch).mockReturnValue(pending.promise as ReturnType<typeof fetch>)
    const onClose = vi.fn()

    render(<TeacherTestPreviewPage classroomId="classroom-1" testId="test-1" embedded onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: 'Maximize Window' }))
    await waitFor(() => expect(document.documentElement.requestFullscreen).toHaveBeenCalledOnce())
    expect(screen.getByRole('status')).toHaveTextContent('Loading preview')
    const cornerClose = screen.getByRole('button', { name: 'Close Preview' })
    expect(screen.getAllByRole('button', { name: 'Close Preview' })).toHaveLength(1)
    expect(cornerClose.closest('[data-dialog-close]')).toHaveClass('right-3', 'top-3')
    fireEvent.click(cornerClose)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('owns focus above an open editor and restores the editor on close', async () => {
    fullscreenElement = null
    vi.mocked(fetch).mockResolvedValue(previewResponse({}) as Awaited<ReturnType<typeof fetch>>)
    const editorClosed = vi.fn()
    function EditorWithPreview() {
      const [previewOpen, setPreviewOpen] = useState(false)
      return <>
        <DialogPanel isOpen onClose={editorClosed} ariaLabelledBy="editor-title">
          <h2 id="editor-title">Edit test</h2>
          <button onClick={() => setPreviewOpen(true)}>Preview test</button>
        </DialogPanel>
        {previewOpen && <TeacherTestPreviewPage classroomId="classroom-1" testId="test-1" embedded onClose={() => setPreviewOpen(false)} />}
      </>
    }
    render(<EditorWithPreview />)
    const opener = screen.getByRole('button', { name: 'Preview test' })
    opener.focus()
    fireEvent.click(opener)

    const maximize = await screen.findByRole('button', { name: 'Maximize Window' })
    expect(screen.queryByRole('dialog', { name: 'Edit test' })).not.toBeInTheDocument()
    fireEvent.click(maximize)
    await waitFor(() => expect(document.documentElement.requestFullscreen).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByRole('button', { name: 'Close Preview' }))
    expect(screen.getByRole('dialog', { name: 'Edit test' })).toBeInTheDocument()
    expect(opener).toHaveFocus()
    expect(editorClosed).not.toHaveBeenCalled()
    fireEvent.click(opener)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Teacher test preview' })).not.toBeInTheDocument()
    expect(editorClosed).not.toHaveBeenCalled()
    expect(opener).toHaveFocus()
  })

  it('does not let an older test request repaint a newly selected preview', async () => {
    const testA = deferred<ReturnType<typeof previewResponse>>()
    const testB = deferred<ReturnType<typeof previewResponse>>()
    const fetchMock = vi.mocked(fetch)
      .mockReturnValueOnce(testA.promise as ReturnType<typeof fetch>)
      .mockReturnValueOnce(testB.promise as ReturnType<typeof fetch>)

    const { rerender } = render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-a"
        embedded
      />,
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-a', {
        cache: 'no-store',
      })
    })

    rerender(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-b"
        embedded
      />,
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-b', {
        cache: 'no-store',
      })
    })

    await act(async () => {
      testB.resolve(previewResponse({ title: 'Test B', question: 'Question B' }))
      await testB.promise
    })

    expect(await screen.findByRole('heading', { name: 'Test B' })).toBeInTheDocument()
    expect(screen.getByTestId('student-test-form')).toHaveTextContent(
      'test-b:Question B',
    )

    await act(async () => {
      testA.resolve(previewResponse({ title: 'Test A', question: 'Question A' }))
      await testA.promise
    })

    expect(screen.getByRole('heading', { name: 'Test B' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Test A' })).not.toBeInTheDocument()
    expect(screen.getByTestId('student-test-form')).toHaveTextContent(
      'test-b:Question B',
    )
  })

  it('keeps a refreshed preview when an older same-test request resolves later', async () => {
    const initialRequest = deferred<ReturnType<typeof previewResponse>>()
    const refreshedRequest = deferred<ReturnType<typeof previewResponse>>()
    const fetchMock = vi.mocked(fetch)
      .mockReturnValueOnce(initialRequest.promise as ReturnType<typeof fetch>)
      .mockReturnValueOnce(refreshedRequest.promise as ReturnType<typeof fetch>)

    render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-1"
        embedded
        listenForUpdates
      />,
    )

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    window.dispatchEvent(
      new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, {
        detail: { classroomId: 'classroom-1' },
      }),
    )

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

    await act(async () => {
      refreshedRequest.resolve(
        previewResponse({
          title: 'Refreshed Test',
          question: 'Current question',
        }),
      )
      await refreshedRequest.promise
    })

    expect(await screen.findByRole('heading', { name: 'Refreshed Test' })).toBeVisible()
    expect(screen.getByTestId('student-test-form')).toHaveTextContent(
      'test-1:Current question',
    )

    await act(async () => {
      initialRequest.resolve(
        previewResponse({
          title: 'Stale Test',
          question: 'Stale question',
        }),
      )
      await initialRequest.promise
    })

    expect(screen.getByRole('heading', { name: 'Refreshed Test' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Stale Test' })).not.toBeInTheDocument()
    expect(screen.getByTestId('student-test-form')).toHaveTextContent(
      'test-1:Current question',
    )
  })

  it('keeps the committed preview request valid when another render is suspended', async () => {
    const testA = deferred<ReturnType<typeof previewResponse>>()
    const suspended = new Promise<void>(() => {})
    const fetchMock = vi.mocked(fetch).mockReturnValue(
      testA.promise as ReturnType<typeof fetch>,
    )

    function SuspendRender() {
      throw suspended
    }

    function PreviewHarness({
      suspend,
      testId,
    }: {
      suspend: boolean
      testId: string
    }) {
      return (
        <Suspense fallback={<div>Suspended preview</div>}>
          <TeacherTestPreviewPage
            classroomId="classroom-1"
            testId={testId}
            embedded
          />
          {suspend ? <SuspendRender /> : null}
        </Suspense>
      )
    }

    const { rerender } = render(
      <PreviewHarness testId="test-a" suspend={false} />,
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-a', {
        cache: 'no-store',
      })
    })

    act(() => {
      startTransition(() => {
        rerender(<PreviewHarness testId="test-b" suspend />)
      })
    })

    await act(async () => {
      testA.resolve(previewResponse({ title: 'Test A', question: 'Question A' }))
      await testA.promise
    })

    expect(await screen.findByRole('heading', { name: 'Test A' })).toBeInTheDocument()
    expect(screen.queryByText('Suspended preview')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/teacher/tests/test-b', {
      cache: 'no-store',
    })
  })

  it('does not sync the previous test documents under a new test owner', async () => {
    const testB = deferred<ReturnType<typeof previewResponse>>()
    const testASync = deferred<ReturnType<typeof previewResponse>>()
    const fetchMock = vi.mocked(fetch).mockImplementation((input, init) => {
      const url = String(input)
      if (url === '/api/teacher/tests/test-a') {
        return Promise.resolve(previewResponse({
          title: 'Test A',
          documents: [{
            id: 'document-a',
            title: 'Test A reference',
            source: 'link',
            url: 'https://example.com/test-a',
          }],
        })) as ReturnType<typeof fetch>
      }
      if (url === '/api/teacher/tests/test-a/documents/document-a/sync') {
        return testASync.promise as ReturnType<typeof fetch>
      }
      if (url === '/api/teacher/tests/test-b') {
        return testB.promise as ReturnType<typeof fetch>
      }
      return Promise.reject(new Error(`Unexpected preview request: ${url}`))
    })

    const { rerender } = render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-a"
        embedded
      />,
    )

    expect(await screen.findByRole('heading', { name: 'Test A' })).toBeInTheDocument()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/teacher/tests/test-a/documents/document-a/sync',
        { method: 'POST' },
      )
    })

    rerender(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-b"
        embedded
      />,
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/teacher/tests/test-b', {
        cache: 'no-store',
      })
    })
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/teacher/tests/test-b/documents/document-a/sync',
      { method: 'POST' },
    )

    await act(async () => {
      testB.resolve(previewResponse({ title: 'Test B', question: 'Question B' }))
      testASync.resolve(previewResponse({ title: 'Test A' }))
      await Promise.all([testB.promise, testASync.promise])
    })

    expect(await screen.findByRole('heading', { name: 'Test B' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/teacher/tests/test-b/documents/document-a/sync',
      { method: 'POST' },
    )
  })

  it('moves focus into a document and restores it to the trigger on return', async () => {
    vi.mocked(fetch).mockResolvedValue(
      previewResponse({
        documents: [
          {
            id: 'document-1',
            title: 'Reference sheet',
            source: 'text',
            content: 'Reference content',
          },
        ],
      }) as Awaited<ReturnType<typeof fetch>>,
    )

    render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-1"
        embedded
      />,
    )

    const documentButton = await screen.findByRole('button', {
      name: 'Reference sheet',
    })
    fireEvent.click(documentButton)

    const backButton = screen.getByRole('button', {
      name: 'Back to documents list',
    })
    await waitFor(() => {
      expect(backButton).toHaveFocus()
    })
    expect(screen.getByRole('heading', { name: 'Reference sheet' })).toBeInTheDocument()
    expect(screen.getByRole('separator', {
      name: 'Resize documents and questions panes',
    })).toHaveAttribute('aria-valuenow', '30')
    expect(screen.getByTestId('text-document-viewer')).toHaveTextContent(
      'Reference content',
    )

    fireEvent.click(backButton)

    await waitFor(() => {
      expect(documentButton).toHaveFocus()
    })
  })

  it.each([{ extension: 'png', image: true, restored: true }, { extension: 'jpeg', image: true, restored: true }, { extension: 'png', image: true, copied: true }, { extension: 'jpeg', image: true, copied: true }, { extension: 'pdf', image: false }, { extension: 'png', image: true }, { extension: 'jpeg', image: true }, { extension: 'png', image: false }, { extension: 'jpeg', image: false }])('opens uploaded $extension (image=$image) through the authenticated teacher route', async ({ extension, image, copied = false, restored = false }) => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.mocked(fetch).mockResolvedValue(
      previewResponse({
        documents: [
          {
            id: 'doc-upload',
            title: 'Teacher reference PDF',
            source: 'upload',
            storage_bucket: 'test-documents',
            storage_path: restored ? `restores/classroom/operation/images/reference.${extension}` : copied ? `managed-copies/operation/images/reference.${extension}` : `classrooms/classroom-1/tests/test-1/documents/doc-upload/${image ? 'images/' : ''}reference.${extension}`,
            upload_content_type: extension === 'pdf' ? 'application/pdf' : undefined,
          },
          {
            id: 'doc-text',
            title: 'Teacher text reference',
            source: 'upload',
            storage_bucket: 'test-documents',
            storage_path: 'classroom-1/tests/test-1/doc-text/reference.pdf',
            upload_content_type: 'text/plain',
          },
        ],
      }) as Awaited<ReturnType<typeof fetch>>,
    )

    render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-1"
        embedded
      />,
    )

    fireEvent.click(await screen.findByRole('button', {
      name: 'Teacher reference PDF',
    }))

    expect(image ? screen.getByAltText('Teacher reference PDF') : screen.getByTitle('Teacher reference PDF')).toHaveAttribute(
      'src',
      '/api/teacher/tests/test-1/documents/doc-upload/file',
    )
    if (extension === 'pdf') {
      expect(screen.getByTitle('Teacher reference PDF')).not.toHaveAttribute('sandbox')
    } else if (!image) {
      expect(screen.getByTitle('Teacher reference PDF')).toHaveAttribute('sandbox')
    }
    expect(screen.getByTitle('Teacher text reference')).toHaveAttribute(
      'sandbox',
      'allow-same-origin allow-scripts allow-forms',
    )
  })

  it('refreshes an open same-id document and closes it when the document is removed', async () => {
    const fetchMock = vi.mocked(fetch)
      .mockResolvedValueOnce(previewResponse({
        documents: [{
          id: 'document-1',
          title: 'Reference sheet',
          source: 'text',
          content: 'Original content',
        }],
      }) as Awaited<ReturnType<typeof fetch>>)
      .mockResolvedValueOnce(previewResponse({
        documents: [{
          id: 'document-1',
          title: 'Updated reference',
          source: 'text',
          content: 'Updated content',
        }],
      }) as Awaited<ReturnType<typeof fetch>>)
      .mockResolvedValueOnce(previewResponse({
        documents: [],
      }) as Awaited<ReturnType<typeof fetch>>)

    render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-1"
        embedded
        listenForUpdates
      />,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Reference sheet' }))
    expect(screen.getByTestId('text-document-viewer')).toHaveTextContent(
      'Original content',
    )

    window.dispatchEvent(new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, {
      detail: { classroomId: 'classroom-1' },
    }))

    expect(await screen.findByText('Updated reference')).toBeInTheDocument()
    expect(screen.getByTestId('text-document-viewer')).toHaveTextContent(
      'Updated content',
    )
    // Focus lands a commit later than the refreshed text: the allowedDocs effect
    // calls setActiveDoc, and only the resulting re-render runs the effect that
    // focuses the back button. Asserting synchronously here raced under load.
    await waitFor(() => {
      expect(screen.getByRole('button', {
        name: 'Back to documents list',
      })).toHaveFocus()
    })

    window.dispatchEvent(new CustomEvent(TEACHER_TESTS_UPDATED_EVENT, {
      detail: { classroomId: 'classroom-1' },
    }))

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Test documents' })).not.toBeInTheDocument())
    expect(screen.queryByTestId('text-document-viewer')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('renders a framed preview region and delegates embedded close', async () => {
    vi.mocked(fetch).mockResolvedValue(
      previewResponse({ title: 'Framed Test' }) as Awaited<ReturnType<typeof fetch>>,
    )
    const onClose = vi.fn()

    render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-1"
        embedded
        onClose={onClose}
      />,
    )

    expect(
      await screen.findByRole('region', { name: 'Teacher test preview' }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Close Preview' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('renders every unsaved draft question without requesting saved test data', async () => {
    render(
      <TeacherTestPreviewPage
        classroomId="pattern-lab"
        testId="prototype-test"
        embedded
        draftPreview={{
          title: 'Draft wetland test',
          questions: [
            { id: 'question-1', test_id: 'prototype-test', question_text: 'Wetland MC', question_type: 'multiple_choice', options: ['A', 'B'], position: 0, created_at: '', updated_at: '' },
            { id: 'question-2', test_id: 'prototype-test', question_text: 'Wetland open', question_type: 'open_response', options: [], position: 1, created_at: '', updated_at: '' },
          ],
          documents: [{ id: 'reference-1', title: 'Reference notes', source: 'text', content: 'Wetland notes' }],
        }}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Draft wetland test' })).toBeVisible()
    expect(screen.getByTestId('student-test-form')).toHaveTextContent('Wetland MC|Wetland open')
    expect(screen.getByRole('button', { name: 'Reference notes' })).toBeVisible()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps preview content locked when fullscreen and window resize are blocked', async () => {
    fullscreenElement = null
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new Error('Fullscreen blocked')),
    })
    Object.defineProperty(window, 'screen', {
      configurable: true,
      value: { availWidth: 1000, availHeight: 900 },
    })
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 500,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 600,
    })
    vi.mocked(fetch).mockResolvedValue(
      previewResponse({ title: 'Locked Test' }) as Awaited<ReturnType<typeof fetch>>,
    )

    render(
      <TeacherTestPreviewPage
        classroomId="classroom-1"
        testId="test-1"
      />,
    )

    const maximizeButton = await screen.findByRole('button', {
      name: 'Maximize Window',
    })
    fireEvent.click(maximizeButton)

    await waitFor(() => {
      expect(document.documentElement.requestFullscreen).toHaveBeenCalled()
      expect(screen.getByTestId('preview-content-obscurer')).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: 'Locked Test' })).not.toBeInTheDocument()

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 980,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 850,
    })
    fireEvent(window, new Event('resize'))

    expect(
      await screen.findByRole('heading', { name: 'Locked Test' }),
    ).toBeInTheDocument()

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 500,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 600,
    })
    fireEvent(window, new Event('resize'))

    await waitFor(() => {
      expect(screen.getByTestId('preview-content-obscurer')).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: 'Locked Test' })).not.toBeInTheDocument()
  })
})
