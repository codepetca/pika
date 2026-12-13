import { NextResponse } from 'next/server'

export function paperScanPdfResponse(pdf: Uint8Array) {
  return new NextResponse(Uint8Array.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="answer-booklet.pdf"',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
