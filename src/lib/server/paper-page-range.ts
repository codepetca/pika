import { createHash } from 'node:crypto'
import { degrees, PDFDocument, PDFName } from 'pdf-lib'
import { dictGetName, dictGetNum, isDict, isName, type PdfReader, type PdfValue } from 'pdfnative'
import { ApiError } from '@/lib/api-error'
import { openPaperScanPdf } from '@/lib/paper-scan-pdf'
import { getVisiblePaperImage } from '@/lib/paper-scan-read'
import { paperPageRangeSchema, type PaperPageRange, type PaperPageIndex } from '@/lib/validations/paper-page-index'

type ImageSlice = Pick<PaperPageRange, 'offset' | 'length' | 'sha256'>

// pdfnative applies filters in an array without per-filter predictor steps.
// Only discard a parameter dictionary when its decoder would give exactly the
// same pixels as the defaults, including PDF LZW's default EarlyChange of 1.
function identityParameters(reader: PdfReader, filter: unknown, value: PdfValue) {
  const entry = reader.resolveValue(value)
  if (entry === null) return true
  if (!isDict(entry)) return false
  const lzw = filter === 'LZWDecode' || filter === 'LZW'
  if (filter !== 'FlateDecode' && !lzw) return entry.size === 0
  for (const [key, item] of entry) {
    if (key === 'Predictor' || (lzw && key === 'EarlyChange')) {
      if (reader.resolveValue(item) !== 1) return false
    } else if (!['Columns', 'Colors', 'BitsPerComponent'].includes(key)) return false
  }
  return true
}

function describePage(reader: PdfReader, ordinal: number, locate: (data: Uint8Array) => ImageSlice | null) {
  const visible = getVisiblePaperImage(reader, ordinal)
  if (!visible) return null
  const { image, turns } = visible
  const dict = image.dict
  if (['SMask', 'Mask', 'ImageMask'].some(key => dict.has(key))) return null
  const definition = dict.get('Filter')
  let filter: unknown = null
  if (isName(definition)) filter = definition.value
  else if (Array.isArray(definition) && definition.every(isName)) filter = definition.map(name => name.value)
  else if (definition !== undefined) return null

  const decodeEntry = dict.get('Decode')
  const decode = decodeEntry === undefined ? undefined : reader.resolveValue(decodeEntry)
  const color = dictGetName(dict, 'ColorSpace')
  let inverted = false
  if (decode !== undefined) {
    if (filter === 'DCTDecode' || color !== 'DeviceGray' || !Array.isArray(decode) || decode.length !== 2 ||
        !((decode[0] === 0 && decode[1] === 1) || (decode[0] === 1 && decode[1] === 0))) return null
    inverted = decode[0] === 1
  }

  const parmEntry = dict.get('DecodeParms')
  let predictor = null
  if (filter === 'DCTDecode' && parmEntry !== undefined) return null
  const parms = parmEntry === undefined ? undefined : reader.resolveValue(parmEntry)
  if (parms !== undefined && parms !== null) {
    if (Array.isArray(filter)) {
      const aligned = Array.isArray(parms) ? parms : [parms]
      if (aligned.length !== filter.length ||
          !aligned.every((param, i) => identityParameters(reader, filter[i], param))) return null
    } else {
      if (!isDict(parms) || filter !== 'FlateDecode') return null
      if (!identityParameters(reader, filter, parms)) {
        // Only direct PNG predictor dictionaries are interpreted by the original reader.
        if (parms !== parmEntry) return null
        const kind = dictGetNum(parms, 'Predictor')
        if (kind === undefined) return null
        predictor = {
          Predictor: kind,
          Columns: dictGetNum(parms, 'Columns') ?? 1,
          Colors: dictGetNum(parms, 'Colors') ?? 1,
          BitsPerComponent: dictGetNum(parms, 'BitsPerComponent') ?? 8,
        }
      }
    }
  }
  const slice = locate(image.data)
  if (!slice) return null
  const parsed = paperPageRangeSchema.safeParse({
    ...slice, turns, width: dictGetNum(dict, 'Width'), height: dictGetNum(dict, 'Height'),
    bits: dictGetNum(dict, 'BitsPerComponent'), color, filter, inverted, predictor,
  })
  return parsed.success ? parsed.data : null
}

/** Only index a packet whose whole-file hash has already been verified. Each
 * entry describes the single image proven to fill one visible original page. */
export function buildPaperPageIndex(bytes: Uint8Array): PaperPageIndex {
  const { reader, pageCount } = openPaperScanPdf(bytes)
  const slices = new WeakMap<Uint8Array, ImageSlice>()
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length)
  let cursor = 0
  function locate(data: Uint8Array) {
    const known = slices.get(data)
    if (known) return known
    if (!data.length || data.length > bytes.length) return null
    let offset = data.buffer === bytes.buffer ? data.byteOffset - bytes.byteOffset : -1
    if (offset < 0 || offset + data.length > bytes.length) {
      offset = source.indexOf(data, cursor)
      if (offset < 0 && cursor) offset = source.indexOf(data)
      if (offset < 0) return null
    }
    cursor = offset + data.length
    const slice = { offset, length: data.length, sha256: createHash('sha256').update(data).digest('hex') }
    slices.set(data, slice)
    return slice
  }
  const pages = Array.from({ length: pageCount }, (_, i) => {
    try { return describePage(reader, i + 1, locate) }
    catch { return null } // Unsupported pages remain in the batch for teacher review.
  })
  return { version: 1, sourceSize: bytes.length, pages }
}

/** Build a one-image input for the existing pixel decoder using only vetted
 * scalar parameters. These intermediate bytes never form a downloadable PDF. */
export async function openIndexedPaperImage(page: PaperPageRange, bytes: Uint8Array) {
  if (bytes.length !== page.length || createHash('sha256').update(bytes).digest('hex') !== page.sha256) {
    throw new ApiError(409, 'The stored scan no longer matches the confirmed booklet.')
  }
  const pdf = await PDFDocument.create()
  const ctx = pdf.context
  const sheet = pdf.addPage([page.width, page.height])
  const dictionary = {
    Type: 'XObject', Subtype: 'Image', Width: page.width, Height: page.height,
    ColorSpace: page.color, BitsPerComponent: page.bits,
    ...(page.filter ? { Filter: page.filter } : {}),
    ...(page.predictor ? { DecodeParms: page.predictor } : {}),
    ...(page.inverted ? { Decode: [1, 0] } : {}),
  }
  const ref = ctx.register(ctx.stream(bytes, dictionary))
  sheet.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { Scan: ref } }))
  sheet.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(`q ${page.width} 0 0 ${page.height} 0 0 cm /Scan Do Q`)))
  sheet.setRotation(degrees(page.turns * 90))
  return pdf.save({ useObjectStreams: false })
}
