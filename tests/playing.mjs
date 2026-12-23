import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

// Cycle through more than a thousand hues. Count the actual sprite sources
// instead of imposing a hardware-dependent frame rate on CI.
async function checkLiveColors(page, peek) {
  const photo = page.locator('.preview canvas')
  await photo.evaluate((canvas) => {
    const ctx = canvas.getContext('2d')
    const draw = ctx.drawImage
    const seen = new WeakSet()
    canvas.sources = 0
    ctx.drawImage = function (source, ...args) {
      if (!seen.has(source)) {
        seen.add(source)
        canvas.sources++
      }
      return draw.call(this, source, ...args)
    }
  })
  for (let frame = 0; frame < 5; frame++) {
    for (let i = 0; i < 300; i++) {
      const index = frame * 300 + i
      const rgb = [(index % 22) * 12, (Math.floor(index / 22) % 22) * 12]
      rgb.splice(Math.floor(index / (22 * 22)) % 3, 0, 255)
      peek.colors.set(rgb, 3 * i)
    }
    peek.colors[0] = 50 + frame
    await page.waitForFunction(
      (marker) =>
        document.querySelector('.output-strip canvas').getContext('2d').getImageData(0, 0, 1, 1)
          .data[0] === marker,
      peek.colors[0],
    )
  }
  const sources = await photo.evaluate((canvas) => {
    delete canvas.getContext('2d').drawImage
    return canvas.sources
  })
  assert.equal(sources, 1, 'live LED colors should share one sprite sheet across frames')
}

