import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

async function exercise(engine, phone) {
  const f = await fixture()
  const browser = await engine.launch()
  try {
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1300, height: 960 } },
    )
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const tap = async (name) => (phone ? btn(name).tap() : btn(name).click())
    const slider = page.getByRole('slider', { name: 'Brightness' })
    const idle = () => page.locator('.live-choice:not(:has(.spin))[aria-pressed=true]').waitFor()
    const applied = async (fn) => {
      const res = page.waitForResponse((r) => r.url() === f.url + '/api/apply')
      await fn()
      assert.ok((await res).ok())
      await idle()
    }
    page.setDefaultTimeout(5000)
    await page.goto(f.url)
    await tap('Effects')
    await page.locator('.status.online').waitFor()
    assert.equal(await btn('Preview').getAttribute('aria-pressed'), 'true')
    if (phone) await tap('Controls')
    await slider.fill('53')
    assert.equal(f.writes.length, 0)
    await applied(() => tap('Live edit'))
    assert.equal(f.writes[0].bri, 135)
    await applied(() => slider.fill('42'))
    assert.equal(f.writes.at(-1).bri, 107)
    await page.screenshot({ path: '/tmp/live-' + engine.name() + '.png', scale: 'css' })
    if (phone) await tap('Effects')
    await applied(() => tap('Running'))
    assert.equal(f.writes.at(-1).seg[0].fx, 15)
    if (phone) await tap('Controls')

    // Deliberately hold one server response to test rapid edits.
    let release
    const held = new Promise((r) => (release = r))
    await page.route(
      '**/api/apply',
      async (route) => {
        await held
        await route.continue()
      },
      { times: 1 },
    )
    const start = f.writes.length
    const first = page.waitForRequest('**/api/apply')
    await slider.fill('66')
    await first
    for (const v of [67, 68, 70, 77, 80]) await slider.fill(String(v))
    const final = page.waitForResponse(
      (r) => r.url().endsWith('/api/apply') && r.request().postDataJSON().look.bri === 80,
    )
    release()
    await final
    await idle()
    assert.equal(f.writes.length, start + 2)
    assert.equal(f.writes.at(-1).bri, 204)
    // Stop while a write is in flight. The pending edit must never run.
    let finish
    const suspended = new Promise((r) => (finish = r))
    await page.route(
      '**/api/apply',
      async (route) => {
        await suspended
        await route.continue()
      },
      { times: 1 },
    )
    const pending = page.waitForRequest('**/api/apply')
    await slider.fill('52')
    await pending
    await slider.fill('49')
    await tap('Stop live')
    finish()
    await page.locator('header .apply:enabled').waitFor()
    await slider.fill('30')
    await page.waitForTimeout(200)
    assert.equal(f.writes.length, start + 3)
    assert.equal(f.writes.at(-1).bri, 133)
    await applied(() => tap('Live edit'))
    await tap('Turn lights off')
    await btn('Turn lights on').waitFor()
    assert.equal(await btn('Preview').getAttribute('aria-pressed'), 'true')
    await slider.fill('28')
    await page.waitForTimeout(200)
    assert.equal(f.writes.at(-1).on, false)
    f.device.state.seg[0].grp = 3
    await tap('Live edit')
    await page.getByRole('alert').waitFor()
    assert.match(await page.getByRole('alert').innerText(), /Live edit stopped/)
    assert.equal(await btn('Preview').getAttribute('aria-pressed'), 'true')
    console.log(engine.name(), 'live controls passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
await exercise(chromium, false)
await exercise(webkit, true)
