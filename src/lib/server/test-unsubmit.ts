export function getPaperUnsubmitConflict(error: { code?: string; message?: string }): string | undefined {
  if (error.code === 'PT409' && error.message === 'paper_test_unsubmit_forbidden') {
    return 'This selection includes imported paper work. All attempts kept their submitted status and grades. Select only online attempts to unsubmit.'
  }
}
