// Regenerate the comparison sheet and export the chosen SVG and iPhone icon.
import { chromium } from 'playwright'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'

const name = process.argv[2]
if (!['pixel', 'afterglow', 'spectrum'].includes(name))
  throw new Error('Choose pixel, afterglow or spectrum.')
const file = (path) => new URL(path, import.meta.url)
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1104, height: 520 }, deviceScaleFactor: 2 })
  await page.goto(file('index.html').href)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.images, (image) => image.decode()))
  })
  const board = await page.locator('main').screenshot()
  const icon = page
    .locator('article')
    .filter({ has: page.locator('a[href="' + name + '.svg"]') })
    .locator('.icon')
  await icon.evaluate((box) => {
    document.body.replaceChildren(box)
    box.style.cssText = 'width:90px;height:90px;border-radius:0;box-shadow:none'
  })
  const tiles = file('../public/assets/icons/')
  await mkdir(tiles, { recursive: true })
  for (const size of [180, 192, 512]) {
    await page.locator('.icon').evaluate((box, px) => {
      box.style.width = box.style.height = px / 2 + 'px'
    }, size)
    const png = await page.locator('.icon').screenshot()
    await writeFile(new URL('llama-' + size + '.png', tiles), png)
    if (size === 180) await writeFile(file('../public/apple-touch-icon.png'), png)
  }
  // Use a dark tile under the mark even on a light browser tab.
  await page.locator('.icon').evaluate((box) => {
    box.style.cssText = 'width:16px;height:16px;border-radius:4px;box-shadow:none'
    box.querySelector('img').style.width = '88%'
    document.body.style.background = 'transparent'
  })
  const favicon = await page.locator('.icon').screenshot({ omitBackground: true })
  await writeFile(file('options.png'), board)
  await writeFile(file('../public/favicon.png'), favicon)
  await copyFile(file(name + '.svg'), file('../public/mark.svg'))
} finally {
  await browser.close()
}
