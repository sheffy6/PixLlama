import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const f = await fixture()
  const phone = engine === webkit
  const browser = await engine.launch()
  const options = phone ? devices['iPhone 13'] : { viewport: { width: 1366, height: 840 } }
  const page = await browser.newPage(options)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6500)
  const press = (el) => (phone ? el.tap() : el.click())
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope) => press(button(name, scope))
  const dialog = page.locator('dialog')
  const preview = page.locator('.preview canvas[data-renderer="wled"]')
  const set = (name, scope = dialog) => press(scope.getByRole('switch', { name, exact: true }))
  async function moving({ pauseAndResume = false } = {}) {
    // Selecting a tile scrolls the phone back to the house. The renderer
    // suspends offscreen and a resize can briefly clear the old effect.
    await preview.scrollIntoViewIfNeeded()
    const sample = await preview.evaluateHandle((canvas) => {
      const ctx = canvas.getContext('2d')
      let last, changes, repeats
      return (paused) => {
        if (!canvas.isConnected || canvas.dataset.renderer !== 'wled')
          throw new Error('Lost the WLED preview canvas')
        const { width, height } = canvas
        const pixels =
          width && height && new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer)
        if (!pixels || !pixels.some(Boolean)) {
          last = undefined
          return false
        }
        if (!last || last.width !== width || last.height !== height) {
          changes = 0
          repeats = 0
        } else if (pixels.some((value, i) => value !== last.pixels[i])) {
          changes++
          repeats = 0
        } else repeats++
        last = { width, height, pixels }
        // Six matching polls span at least 250 ms. Allow in-flight worker
        // frames to drain, then compare Play against the actual frozen pixels.
        if (paused) {
          changes = 0
          return repeats >= 6
        }
        // A single change could just be the new effect's first paint.
        return changes >= 2
      }
    })
    async function check(paused) {
      await button(paused ? 'Play preview' : 'Pause preview').waitFor()
      await page.waitForFunction(
        ({ sample, paused }) => sample(paused),
        { sample, paused },
        { polling: 50 },
      )
    }
    try {
      await check(false)
      if (pauseAndResume) {
        await click('Pause preview')
        await check(true)
        await click('Play preview')
        await check(false)
      }
    } finally {
      await sample.dispose()
    }
  }
  try {
    f.device.effects[67] = 'Colorwaves'
    f.metadata[67] = '!,Hue;!;!;;pal=11'
    f.device.effects[71] = 'Different firmware'
    f.metadata[71] = '!;!;!;1'
    f.device.effects[128] = 'Pixels'
    f.metadata[128] = '!,!;!,!;!;1v'
    f.swatches[36] = [
      [0, 1, 1, 2],
      [19, 54, 210, 222],
      [255, 255, 245, 206],
    ]
    const asset = (path) => page.request.get(f.url + '/assets/wled/' + path)
    assert.equal((await asset('effects.wasm')).headers()['content-type'], 'application/wasm')
    assert.equal((await asset('source.tgz')).headers()['content-type'], 'application/gzip')
    const policy = (await asset('worker.js')).headers()['content-security-policy']
    assert.match(policy, /'wasm-unsafe-eval'/)
    assert.doesNotMatch(policy, /'unsafe-eval'/)
    const response = await page.goto(f.url)
    assert.doesNotMatch(response.headers()['content-security-policy'], /unsafe-eval/)
    await page.locator('.status.online').waitFor()
    await click('Effects')
    await moving()
    await click('Manage effects')
    await set('Show Colorwaves')
    await set('Show Different firmware')
    await set('Show Pixels')
    await click('Palettes', dialog)
    await set('Show Custom 199')
    await click('Save changes', dialog)
    await dialog.waitFor({ state: 'hidden' })
    const select = (name) => press(page.locator('.tile .select strong').getByText(name, { exact: true }))
    await select('Different firmware')
    await page.locator('.preview .live-placeholder').waitFor()
    await select('Pixels')
    await preview.waitFor()
    await page
      .getByText(/preview uses simulated audio/)
      .filter({ visible: true })
      .first()
      .waitFor()
    await select('Colorwaves')
    await page.getByRole('button', { name: 'Colorwaves', exact: true, pressed: true }).waitFor()
    await moving({ pauseAndResume: true })
    await click('Expand preview')
    await dialog.locator('canvas[data-renderer="wled"]').waitFor()
    await click('Shrink preview')
    if (phone) await click('Controls')
    await click('Color palette, Rainbow')
    await press(dialog.getByText('Icefire', { exact: true }))
    await moving()
    await click('Color palette, Icefire')
    await press(dialog.getByText('Custom 199', { exact: true }))
    await moving()
    await click('Playlists')
    await click('New playlist', dialog)
    if (phone) await click('Add scene', dialog)
    await click('Effects', dialog.locator('.show-library'))
    await click('Add Colorwaves', dialog)
    await dialog.locator('.show-layer canvas[data-renderer="wled"]').waitFor()
    await click('Play playlist preview', dialog)
    await page.waitForTimeout(450)
    await click('Pause playlist preview', dialog)
    const slider = dialog.getByLabel('Playlist position')
    await slider.fill('5')
    await slider.fill('1')
    await dialog.locator('.show-layer canvas[data-renderer="wled"]').waitFor()
    await page.reload()
    await dialog.locator('.show-layer canvas[data-renderer="wled"]').waitFor()
    await click('Close', dialog)
    await click('Discard', dialog)
    await click('Settings')
    await set('WLED previews')
    await click('Close', dialog)
    await click('Effects')
    await page.locator('.preview .live-placeholder').waitFor()
    await select('Twinklefox')
    await page.locator('.preview canvas[data-renderer="basic"]').waitFor()
    await select('Colorwaves')
    await page.locator('.preview .live-placeholder').waitFor()
    await page.reload()
    await click('Effects')
    await page.locator('.preview .live-placeholder').waitFor()
    await select('Twinklefox')
    await page.locator('.preview canvas[data-renderer="basic"]').waitFor()
    await click('Settings')
    await set('WLED previews')
    await click('Close', dialog)
    await moving()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    const other = await browser.newPage({ ...options, reducedMotion: 'reduce' })
    await other.route('**/effects.wasm', (r) => r.abort())
    await other.goto(f.url)
    await other.getByRole('button', { name: 'Effects', exact: true }).click()
    await other.locator('.preview canvas[data-renderer="basic"]').waitFor({ timeout: 6000 })
    await other.getByRole('button', { name: 'Play preview', exact: true }).waitFor()
    await other.locator('.tile .select strong').getByText('Colorwaves', { exact: true }).click()
    await other.locator('.preview .live-placeholder').waitFor()
    await other.unroute('**/effects.wasm')
    await click('Settings', other)
    const retry = other.getByRole('switch', { name: 'WLED previews' })
    await retry.click()
    await retry.click()
    await click('Close', other.locator('dialog'))
    await other.locator('.preview canvas[data-renderer="wled"]').waitFor()
    await other.close()
    assert.deepEqual(errors, [])
    assert.equal(f.writes.length, 0)
    console.log(
      engine.name(),
      'engine, custom palettes, playlist, pause, browser opt-out, blocked module and no hardware writes passed',
    )
  } catch (e) {
    console.error(errors, page.url(), (await page.locator('body').innerText()).slice(0, 390))
    await page.screenshot({ path: '/tmp/pixllama-engine-error-' + engine.name() + '.png', scale: 'css' })
    throw e
  } finally {
    await browser.close()
    await f.close()
  }
}