async function observe(engine, phone) {
  const f = await fixture()
  const browser = await engine.launch()
  const errors = []
  try {
    const { peek, device } = f
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1360, height: 935 } },
    )
    page.setDefaultTimeout(5000)
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const tap = (name) => (phone ? button(name).tap() : button(name).click())
    const shot = async (name) => {
      await page.waitForTimeout(200)
      await page.screenshot({
        path: '/tmp/playing-' + engine.name() + '-' + name + '.png',
        scale: 'css',
      })
    }
    const until = async (test) => {
      for (let n = 0; n < 100; n++) {
        if (test()) return
        await page.waitForTimeout(25)
      }
      assert.ok(test())
    }
    device.state.seg[0].rev = true
    device.state.seg[0].fx = 177
    device.effects[177] = 'New effect on WLED'
    const palette = [
      [255, 0, 0],
      [251, 160, 23],
      [0, 222, 112],
      [0, 155, 255],
      [74, 32, 255],
      [247, 13, 160],
    ]
    for (let i = 0; i < 300; i++) peek.colors.set(palette[Math.floor(i / 18) % palette.length], i * 3)
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    await page.getByText('Connected', { exact: true }).waitFor()
    await tap('Patterns')
    await until(() => !peek.clients.size)
    peek.subscriptions.length = 0
    await tap('Winter frost')
    await tap('One more LED')
    const size = page.getByLabel('Group size')
    const saved = await size.inputValue()
    await shot('editor')
    assert.equal(peek.clients.size, 0)
    const checkFeed = async (label) => {
      await tap('Settings')
      await page.getByRole('dialog').getByText(label).waitFor()
      await tap('Close')
    }
    await checkFeed('Now playing idle')
    assert.equal(peek.subscriptions.length, 0)
    await tap('Now playing')
    await page.getByRole('heading', { name: 'New effect on WLED' }).waitFor()
    assert.equal(await button('Apply to lights').count(), 0)
    await page.locator('.playing-panel').getByText('63%').waitFor()
    await checkFeed('Now playing connected')
    await shot('on')
    const original = page.viewportSize()
    await page.setViewportSize(phone ? { width: 844, height: 390 } : { width: 1366, height: 768 })
    await shot('short')
    const visible = async (target) =>
      target.evaluate((el) => {
        const { top, bottom, left, right } = el.getBoundingClientRect()
        return top >= 0 && bottom <= innerHeight && left >= 0 && right <= innerWidth
      })
    assert.ok(await visible(button('Expand preview')), 'Expand control should fit in landscape')
    if (!phone) assert.ok(await visible(page.locator('.playing-panel')), 'Player should fit on a laptop')
    await page.setViewportSize(original)
    assert.deepEqual(peek.subscriptions, [{ lv: true }])
    const rgb = async () =>
      page
        .locator('.output-strip canvas')
        .evaluate((c) =>
          Array.from(c.getContext('2d').getImageData(0, 0, c.width, 1).data).filter(
            (_, i) => i % 4 !== 3,
          ),
        )
    assert.deepEqual(await rgb(), [...peek.colors])
    await checkLiveColors(page, peek)
    assert.deepEqual(await rgb(), [...peek.colors])
    const raw = () => page.locator('.watching .preview canvas').evaluate((c) => c.toDataURL())
    const first = await raw()
    peek.colors.fill(0)
    peek.colors.set([255, 0, 0], 0)
    peek.colors.set([0, 0, 255], 299 * 3)
    await page.waitForFunction(
      () =>
        document.querySelector('.output-strip canvas')?.getContext('2d').getImageData(1, 0, 1, 1)
          .data[0] === 0,
    )
    assert.ok(first !== (await raw()))
    // First LED is at the left end of the sample roof even when WLED's
    // effect is reversed. The hardware has already ordered the pixel data.
    const ends = (canvas) =>
      canvas.evaluate((c) => {
        const ctx = c.getContext('2d')
        const point = (x, y) => {
          const data = ctx.getImageData((c.width * x) / 1774 - 3, (c.height * y) / 887 - 3, 6, 6).data
          let sum = 0
          for (let i = 0; i < data.length; i += 4) sum += data[i] - data[i + 2]
          return Math.sign(sum)
        }
        return [point(53, 505), point(569, 742), point(648, 506)]
      })
    const photo = page.locator('.preview canvas')
    assert.deepEqual(await ends(photo), [1, -1, 0])
    const runs = page.getByLabel('Map LED output to')
    assert.equal(await runs.inputValue(), '-1')
    await runs.selectOption({ label: 'Run 1' })
    await shot('run')
    assert.deepEqual(await ends(photo), [1, 0, -1])
    assert.deepEqual(await rgb(), [...peek.colors])
    assert.deepEqual(peek.subscriptions, [{ lv: true }])
    await tap('Expand preview')
    await page.locator('dialog canvas').waitFor()
    assert.equal(await photo.count(), 0, 'do not render a second live photo behind the expanded one')
    await page.waitForTimeout(200)
    assert.deepEqual(await ends(page.locator('dialog canvas')), [1, 0, -1])
    await tap('Shrink preview')
    await runs.selectOption({ label: 'All runs' })
    await page.waitForTimeout(200)
    assert.deepEqual(await ends(photo), [1, -1, 0])
    device.state.on = false
    peek.notify()
    await page.getByRole('heading', { name: 'Lights off' }).waitFor()
    await button('Turn lights on').waitFor()
    await shot('off')
    assert.ok((await rgb()).every((v) => !v))
    assert.ok(
      await page.locator('.preview canvas').evaluate(
        (c) =>
          !c
            .getContext('2d')
            .getImageData(0, 0, c.width, c.height)
            .data.some((n) => n),
      ),
    )
    device.state.on = true
    device.state.bri = 51
    device.state.seg[0].fx = 80
    peek.notify()
    await page.getByRole('heading', { name: 'Twinklefox' }).waitFor()
    await page.locator('.playing-panel').getByText('20%').waitFor()
    // Another client takes over Peek. A silent feed must go dark, never show
    // a frozen frame as current output or repeatedly evict the other viewer.
    if (!phone) {
      peek.colors = null
      await page.getByText('Live feed unavailable').waitFor({ timeout: 6500 })
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await page.waitForTimeout(300)
      assert.ok(await button('Retry').isVisible())
      assert.equal(peek.subscriptions.length, 1)
      peek.colors = Buffer.alloc(300 * 3, 128)
      await tap('Retry')
      await page.getByRole('heading', { name: 'Twinklefox' }).waitFor()
      assert.equal(peek.subscriptions.length, 2)
      for (const client of peek.clients) client.terminate()
      await page.getByText('Reconnecting…').waitFor()
      await page.getByRole('heading', { name: 'Twinklefox' }).waitFor()
    }
    const full = peek.colors
    peek.colors = Buffer.alloc(150 * 3)
    await page.getByText('Live feed unavailable').waitFor()
    const subscriptions = peek.subscriptions.length
    await checkFeed('Now playing unavailable')
    assert.equal(peek.subscriptions.length, subscriptions)
    peek.colors = full
    await tap('Retry')
    await page.getByText('Connected', { exact: true }).waitFor()
    await checkFeed('Now playing connected')
    await tap('Back to preview')
    await size.waitFor()
    assert.equal(await size.inputValue(), saved)
    assert.equal(await button('Preview').getAttribute('aria-pressed'), 'true')
    await until(() => !peek.clients.size)
    assert.equal(f.writes.length, 0)
    for (const width of phone
      ? [320, 360, 375, 390, 430, 600, 601, 780]
      : [841, 900, 961, 1024, 1180, 1350]) {
      await page.setViewportSize({ width, height: 800 })
      const room = await page.locator('.top').evaluate((el) => {
        const player = el.querySelector('.watch-choice').getBoundingClientRect()
        const edit = el.querySelector('.layout-trigger').getBoundingClientRect()
        return Math.min(edit.left - player.right, el.getBoundingClientRect().right - edit.right)
      })
      assert.ok(room >= -1, 'mode controls at ' + width + ' overflow by ' + -room)
    }
    const send = page.waitForResponse('**/api/apply')
    await tap('Live edit')
    await send
    const writes = f.writes.length
    await tap('Now playing')
    await page.getByText('Connected', { exact: true }).waitFor()
    await tap('Back to preview')
    assert.equal(await button('Preview').getAttribute('aria-pressed'), 'true')
    assert.equal(f.writes.length, writes)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'Now playing passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
await observe(chromium, false)
await observe(webkit, true)
