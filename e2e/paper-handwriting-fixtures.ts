import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { PDFDocument, StandardFonts, TextRenderingMode, beginText, endText, rgb, setFontAndSize, setTextMatrix, setTextRenderingMode, showText } from 'pdf-lib'
import { generatePaperTestPdfs, type PaperTestPrintInput } from '../src/lib/paper-test-pdf'

export type Language = 'java' | 'python'
type PracticeQuestion = { maxPoints: number; questionText: string; sampleSolution: string; answerKey: string }
type PracticeQuestions = Record<Language, Record<6 | 7, PracticeQuestion>>

// Two distinct practice booklets per language. The first has two agreed
// answers. The second has a deliberately hidden symbol in its first answer.
const fixtureHashes = {
  'java-1-6': '69f1258ec7e7e780af3aa8ca694664e4d875739a55acc2ae2f68a54da85f2a06',
  'java-1-7': '2578bb28164daa4503cafb7b579091758827bd73cb11c516ed83efcb77fec148',
  'java-9-6': '0beb2289a33544cbddbb10ac63d675368c4c14ec5a59a41c757e509c26789ec7',
  'java-9-7': 'a4962a8f0a0478129cfc38e36d847e38d6ccfe5427305d73f5e38c1a587b3257',
  'python-1-6': 'cc8cc2b6f92a3cf74ff41bc82a81fd3d2caf32fbc40c0f27fcad3756f95a17e5',
  'python-1-7': 'fe361a0388e7db4e4b9969013e99abc7bbb8c56a0dcdd502a608df4237173d98',
  'python-9-6': '4c9590209da3364b423d922f68627bd14a5be80ac5cee14a423db294d20eb102',
  'python-9-7': '43286321e5d6b9194d292a8f78eb80e2911085dc942f517861c2be5893a861b6',
}

export async function loadSyntheticWriting(language: Language, practicePath: string) {
  const loadPracticeQuestions = createRequire(__filename)
  const { practiceQuestions } = loadPracticeQuestions(resolve(practicePath, 'questions.ts')) as {
    practiceQuestions: PracticeQuestions
  }
  const crops = await Promise.all(([1, 9] as const).map(booklet => Promise.all(([6, 7] as const).map(async question => {
    const id = `${language}-${booklet}-${question}` as const
    const bytes = await readFile(join(practicePath, 'ink', `${id}.png`))
    if (createHash('sha256').update(bytes).digest('hex') !== fixtureHashes[id]) {
      throw new Error(`Practice crop ${id} does not match the approved synthetic fixture`)
    }
    return bytes
  }))))
  return { prompts: [practiceQuestions[language][6], practiceQuestions[language][7]], crops }
}

type ScanInput = {
  printInput: PaperTestPrintInput
  downloadedSheetsPath: string
  rasterInputPath: string
  rasterPrefix: string
  crops: Buffer[][]
}

export async function shuffledSyntheticScan({
  printInput, downloadedSheetsPath, rasterInputPath, rasterPrefix, crops,
}: ScanInput) {
  // Use the production layout to place ink into the corresponding issued
  // regions. The underlying sheets are the actual teacher download.
  const { answerPageMap: layout } = await generatePaperTestPdfs(printInput)
  const sheets = await PDFDocument.load(await readFile(downloadedSheetsPath))
  if (layout.length !== 2 || sheets.getPageCount() !== 4) throw new Error('Expected two two-page booklets')
  const names = ['Writer', 'Classmate']
  const font = await sheets.embedFont(StandardFonts.Helvetica)
  for (const [index, page] of sheets.getPages().entries()) {
    const booklet = Math.floor(index / layout.length)
    page.drawText('Fixture', { x: 115, y: 742, size: 10, font })
    page.drawText(names[booklet], { x: 229, y: 742, size: 10, font })
    const pageLayout = layout[index % layout.length]
    for (const row of pageLayout.grid?.rows ?? []) {
      // Pencil gray gives the adaptive reader actual grayscale evidence.
      // Booklet 1 chooses the correct option and booklet 2 the wrong one.
      page.drawCircle({ x: row.x + (booklet === 0 ? row.step : 0), y: 792 - row.y, size: 4.375, color: rgb(0.34, 0.34, 0.34) })
    }
    const writtenRegions = pageLayout.regions.filter(region => region.kind === 'written')
    for (const [cropIndex, { x, y, width, height }] of writtenRegions.entries()) {
      const image = await sheets.embedPng(crops[booklet][cropIndex])
      page.drawImage(image, { x, y, width, height })
    }
  }

  await writeFile(rasterInputPath, await sheets.save())
  execFileSync('pdftoppm', ['-r', '150', '-jpeg', '-jpegopt', 'quality=95', rasterInputPath, rasterPrefix])
  const scan = await PDFDocument.create()
  const ocrFont = await scan.embedFont(StandardFonts.Helvetica)
  for (const index of [4, 2, 3, 1]) {
    const image = await scan.embedJpg(await readFile(`${rasterPrefix}-${index}.jpg`))
    const page = scan.addPage([612, 792])
    page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
    // The searchable scan text layer simulates scanner OCR. The app still
    // reads booklet codes and marks from the shuffled raster evidence.
    const fontKey = page.node.newFontDictionary(ocrFont.name, ocrFont.ref)
    for (const [x, text] of [[89, 'First'], [115, 'Fixture'], [202, 'Last'], [229, names[Math.floor((index - 1) / 2)]]] as const) {
      page.pushOperators(beginText(), setTextRenderingMode(TextRenderingMode.Invisible), setFontAndSize(fontKey, 10),
        setTextMatrix(1, 0, 0, 1, x, 742), showText(ocrFont.encodeText(text)), endText())
    }
  }
  return Buffer.from(await scan.save())
}
