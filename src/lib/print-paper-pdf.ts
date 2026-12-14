// Use the generated PDF in a top-level viewer. An embedded blob would require
// weakening the frame policy. Open synchronously inside the teacher's click.
export function printPaperPdf(url: string, finish: (error?: string) => void) {
  const fallback = 'Use Print in the PDF tab or download the PDF to print it.'
  if (navigator.pdfViewerEnabled === false) {
    finish('This browser cannot display PDFs. Download the PDF to print it.')
    return
  }

  let tab: Window | null
  try {
    tab = window.open(url, '_blank')
    if (!tab) {
      finish('Allow pop-ups for Pika or download the PDF to print it.')
      return
    }
    tab.opener = null
  } catch {
    finish(fallback)
    return
  }

  // The initial about:blank document can already be "complete". Only print
  // the requested PDF, and stop if the teacher navigates elsewhere.
  const deadline = Date.now() + 15_000
  const timer = window.setInterval(() => {
    try {
      if (tab.closed) return stop()
      if (Date.now() >= deadline) return stop(fallback)
      const doc = tab.document
      if (doc.URL === 'about:blank') return
      if (doc.URL !== url) return stop()
      if (doc.readyState !== 'complete') return
      if (doc.contentType !== 'application/pdf') return stop(fallback)
      window.clearInterval(timer)
      tab.print()
      finish()
    } catch {
      // Some native viewers isolate their window even for a same-origin PDF.
      stop(fallback)
    }
  }, 100)

  function stop(error?: string) {
    window.clearInterval(timer)
    finish(error)
  }
  return () => window.clearInterval(timer)
}
