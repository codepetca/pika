import { describe, expect, it, vi } from 'vitest'
import qrcode from 'qrcode-generator'
import { PDFDocument } from 'pdf-lib'
import { PaperPageCodeConflict, buildPaperPageIndex, observeIndexedPaperPage, scanImageProcessor, validateIndexedPaperPages } from '@/lib/server/paper-submission-pdf'
import { recoverSelectedPageQr } from '@/lib/server/paper-selected-page-qr'
import { cropPaperWriting, readWritingCrops } from '@/lib/server/paper-writing-crops'

// One Letter point per pixel keeps the repeated real decoder passes small
// under coverage. The guide cases below still use 144 dpi.
const width = 612, height = 792
const code = '13675425157064608595156001001003'
const expected = 'P1|xz7FOxz6SjzU|001|1|3'
const region = { page: 1, x: 45, y: 388, width: 522, height: 234, firstLine: 1, lineCount: 9 }
function ruled(scale = 1) {
  const width = 612 * scale, height = 792 * scale
  const data = new Uint8Array(width * height).fill(255)
  for (let y = 196 * scale; y <= 404 * scale; y += 26 * scale) data.fill(166, y * width + 45 * scale, y * width + 567 * scale)
  return data
}

// A low-contrast first-generation QR softened by a 3x3 box blur. At this
// alignment the standard decoder misses it entirely.
function faintQr(data: Uint8Array, x = 530, y = 32, large = false) {
  const qr = qrcode(1, 'M')
  qr.addData(code, 'Numeric')
  qr.make()
  const pitch = large ? 2.9 : 1.5
  const blur = large ? 1 : 0.25
  const end = Math.ceil(21 * pitch) + 2
  for (let j = -2; j < end; j++) for (let i = -2; i < end; i++) {
    let dark = 0
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
      const col = Math.floor((i + u * blur) / pitch), row = Math.floor((j + v * blur) / pitch)
      if (row >= 0 && row < 21 && col >= 0 && col < 21 && qr.isDark(row, col)) dark++
    }
    data[(y + j) * width + x + i] = 255 - Math.round(115 * dark / 9)
  }
}

async function indexed(data: Uint8Array) {
  const doc = await PDFDocument.create()
  const png = await scanImageProcessor()(data, { raw: { width, height, channels: 1 } }).greyscale().png().toBuffer()
  const image = await doc.embedPng(png)
  doc.addPage([612, 792]).drawImage(image, { width: 612, height: 792 })
  const bytes = await doc.save()
  const page = buildPaperPageIndex(bytes).pages[0]!
  const read = (retryMissingQr: boolean, barcode = expected) => observeIndexedPaperPage(
    page, p => Promise.resolve(bytes.subarray(p.offset, p.offset + p.length)), barcode, { retryMissingQr },
  )
  const validate = (barcode = expected) => validateIndexedPaperPages(
    [page], p => Promise.resolve(bytes.subarray(p.offset, p.offset + p.length)), [barcode],
  )
  return { read, validate, bytes, page }
}

