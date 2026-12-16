'use client'

import { useCallback, useRef, useState } from 'react'
import { ConfirmDialog } from '@/ui'

export function useClassworkSaveConflict() {
  const conflict = useRef(false)
  const [confirming, setConfirming] = useState(false)
  const confirmIfConflicted = useCallback(() => {
    if (conflict.current) setConfirming(true)
    return conflict.current
  }, [])
  const resetConflict = useCallback(() => {
    conflict.current = false
    setConfirming(false)
  }, [])
  return { conflict, confirmIfConflicted, resetConflict, confirming, setConfirming }
}

export function ClassworkConflictDialog({ open, onCancel, onDiscard }: {
  open: boolean
  onCancel: () => void
  onDiscard: () => void
}) {
  return (
    <ConfirmDialog
      isOpen={open}
      title="Discard unsaved changes?"
      description="Your changes couldn’t be saved. Copy anything you want to keep before closing. The saved version will stay unchanged."
      confirmLabel="Discard and close"
      confirmVariant="danger"
      cancelLabel="Go back"
      onCancel={onCancel}
      onConfirm={onDiscard}
    />
  )
}
