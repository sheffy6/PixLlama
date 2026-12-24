import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'
import { call, fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const f = await fixture({ secure: true, playlist: true })
  const browser = await engine.launch()
  const phone = engine === webkit
  try {
    // Only the disposable browser fixture uses an untrusted test certificate.
    const page = await browser.newPage({
      ...(phone ? devices['iPhone 13'] : { viewport: { width: 1280, height: 840 } }),
      ignoreHTTPSErrors: true,
    })
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const click = async (name) => (phone ? button(name).tap() : button(name).click())
    const open = async () => {
      await click('Settings')
      await click('Automation')
    }
    const shot = async (name) => {
      assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
      await page.screenshot({
        path: '/tmp/automation-' + engine.name() + '-' + name + '.png',
        scale: 'css',
      })
    }
    const owner = (path, data) => call(f, 'localhost', path, { data })
    const [{ list }] = (await owner('imports')).body
    // Keep the first step running throughout the browsing and draft checks.
    list.cues[0].seconds = 120
    await owner('studio', { action: 'savePlaylist', revision: 0, list })
    const addList = async (name, revision) => {
      const cue = { ...list.cues[revision % list.cues.length], seconds: 3600 }
      const saved = await owner('studio', {
        action: 'savePlaylist',
        list: { name, repeats: 0, cues: [cue] },
        revision,
      })
      assert.equal(saved.status, 200)
    }
    const others = [
      'Festival',
      'Summer evening',
      'Winter lights',
      'Lanterns',
      'Festival · Starlight mix',
    ]
    for (const [i, name] of others.entries()) await addList(name, i + 1)
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    await open()
    await button('Create token').waitFor()
    await shot('create')
    const created = page.waitForResponse(
      (r) => r.url().endsWith('/api/automation') && r.request().method() === 'POST',
    )
    await click('Create token')
    const { token } = await (await created).json()
    await button('Copy Token').waitFor()
    const tokenField = page.getByText(token, { exact: true })
    assert.ok(await tokenField.isVisible())
    await click('Hide token')
    await button('Revoke token').waitFor()
    assert.equal(await tokenField.count(), 0)
    await page.getByText('How to connect').click()
    await shot('active')
    await click('Close')
    await click('Close')
    await open()
    await button('Revoke token').waitFor()
    assert.equal(await button('Copy Token').count(), 0)
    await click('Close')
    await click('Close')
    const send = (data) =>
      call(f, '127.0.0.1', 'control', {
        studio: false,
        headers: { Authorization: 'Bearer ' + token },
        data,
      })
    await click('Effects')
    await click('Live edit')
    await page.locator('.live-choice:not(:has(.spin))[aria-pressed=true]').waitFor()
    assert.equal((await send({ action: 'start', name: list.name })).status, 200)
    await page.getByText('Started by automation').waitFor()
    assert.equal(await button('Resume playlist').count(), 0)
    await page.locator('.live-choice[aria-pressed=false]:disabled').waitFor()
    const bar = page.locator('.show-status')
    assert.ok(await bar.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    await page.screenshot({ path: '/tmp/automation-' + engine.name() + '-bar.png', scale: 'css' })
    const writes = f.writes.length
    await click('Playlists')
    const dialog = page.locator('dialog.shows')
    const rows = dialog.locator('.saved-show')
    const title = dialog.getByLabel('Playlist name')
    await rows.last().waitFor()
    assert.equal(await title.count(), 0)
    assert.equal(await rows.count(), 6)
    assert.equal(await rows.locator('strong').last().innerText(), list.name)
    assert.equal(await rows.locator('strong').first().innerText(), others.at(-1))
    assert.ok(await rows.first().getByText('1 scene · 1 hr · Loop').isVisible())
    const active = dialog.locator('.saved-show[aria-current=true]')
    assert.ok((await active.innerText()).includes(list.name))
    assert.ok((await active.innerText()).includes('Playing'))
    assert.ok(
      await rows.last().evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight),
    )
    await shot('playlists')
    const { runId, step } = (await send()).body.playing
    assert.equal((await owner('show', { action: 'pause', runId, step })).status, 200)
    await active.getByText(/Paused/).waitFor()
    assert.equal(await rows.count(), 6)
    await click('Open playlist Festival')
    assert.equal(await title.inputValue(), 'Festival')
    await title.fill('A draft')
    await click('All playlists')
    await click('Cancel')
    assert.equal(await title.inputValue(), 'A draft')
    await click('All playlists')
    await click('Discard')
    await rows.last().waitFor()
    // Changes from a second device appear on return to the foreground.
    const longName = 'A'.repeat(50)
    await addList(longName, 6)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await button('Open playlist ' + longName).waitFor()
    assert.equal(await rows.count(), 7)
    if (phone) await page.setViewportSize({ width: 320, height: 568 })
    await shot('long-title')
    assert.ok(
      await rows.evaluateAll((items) =>
        items.every(
          (row) => row.scrollWidth <= row.clientWidth + 1 && row.scrollHeight <= row.clientHeight + 1,
        ),
      ),
    )
    await click('Open playlist ' + list.name)
    assert.equal(await title.inputValue(), list.name)
    await button('Save for next play').waitFor()
    // Fill the rest of the server library while a different device has an editor open.
    for (let n = 8; n <= 32; n++) await addList('Show ' + n, n - 1)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    assert.equal(await title.inputValue(), list.name)
    if (!phone) {
      await page.setViewportSize({ width: 1024, height: 600 })
      await dialog.locator('.show-footer').scrollIntoViewIfNeeded()
      assert.ok(
        await dialog
          .locator('.show-status .outline')
          .evaluate((el) => el.getBoundingClientRect().top >= 0),
      )
    }
    await dialog.getByRole('button', { name: 'All playlists' }).click()
    await button('Open playlist Show 32').waitFor()
    assert.equal(await rows.count(), 32)
    await active.waitFor()
    await click('Open playlist Show 32')
    assert.equal(await title.inputValue(), 'Show 32')
    await click('All playlists')
    await click('Open playlist ' + list.name)
    await click('All playlists')
    assert.ok(await active.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight + 1))
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    if (phone) await page.setViewportSize(devices['iPhone 13'].viewport)
    assert.equal(f.writes.length, writes, 'Browsing, editing and discarding never change the lights')
    const stopped = await send({ action: 'stop' })
    assert.equal(stopped.status, 200)
    assert.equal(stopped.body.offConfirmed, true)
    await button('Turn lights on').waitFor({ state: 'attached' })
    assert.equal(f.device.state.on, false)
    await open()
    await click('Revoke token')
    await click('Revoke token')
    await button('Create token').waitFor()
    assert.equal((await send()).status, 401)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'automation controls, remote playback and power status passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
