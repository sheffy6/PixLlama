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
    await owner('studio', { action: 'savePlaylist', revision: 0, list })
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
    if (!phone) {
      await page.setViewportSize({ width: 1024, height: 600 })
      await click('Playlists')
      const dialog = page.locator('dialog.shows')
      await dialog.locator('.show-footer').scrollIntoViewIfNeeded()
      assert.ok(
        await dialog
          .locator('.show-status .outline')
          .evaluate((el) => el.getBoundingClientRect().top >= 0),
      )
      await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    }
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
