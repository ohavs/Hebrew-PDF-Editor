import { test, expect, type Page } from '@playwright/test'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream } from 'pdf-lib'
import { readFileSync } from 'fs'
import { confirmDownload, makePdf, trackErrors, upload } from './fixtures'

/** A page as a scanner makes it, with real text on top. `turned` is what a camera notes when it is held on its side. */
async function scan(page: Page, turned = false) {
  await page.goto('/')
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1800; c.height = 2400
    const x = c.getContext('2d')!, d = x.createImageData(1800, 2400)
    for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : 150 + (i * 2654435761 % 90)
    x.putImageData(d, 0, 0); x.fillStyle = '#f00'; x.fillRect(0, 0, 900, 1200)
    return c.toDataURL('image/jpeg', 0.95)
  })
  let jpeg = Buffer.from(url.split(',')[1], 'base64')
  if (turned) {
    const note = Buffer.from('ffe1002245786966000049492a00080000000100120103000100000006000000000000000000'.slice(0, 72), 'hex')
    jpeg = Buffer.concat([jpeg.subarray(0, 2), note, jpeg.subarray(2)])
  }
  const doc = await PDFDocument.create(), p = doc.addPage([600, 800])
  p.drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width: 600, height: 800 })
  p.drawText('Still words', { x: 60, y: 60, size: 20, font: await doc.embedFont(StandardFonts.Helvetica) })
  return Buffer.from(await doc.save())
}
const open = async (page: Page, bytes: Buffer) => {
  await page.goto('/#/tools/compress', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, 'scan.pdf', bytes, 'application/pdf')
  await expect(page.locator('[data-open-file]')).toContainText('scan.pdf')
}
const compress = async (page: Page) => {
  await page.getByRole('button', { name: 'דחוס והורד' }).click()
  return readFileSync((await (await confirmDownload(page)).path())!)
}
const streams = async (bytes: Buffer) => {
  const all = (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().map(x => x[1]).filter((o): o is PDFRawStream => o instanceof PDFRawStream)
  const picture = all.filter(o => o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
  const words = all.filter(o => !picture.includes(o)).map(o => { try { return Buffer.from(decodePDFRawStream(o).decode()).toString('latin1') } catch { return '' } }).join('\n')
  return { picture: picture.map(o => [o.dict.get(PDFName.of('Width')), o.dict.get(PDFName.of('Height'))].join(' × ')), words, jpeg: Buffer.from(picture[0].contents) }
}

test.describe('compressing', () => {
  test('the pictures shrink and the text stays text', async ({ page }) => {
    const errors = trackErrors(page), was = await scan(page)
    await open(page, was)
    const out = await compress(page), { picture, words } = await streams(out)
    expect(out.length).toBeLessThan(was.length / 2)
    // 600 × 800 points at 150 dots to an inch
    expect(picture).toEqual(['1250 × 1667'])
    expect(words).toContain(Buffer.from('Still words').toString('hex').toUpperCase())
    expect(errors).toEqual([])
  })

  test('a photo that notes how the camera was held is not turned by it', async ({ page }) => {
    await open(page, await scan(page, true))
    const { jpeg } = await streams(await compress(page))
    const corners = await page.evaluate(async url => {
      const i = new Image(); i.src = url; await i.decode()
      const c = document.createElement('canvas'); c.width = i.width; c.height = i.height
      const x = c.getContext('2d')!; x.drawImage(i, 0, 0)
      return [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8]].map(([a, b]) => { const d = x.getImageData(a * i.width, b * i.height, 1, 1).data; return d[0] > 200 && d[1] < 80 })
    }, `data:image/jpeg;base64,${jpeg.toString('base64')}`)
    expect(corners).toEqual([true, false, false])
  })

  test('pages can still be made into pictures', async ({ page }) => {
    await open(page, await scan(page))
    await page.getByRole('radio', { name: /^דפים כתמונות/ }).click()
    const { picture, words } = await streams(await compress(page))
    expect(picture).toHaveLength(1)
    expect(words).not.toContain(Buffer.from('Still words').toString('hex').toUpperCase())
  })

  test('a file with nothing to gain is not saved again', async ({ page }) => {
    await open(page, Buffer.from(await makePdf(2)))
    let saved = 0
    page.on('download', () => { saved++ })
    await page.getByRole('button', { name: 'דחוס והורד' }).click()
    await expect(page.getByText(/לא נשמר עותק/)).toBeVisible()
    expect(saved).toBe(0)
  })
})
