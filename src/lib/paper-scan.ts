/** The scan ordinal is the one-based position in the uploaded PDF. The printed
 * page number restarts for every copy of each immutable issued form. */
export interface PaperScanPageEvidence { ordinal: number; barcode: string | null; name: string | null }
export interface PaperScanForm { code: string; copies: number; pageCount: number }
export interface PaperScanStudent { id: string; name: string }
export const PAPER_SCAN_MAX_BYTES = 50 * 1024 * 1024
export const PAPER_SCAN_MAX_PAGES = 600
export const SAVED_WRITING_BATCH_LIMIT = 6
export type ScanDecision =
  | { kind: 'student'; form: string; booklet: number; studentId: string }
  | { kind: 'duplicate'; form: string; booklet: number; page: number; ordinal: number }
  | { kind: 'missing'; form: string; booklet: number; page: number }
  | { kind: 'locate'; ordinal: number; form: string; booklet: number; page: number }
  | { kind: 'exclude'; ordinal: number }
  | { kind: 'discardBooklet'; form: string; booklet: number }
export type ScanAction = ScanDecision | { kind: 'undo'; index: number }
export interface ScanBooklet {
  form: string
  booklet: number
  studentId: string | null
  needsStudent: boolean
  studentConflict: boolean
  names: string[]
  pages: { page: number; ordinals: number[]; selected: number | null; missingAccepted: boolean }[]
  ready: boolean
  imported: boolean
}
export interface ScanReview {
  decisions: ScanDecision[]
  id: string
  version: number
  pageCount: number
  booklets: ScanBooklet[]
  unassigned: { ordinal: number; barcode: string | null }[]
  readyCount: number
}
interface Batch {
  id: string
  version: number
  pages: PaperScanPageEvidence[]
  resolutions: ScanDecision[]
  importedBooklets?: { form: string; booklet: number; studentId: string }[]
}
interface Context { forms: PaperScanForm[]; roster: PaperScanStudent[] }

function location(barcode: string | null, forms: Map<string, PaperScanForm>) {
  const match = /^P1\|([\w-]{12})\|(\d{3})\|([1-9]\d{0,2})\|([1-9]\d{0,2})$/.exec(barcode || '')
  if (!match) return null
  const [, form, copy, page, count] = match
  const issued = forms.get(form)
  if (!issued || +copy < 1 || +copy > issued.copies || +count !== issued.pageCount || +page > +count) return null
  return { form, booklet: +copy, page: +page }
}

