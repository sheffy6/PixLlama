import { chromium, webkit, devices } from 'playwright'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
async function exercise(engine, options, phone) {
  const f = await fixture()
  const browser = await engine.launch()
  const issues = []
  try {
    const page = await browser.newPage(options)
    page.setDefaultTimeout(6500)
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('console', (m) => {
      // The grouped segment test below intentionally receives this error.
      if (m.location().url === f.url + '/api/apply' && m.text().includes('409')) return
      if (m.type() === 'error') issues.push(m.text())
    })
    const find = (name, container = page) => container.getByRole('button', { name, exact: true })
    const click = async (loc) => {
      if (phone) await loc.tap()
      else await loc.click()
    }
    const button = async (name) => click(find(name))
    const modal = page.locator('dialog')
    const checkWidth = async () =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.addInitScript(() => {
      if (sessionStorage.getItem('initialized')) return
      sessionStorage.setItem('initialized', 'yes')
      localStorage.setItem('luma-hearts', '[80]')
      localStorage.setItem('luma-playing-run', '[[0,0],[1,1]]')
    })
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    assert.deepEqual(
      await page.evaluate(() =>
        ['pixllama-hearts', 'pixllama-playing-run', 'luma-hearts', 'luma-playing-run'].map((key) =>
          localStorage.getItem(key),
        ),
      ),
      ['[80]', '[[0,0],[1,1]]', null, null],
    )
    assert.equal(await page.title(), 'PixLlama · Lighting Studio for WLED')
    assert.equal(await page.locator('header .brand').textContent(), 'PixLlama')
    assert.equal(await page.locator('header .brand img').evaluate((img) => img.naturalWidth > 0), true)
    assert.equal(
      await page.locator('meta[name=apple-mobile-web-app-title]').getAttribute('content'),
      'PixLlama',
    )
    for (const [rel, size] of [
      ['icon', 32],
      ['apple-touch-icon', 180],
    ]) {
      const icon = await page.locator('link[rel=' + rel + ']').getAttribute('href')
      const response = await page.request.get(new URL(icon, f.url).href)
      assert.equal(response.headers()['content-type'], 'image/png')
      const png = await response.body()
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size])
    }
    const manifest = new URL(await page.locator('link[rel=manifest]').getAttribute('href'), f.url)
    const metadata = await page.request.get(manifest.href)
    assert.equal(metadata.headers()['content-type'], 'application/manifest+json')
    const { icons, start_url } = await metadata.json()
    assert.equal(start_url, '/')
    assert.deepEqual(
      icons.map((i) => i.sizes),
      ['180x180', '192x192', '512x512'],
    )
    const touch = await page.locator('link[rel=apple-touch-icon]').getAttribute('href')
    assert.equal(new URL(icons[0].src, manifest).pathname, touch)
    for (const { src, sizes } of icons) {
      const url = new URL(src, manifest)
      const response = await page.request.get(url.href)
      assert.match(response.headers()['cache-control'], /max-age=/)
      const png = await response.body()
      assert.equal(png[25], 2, 'opaque RGB artwork')
      assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), sizes)
      assert.deepEqual(png, await readFile('public' + url.pathname))
    }
    for (const path of ['/apple-touch-icon.png', '/apple-touch-icon-180x180-precomposed.png']) {
      const fallback = await page.request.get(f.url + path)
      assert.deepEqual(await fallback.body(), await readFile('public' + touch))
    }
    await checkWidth()
    await button('Effects')
    await button('Pause preview')
    // Resize and intersection observers repaint after pausing. Wait for real
    // LED pixels across the roof instead of relying on compressed PNG size.
    await page.waitForFunction(() => {
      const canvas = document.querySelector('.preview canvas')
      if (!canvas?.width || !canvas.height) return false
      const { width, height } = canvas
      const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
      let left = 0
      let right = 0
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 32) continue
        if (Math.floor(i / 4) % width < width / 2) left++
        else right++
        if (left > 100 && right > 100) return true
      }
      return false
    })
    await button('Play preview')
    await button('Expand preview')
    await button('Shrink preview')
    if (!phone) {
      await button('Trusted devices')
      await modal.getByText('This computer', { exact: true }).waitFor()
      await button('Close')
    }
    assert.equal(await find('Favorite Twinklefox').getAttribute('aria-pressed'), 'true')
    await button('Favorite Twinklefox')
    await button('Favorite Aurora')
    await button('Favorites')
    assert.equal(await page.locator('.tile').count(), 1)
    await button('Aurora')
    await button('All')
    await button('Chase 2')
    if (phone) await button('Controls')
    await page
      .locator('aside')
      .getByText('Bands of two alternating colors move along the lights.')
      .waitFor()
    assert.equal(await page.locator('aside input[type=color]').count(), 2)
    if (phone) await button('Effects')
    const search = page.getByRole('searchbox')
    await search.fill('twinklefox')
    assert.equal(await page.locator('.tile').count(), 1)
    await button('Twinklefox')
    await button('Clear search')
    if (phone) await button('Controls')
    await button('Color palette, Holiday lights')
    await click(modal.getByText('Icefire', { exact: true }))
    const brightness = page.getByRole('slider', { name: 'Brightness' })
    await brightness.fill('54')
    await button('Save scene')
    await modal.getByRole('textbox').fill('Ice roof')
    await click(find('Save scene', modal))
    await modal.waitFor({ state: 'hidden' })
    await button('My scenes')
    await button('Ice roof Twinklefox')
    if (phone) await button('Photo and layout')
    await button('Upload photo')
    await page.locator('input[type=file]').setInputFiles({
      name: 'local-photo.png',
      mimeType: 'image/png',
      buffer: await readFile('public/sample-house.png'),
    })
    const trace = modal.locator('.trace')
    await trace.waitFor()
    await page.waitForFunction(() => document.querySelector('.trace img')?.naturalWidth > 0)
    async function point(x, y) {
      const b = await trace.boundingBox()
      const args = [b.x + b.width * x, b.y + b.height * y]
      if (phone) await page.touchscreen.tap(...args)
      else await page.mouse.click(...args)
    }
    await point(0.1, 0.6)
    await point(0.25, 0.24)
    await point(0.38, 0.59)
    const spacing = page.getByLabel('LED spacing in inches')
    await spacing.fill('3')
    assert.match(await modal.locator('.dimensions').innerText(), /74 ft 9 in/)
    const start = () =>
      trace
        .locator('span')
        .first()
        .evaluate((el) => parseFloat(el.style.left))
    await button('Reverse')
    assert.ok(Math.abs((await start()) - 38) < 1)
    await button('Undo')
    assert.ok(Math.abs((await start()) - 10) < 1)
    await button('New run')
    await point(0.52, 0.58)
    await point(0.78, 0.3)
    assert.equal(await trace.locator('span').count(), 5)
    await button('Undo')
    assert.ok(await find('Save layout').isDisabled())
    await point(0.82, 0.31)
    await button('Save layout')
    await modal.waitFor({ state: 'hidden' })
    await page.locator('.preview img[alt="Your house"]').waitFor()
    assert.equal(f.writes.length, 0)
    await button('Turn lights off')
    await find('Turn lights on').waitFor()
    assert.deepEqual(f.writes, [{ on: false, tt: 0, v: true }])
    await button('Turn lights on')
    await find('Turn lights off').waitFor()
    assert.equal(f.device.state.seg[0].fx, 0)
    assert.equal(f.device.state.bri, 160)
    await button('Turn lights off')
    await find('Turn lights on').waitFor()
    await button('Apply to lights')
    await find('Turn lights off').waitFor()
    assert.equal(await modal.count(), 0)
    assert.equal(f.writes.length, 4)
    assert.equal(f.writes[3].bri, 138)
    assert.equal(f.writes[3].tt, 0)
    assert.equal(f.writes[3].seg[0].pal, 36)
    f.device.state.seg[0].grp = 3
    await button('Apply to lights')
    await page.getByRole('alert').waitFor()
    assert.match(await page.getByRole('alert').innerText(), /ungrouped/)
    assert.equal(f.writes.length, 4)
    f.device.state.seg[0].grp = 1
    await page.reload()
    await button('Effects')
    await page.locator('.preview img[alt="Your house"]').waitFor()
    if (phone) await button('Photo and layout')
    await button('Edit layout')
    assert.equal(await trace.locator('span').count(), 5)
    assert.equal(await spacing.inputValue(), '3')
    assert.match(await modal.locator('.dimensions').innerText(), /74 ft 6 in excluding gaps/)
    await button('Close')
    await button('My scenes')
    await button('Delete Ice roof')
    await button('Delete')
    await page.getByText('Save your first scene').waitFor()
    await checkWidth()
    if (phone) {
      await button('Controls')
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      const preview = await page.locator('.preview').boundingBox()
      assert.ok(preview.y >= 0, 'preview visible above controls')
    }
    for (const width of phone
      ? [320, 349, 357, 375, 390, 393, 400, 424, 430, 451, 493, 601, 768]
      : [841, 845, 917, 960, 961, 1024, 1031, 1061, 1201, 1450]) {
      await page.setViewportSize({ width, height: 800 })
      await checkWidth()
      assert.ok(
        await page
          .locator('header .apply')
          .evaluate(
            (el) =>
              el.getBoundingClientRect().right <= el.closest('.shell').getBoundingClientRect().right + 1,
          ),
        'Apply visible at ' + width,
      )
    }
    assert.deepEqual(issues, [])
    console.log(engine.name(), phone ? 'phone' : 'desktop', 'passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
await exercise(chromium, { viewport: { width: 1366, height: 768 } }, false)
await exercise(webkit, devices['iPhone 13'], true)
