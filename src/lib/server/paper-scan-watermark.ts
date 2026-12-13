import { contoursToPath, extractGlyphContours, parseGlyfFont, shapeLatinMarksText, type FontData } from 'pdfnative'
import * as bundledNoto from 'pdfnative/fonts/noto-sans-data.js'

// Font outlines keep the rendering independent of the operating system and
// ensure the supplied label can never become SVG markup, CSS, or a resource URL.
const fontData = bundledNoto as unknown as FontData
const glyphFont = parseGlyfFont(Buffer.from(fontData.ttfBase64, 'base64'))
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const svgCommands = { m: 'M', l: 'L', c: 'C' } as const

function outline(text: string) {
  if (!glyphFont) throw new Error('The scan watermark font is unavailable.')
  let advance = 0
  const paths = shapeLatinMarksText(text, fontData).map(({ gid, dx, dy, isZeroAdvance }) => {
    const contours = extractGlyphContours(glyphFont, gid)
    const path = contoursToPath(contours, [1, 0, 0, -1, advance + dx, -dy])
    if (!isZeroAdvance) advance += fontData.widths[gid] ?? fontData.defaultWidth
    return path.replace(/^(.*) ([mlc])$|^h$/gm, (_match, coordinates: string, command: keyof typeof svgCommands | undefined) =>
      command ? `${svgCommands[command]}${coordinates}` : 'Z')
  })
  return { path: paths.join(' '), advance }
}

function displayLines(label: string) {
  const clean = label.normalize('NFC').replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, '').trim()
  // Keep the date and scoped reference intact even when a name needs truncating
  // or includes a script outside this bundled face's glyph coverage.
  const match = /^(.*) · (\d{4}-\d{2}-\d{2} · [A-F0-9]{8})$/u.exec(clean)
  const fullName = match?.[1] ?? clean
  const cappedName = fullName.slice(0, 256)
  const end = [...graphemes.segment(cappedName)][36]?.index ?? cappedName.length
  const shortName = cappedName.slice(0, end).trimEnd()
  const supported = Array.from(shortName).every(glyph => Boolean(fontData.cmap[glyph.codePointAt(0)!]))
  return {
    name: shortName && supported ? `${shortName}${end < fullName.length ? '…' : ''}` : 'Student',
    reference: match?.[2] ?? '',
  }
}

/** A repeated, centered two-line design. Only the rasterized paths are combined
 * with the user's page and delivered as a new JPEG. */
export function scanWatermark(width: number, height: number, label: string) {
  const { name, reference } = displayLines(label)
  const nameLine = outline(name)
  const refLine = outline(reference)
  const refSize = 0.86
  const shortEdge = Math.min(width, height)
  const advances = Math.max(nameLine.advance, refLine.advance * refSize)
  const scale = Math.min(shortEdge * 0.045 / fontData.metrics.unitsPerEm, shortEdge * 0.68 / advances)
  const tileWidth = Math.max(shortEdge * 0.52, advances * scale + shortEdge * 0.14)
  const tileHeight = shortEdge * 0.25
  const cx = tileWidth / 2
  const cy = tileHeight / 2
  const em = fontData.metrics.unitsPerEm * scale
  const stamp = (line: ReturnType<typeof outline>, size: number, baseline: number) =>
    `<path d="${line.path}" transform="translate(${cx - line.advance * size / 2} ${baseline}) scale(${size})"/>`

  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><pattern id="stamp" x="${(width - tileWidth) / 2}" y="${(height - tileHeight) / 2}" width="${tileWidth}" height="${tileHeight}"
      patternUnits="userSpaceOnUse" patternTransform="rotate(-27 ${width / 2} ${height / 2})">
      <g>
        ${stamp(nameLine, scale, cy - em * 0.12)}
        ${stamp(refLine, scale * refSize, cy + em * 0.86)}
      </g>
    </pattern></defs>
    <rect width="${width}" height="${height}" fill="url(#stamp)" opacity="0.21"/>
  </svg>`)
}