function normalizedName(name: string) {
  return name.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

export function buildPaperScanReview(batch: Batch, context: Context): ScanReview {
  const forms = new Map(context.forms.map(form => [form.code, form]))
  const assignments = new Map<number, Extract<ScanDecision, { kind: 'locate' | 'exclude' }>>()
  const students = new Map<string, string>()
  const selections = new Map<string, number>()
  const acceptedMissing = new Set<string>()
  const discardedBooklets = new Set<string>()
  for (const decision of batch.resolutions) {
    if (decision.kind === 'locate' || decision.kind === 'exclude') assignments.set(decision.ordinal, decision)
    else {
      const key = decision.form + '/' + decision.booklet
      if (decision.kind === 'discardBooklet') discardedBooklets.add(key)
      else if (decision.kind === 'student') students.set(key, decision.studentId)
      else if (decision.kind === 'duplicate') selections.set(key + '/' + decision.page, decision.ordinal)
      else acceptedMissing.add(key + '/' + decision.page)
    }
  }
  const imported = new Map(batch.importedBooklets?.map(item => [item.form + '/' + item.booklet, item.studentId]))
  const groups = new Map<string, ScanBooklet>()
  const unassigned: ScanReview['unassigned'] = []
  const byOrdinal = new Map(batch.pages.map(evidence => [evidence.ordinal, evidence]))
  for (const evidence of batch.pages) {
    const override = assignments.get(evidence.ordinal)
    if (override?.kind === 'exclude') continue
    const slot = override ?? location(evidence.barcode, forms)
    const form = slot && forms.get(slot.form)
    if (!slot || !form || slot.booklet < 1 || slot.booklet > form.copies || slot.page < 1 || slot.page > form.pageCount) {
      unassigned.push({ ordinal: evidence.ordinal, barcode: evidence.barcode })
      continue
    }
    const key = slot.form + '/' + slot.booklet
    if (discardedBooklets.has(key)) continue
    let group = groups.get(key)
    if (!group) {
      group = {
        form: slot.form, booklet: slot.booklet, studentId: null, needsStudent: true, studentConflict: false, ready: false, imported: imported.has(key), names: [],
        pages: Array.from({ length: form.pageCount }, (_, i) => ({ page: i + 1, ordinals: [], selected: null, missingAccepted: false }))
      }
      groups.set(key, group)
    }
    group.pages[slot.page - 1].ordinals.push(evidence.ordinal)
  }
  const claimed = new Map<string, number>()
  for (const [key, group] of groups) {
    const names = new Set<string>()
    for (const sheet of group.pages) {
      const slotKey = key + '/' + sheet.page
      const choice = selections.get(slotKey)
      sheet.selected = sheet.ordinals.length === 1 ? sheet.ordinals[0] :
        choice !== undefined && sheet.ordinals.includes(choice) ? choice : null
      sheet.missingAccepted = sheet.ordinals.length === 0 && acceptedMissing.has(slotKey)
      for (const ordinal of sheet.selected === null ? sheet.ordinals : [sheet.selected]) {
        const name = byOrdinal.get(ordinal)?.name?.trim()
        if (name) names.add(name)
      }
    }
    group.names = [...names]
    const normalized = new Set([...names].map(normalizedName))
    const onlyName = normalized.size === 1 ? [...normalized][0] : ''
    const submitted = imported.get(key)
    if (submitted) {
      group.studentId = submitted
      claimed.set(submitted, (claimed.get(submitted) ?? 0) + 1)
      continue
    }
    const explicit = students.get(key)
    const matches = explicit ? context.roster.filter(s => s.id === explicit)
      : onlyName.includes(' ') ? context.roster.filter(s => normalizedName(s.name) === onlyName) : []
    if (matches.length === 1) {
      group.studentId = matches[0].id
      claimed.set(matches[0].id, (claimed.get(matches[0].id) ?? 0) + 1)
    }
  }
  const booklets = [...groups.values()].sort((a, b) => a.form.localeCompare(b.form) || a.booklet - b.booklet)
  for (const group of booklets) {
    if (group.imported) {
      group.needsStudent = false
      group.ready = true
      continue
    }
    group.studentConflict = group.studentId !== null && (claimed.get(group.studentId) ?? 0) > 1
    group.needsStudent = group.studentId === null || group.studentConflict
    group.ready = !group.needsStudent && group.pages.every(sheet => sheet.selected !== null || sheet.missingAccepted)
  }
  return {
    id: batch.id, version: batch.version, decisions: batch.resolutions, pageCount: batch.pages.length, booklets, unassigned,
    readyCount: booklets.filter(group => group.ready && !group.imported).length
  }
}

/** A duplicate choice always points to one occurrence of that logical page in this upload. */
export function mayLocateUnassignedPage(barcode: string | null) {
  // A readable Phase 1 identity that failed issuance checks belongs to a
  // different form or carries impossible printed coordinates. Never relabel it.
  return !/^P1\|[\w-]{12}\|\d{3}\|[1-9]\d{0,2}\|[1-9]\d{0,2}$/.test(barcode ?? '')
}

export function canResolveScan(review: ScanReview, context: Context, decision: ScanDecision): boolean {
  if (decision.kind === 'locate' || decision.kind === 'exclude') {
    const page = review.unassigned.find(page => page.ordinal === decision.ordinal)
    if (!page) return false
    if (decision.kind === 'exclude') return true
    if (!mayLocateUnassignedPage(page.barcode)) return false
    return context.forms.some(form => form.code === decision.form && decision.booklet >= 1 &&
      decision.booklet <= form.copies && decision.page >= 1 && decision.page <= form.pageCount)
  }
  const group = review.booklets.find(item => item.form === decision.form && item.booklet === decision.booklet)
  if (!group || group.imported) return false
  if (decision.kind === 'discardBooklet') return group.studentConflict
  if (decision.kind === 'student') {
    return group.studentId !== decision.studentId &&
      context.roster.some(s => s.id === decision.studentId)
  }
  const sheet = group.pages.find(item => item.page === decision.page)
  if (!sheet || sheet.selected !== null || sheet.missingAccepted) return false
  return decision.kind === 'missing' ? !sheet.ordinals.length : sheet.ordinals.length > 1 && sheet.ordinals.includes(decision.ordinal)
}

export function canUndoScanDecision(review: ScanReview, index: number): boolean {
  const decision = review.decisions[index]
  if (!decision) return false
  return !review.booklets.some(booklet => booklet.imported && (
    ('form' in decision && booklet.form === decision.form && booklet.booklet === decision.booklet) ||
    ((decision.kind === 'locate' || decision.kind === 'exclude') && booklet.pages.some(page => page.selected === decision.ordinal))
  ))
}