describe('selected page QR recovery', () => {
  it('downloads one verified range for neighboring crops and reads it again in another request', { timeout: 15000 }, async () => {
    const data = ruled()
    faintQr(data)
    const { bytes, page } = await indexed(data)
    const rpc = vi.fn().mockResolvedValue({ data: { size: bytes.length, pages: [page] } })
    const bucket = { createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://storage.invalid/scan' } })) }
    const access = { testId: 'test', actorId: 'actor', actorMode: 'existing' as const,
      supabase: { rpc, storage: { from: () => bucket } } as never }
    const batch = { storagePath: 'synthetic', sha256: 'a'.repeat(64) } as Parameters<typeof readWritingCrops>[1]
    const booklet = { form: 'xz7FOxz6SjzU', booklet: 1, pages: [1, 2, 3].map(n => ({ page: n, selected: n })) } as Parameters<typeof readWritingCrops>[2]
    const range = vi.fn(async () => new Response(bytes.slice(page.offset, page.offset + page.length), {
      status: 206, headers: { 'content-range': `bytes ${page.offset}-${page.offset + page.length - 1}/${bytes.length}` },
    }))
    vi.stubGlobal('fetch', range)
    try {
      const options = { indexedOnly: true, reuse: {} }
      const first = await readWritingCrops(access, batch, booklet, [region], options)
      const second = await readWritingCrops(access, batch, booklet, [region], options)
      expect(second).toEqual(first)
      expect(range).toHaveBeenCalledTimes(1)
      expect(rpc).toHaveBeenCalledTimes(2)
      expect(bucket.createSignedUrl).toHaveBeenCalledTimes(1)
      await readWritingCrops(access, batch, booklet, [region], { indexedOnly: true, reuse: {} })
      expect(range).toHaveBeenCalledTimes(2)
      expect(bucket.createSignedUrl).toHaveBeenCalledTimes(2)
      rpc.mockResolvedValueOnce({ data: { size: bytes.length, pages: [{ ...page, sha256: 'b'.repeat(64) }] } })
      await expect(readWritingCrops(access, batch, booklet, [region], options)).rejects.toMatchObject({ statusCode: 409 })
      expect(range).toHaveBeenCalledTimes(3)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('recovers the expected QR and keeps all answer pixels in original coordinates', { timeout: 15000 }, async () => {
    const data = ruled()
    faintQr(data)
    data[210 * width + 131] = 12
    const { read, validate } = await indexed(data)
    expect(await read(false)).toBeUndefined()
    const observed = await read(true)
    expect(observed?.barcode).toBe(expected)
    expect(observed?.corners.topLeft.x).toBeCloseTo(530, 0)
    const png = await cropPaperWriting(observed!, region)
    const crop = await scanImageProcessor()(png).greyscale().raw().toBuffer()
    expect(crop[(210 - 170) * 522 + 131 - 45]).toBe(12)
    await expect(validate()).resolves.toBeUndefined()
  })
  it('rejects a recovered contrary code in both review and import', { timeout: 15000 }, async () => {
    const data = ruled()
    faintQr(data)
    const { read, validate } = await indexed(data)
    const wrong = expected.replace('001', '002')
    await expect(read(true, wrong)).rejects.toBeInstanceOf(PaperPageCodeConflict)
    await expect(validate(wrong)).rejects.toMatchObject({ statusCode: 409 })
  })
  it('does not infer a missing code from the selected booklet or process oversized retries', { timeout: 15000 }, async () => {
    const data = ruled()
    const { validate } = await indexed(data)
    await expect(validate()).resolves.toBeUndefined()
    expect(await recoverSelectedPageQr({ width, height, data }, expected)).toBeUndefined()
    expect(await recoverSelectedPageQr({ width: 2550, height: 3300, data: new Uint8Array(0) }, expected)).toBeUndefined()
  })
  it('keeps a visible code conflict terminal even with the retry enabled', async () => {
    const data = ruled()
    faintQr(data, 530, 31)
    const { read, validate } = await indexed(data)
    await expect(validate(expected.replace('001', '002'))).rejects.toMatchObject({ statusCode: 409 })
    await expect(read(true, expected.replace('001', '002'))).rejects.toMatchObject({ statusCode: 409 })
  })
  it('holds a second faint symbol even if it needs a different sampling origin', { timeout: 15000 }, async () => {
    const data = ruled()
    faintQr(data)
    faintQr(data, 301, 512, true)
    const { read, validate } = await indexed(data)
    expect(await read(false)).toBeUndefined()
    await expect(read(true)).rejects.toMatchObject({ statusCode: 409 })
    await expect(validate()).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('side registration at 144 dpi', () => {
  const width = 1224, height = 1584
  const corners = { topLeft: { x: 1062, y: 63 }, topRight: { x: 1123, y: 63 },
    bottomLeft: { x: 1062, y: 124 }, bottomRight: { x: 1123, y: 124 } }
  function scan(y: number, near: number[], tone = 130) {
    const data = ruled(2)
    data.fill(tone, y * width + 90, y * width + 1134)
    data.set(near, y * width + 90)
    return { barcode: expected, corners, pixels: { data, width, height } }
  }
  const faded = [95, 100, 110, 125, 130, 124, 135, 140, 190, 145, 123, 129, 128]
  it.each(['left', 'right'])('accepts a continuous registered rule with fading on the %s', async side => {
    const page = scan(392, faded)
    if (side === 'right') page.pixels.data.subarray(392 * width, 393 * width).reverse()
    await expect(cropPaperWriting(page, region)).resolves.toBeInstanceOf(Buffer)
  })
  it.each(['left', 'right'])('holds light pencil extending past the %s end of a guide', async side => {
    const page = scan(392, [90, 120, 120, 120, 120, 120, 120], 145)
    page.pixels.data[392 * width + 89] = 125
    if (side === 'right') page.pixels.data.subarray(392 * width, 393 * width).reverse()
    await expect(cropPaperWriting(page, region)).rejects.toThrow()
  })
  it.each(['left', 'right'])('checks repeated, closer guides before allowing a faded %s endpoint', async side => {
    const page = scan(470, faded)
    const { data } = page.pixels
    const addLine = (y: number) => data.fill(156, y * width + 90, y * width + 1134)
    addLine(431)
    await expect(cropPaperWriting(page, region)).rejects.toThrow()
    addLine(509)
    if (side === 'right') data.subarray(470 * width, 471 * width).reverse()
    await expect(cropPaperWriting(page, region)).resolves.toBeInstanceOf(Buffer)
    data[470 * width + (side === 'right' ? 1134 : 89)] = 138
    await expect(cropPaperWriting(page, region)).rejects.toThrow()
  })

  it.each([341, 806])('keeps writing just inside row %i only with a clean cut', async row => {
    const page = scan(392, faded)
    const { data } = page.pixels
    // The denser practice layout ends seven points above the bottom cut.
    data.fill(255, 808 * width, 809 * width)
    data.fill(166, 794 * width + 90, 794 * width + 1134)
    data[row * width + 253] = 25
    const png = await cropPaperWriting(page, region)
    const raw = await scanImageProcessor()(png).greyscale().raw().toBuffer()
    expect(raw[(row - 340) * 1044 + 163]).toBe(25)
    data[(row === 341 ? 340 : 807) * width + 253] = 145
    await expect(cropPaperWriting(page, region)).rejects.toThrow()
  })

  it.each([[341, false], [341, true], [806, false], [806, true]] as const)(
    'holds a faint corner overhang on a uniform line at row %i (mirrored %s)', async (row, mirror) => {
      const page = scan(392, faded)
      const { data } = page.pixels
      data.fill(255, 808 * width, 809 * width)
      const line = data.subarray(row * width, (row + 1) * width)
      line.fill(130, 90, 1134)
      line.fill(100, 90, 95)
      line.fill(148, 80, 90)
      if (mirror) line.reverse()
      await expect(cropPaperWriting(page, region)).rejects.toThrow()
    },
  )

  it('distinguishes an inset stroke from ink crossing the left cut or running into a corner', async () => {
    const page = scan(392, faded)
    const { data } = page.pixels
    for (let row = 450; row <= 460; row++) data[row * width + 91] = 42
    const png = await cropPaperWriting(page, region)
    const raw = await scanImageProcessor()(png).greyscale().raw().toBuffer()
    expect(raw[(450 - 340) * 1044 + 1]).toBe(42)
    for (const [x, y] of [[90, 450], [88, 459], [90, 341], [1133, 341]]) {
      const at = y * width + x
      data[at] = 62
      await expect(cropPaperWriting(page, region)).rejects.toThrow()
      data[at] = 255
    }
  })

  it('rejects a faint pencil extension outside an inset stroke', async () => {
    const page = scan(392, faded)
    page.pixels.data[450 * width + 91] = 64
    page.pixels.data[449 * width + 89] = 148
    await expect(cropPaperWriting(page, region)).rejects.toThrow()
  })

  it('holds a gap, dark pencil tip, misplaced rule, faint background or cut stroke', async () => {
    const outside = scan(392, faded)
    outside.pixels.data[392 * width + 89] = 95
    for (const page of [scan(392, faded.map(x => x === 190 ? 255 : x)), scan(392, [60, ...faded.slice(1)]),
      scan(405, faded), scan(392, faded, 175), outside]) {
      await expect(cropPaperWriting(page, region)).rejects.toThrow()
    }
  })
})
