import assert from 'node:assert/strict'
import { chromium, devices, webkit } from 'playwright'
import { call, fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const f = await fixture({ secure: true, playlist: true })
  const browser = await engine.launch()
  const phone = engine === webkit
  const page = await browser.newPage({
    ...(phone ? devices['iPhone 13'] : { viewport: { width: 1340, height: 820 } }),
    ignoreHTTPSErrors: true,
  })
  page.setDefaultTimeout(6500)
  const issues = []
  page.on('pageerror', (err) => issues.push(err.message))
  const shot = (name) =>
    page.screenshot({ path: '/tmp/px050-' + engine.name() + '-' + name + '.png', scale: 'css' })
  const dialog = page.locator('dialog.shows')
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const tap = (name, scope) => (phone ? button(name, scope).tap() : button(name, scope).click())
  const fit = async () => {
    // Allow the photo ResizeObserver to update its canvas after rotation.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const overflow = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'html, header .shell, dialog, .show-footer, .show-status, .schedule-hold, .playing-panel, .quick-picks, .preview, .overlay, .mode, .edit-tools',
        ),
      )
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
    )
    assert.deepEqual(overflow, [], JSON.stringify([page.viewportSize(), overflow]))
  }
  const owner = async (path, data) => {
    const result = await call(f, 'localhost', path, { data })
    assert.equal(result.status, 200)
    return result.body
  }
  try {
    const { token } = await owner('automation', { action: 'create' })
    const send = async (data) => {
      const r = await call(f, '127.0.0.1', 'control', {
        studio: false,
        headers: { Authorization: 'Bearer ' + token },
        data,
      })
      assert.equal(r.status, 200, r.body.error)
      return r.body
    }
    const [{ list }] = await owner('imports')
    const names = ['Winter', 'Halloween', 'A'.repeat(50)]
    for (const [revision, name] of names.entries()) {
      await owner('studio', {
        action: 'savePlaylist',
        revision,
        list: {
          name,
          repeats: 0,
          cues: [{ ...list.cues[revision], seconds: 180 }],
        },
      })
    }
    const { playing } = await send({ action: 'start', name: 'Winter' })
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    await page.getByText('Started by automation').waitFor()
    await tap('Pause playlist')
    await button('Resume playlist').waitFor()
    await tap('Playlists')
    await tap('Open playlist Halloween', dialog)
    await dialog.getByText('Winter is paused').waitFor()
    const title = dialog.getByLabel('Playlist name')
    await title.fill('Draft')
    assert.ok(await button('Switch to Draft', dialog).isDisabled())
    await tap('All playlists', dialog)
    await tap('Discard')
    await tap('Open playlist Halloween', dialog)
    await tap('Play playlist preview', dialog)
    await tap('Pause playlist preview', dialog)
    assert.equal(f.writes.length, 1)
    await button('Switch to Halloween', dialog).scrollIntoViewIfNeeded()
    await fit()
    await shot('switch')
    await tap('Switch to Halloween', dialog)
    await dialog.getByText('Halloween is playing').waitFor()
    await dialog.getByLabel('Manual override duration').waitFor()
    await fit()
    await tap('Close', dialog)
    const duration = page.getByLabel('Manual override duration')
    assert.equal(await duration.inputValue(), 'next')
    await duration.selectOption('15')
    await page.getByText(/Winter paused · Resumes in/).waitFor()
    await fit()
    await shot('override')
    if (phone) {
      await page.setViewportSize({ width: 320, height: 568 })
      await fit()
      await shot('small')
      await page.setViewportSize(devices['iPhone 13'].viewport)
    }
    assert.equal((await send()).playing.runId, playing.runId)
    await page.reload()
    await page.getByText(/Winter paused · Resumes in/).waitFor()
    assert.equal(await duration.inputValue(), '15')
    await tap('Switch to ' + names[2], page.locator('.quick-picks'))
    await page.locator('.show-status').getByText(names[2]).waitFor()
    await fit()
    assert.equal(await duration.inputValue(), '15')
    await tap('Resume scheduled playlist')
    await page.getByText('Started by automation').waitFor()
    assert.equal((await send()).playing.runId, playing.runId)
    await tap('Effects')
    await page.locator('.preview canvas').waitFor()
    await shot('editing')
    if (phone) {
      for (const name of ['Preview', 'Live edit', 'Collapse preview', 'Photo and layout']) {
        const box = await button(name).boundingBox()
        assert.ok(box.width >= 44 && box.height >= 44, name)
      }
      const gallery = page.locator('.gallery')
      const top = (await gallery.boundingBox()).y
      await tap('Collapse preview')
      assert.equal(await page.locator('.preview canvas').count(), 0)
      assert.ok(top - (await gallery.boundingBox()).y > 100)
      await fit()
      await shot('folded')
      await tap('Controls')
      await tap('Show preview')
      await page.locator('.preview canvas').waitFor()
      await tap('Effects')
    }
    assert.equal(f.writes.length, 4)
    await tap('Apply to lights')
    await duration.waitFor()
    await duration.selectOption('manual')
    await page.waitForFunction(() => document.querySelector('.schedule-hold select')?.value === 'manual')
    await tap('Home')
    await fit()
    await shot('manual')
    assert.ok(f.writes.every((w) => w.on !== false))
    const result = await send({ action: 'stop', runId: playing.runId })
    assert.ok(result.offConfirmed)
    await duration.waitFor({ state: 'hidden' })
    assert.equal(f.device.state.on, false)
    assert.deepEqual(issues, [])
    console.log(engine.name(), 'seamless switching and scheduled overrides passed')
  } catch (e) {
    await shot('error')
    throw e
  } finally {
    await browser.close()
    await f.close()
  }
}
