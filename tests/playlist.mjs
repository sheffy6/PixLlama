import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const phone = engine === webkit
  const f = await fixture({ playlist: true })
  const browser = await engine.launch()
  try {
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1366, height: 768 } },
    )
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const tap = (name) => (phone ? button(name).tap() : button(name).click())
    const shot = async (name) => {
      await page.waitForTimeout(100)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await page.screenshot({ path: '/tmp/list-' + engine.name() + '-' + name + '.png', scale: 'css' })
    }
    await page.goto(f.url)
    await tap('Effects')
    const bar = page.getByRole('region', { name: 'Playlist' })
    await bar.getByText('Demo loop').waitFor()
    await bar.getByText('Now · Ocean').waitFor()
    await shot('preview')
    await tap('Now playing')
    await page.getByText('Connected', { exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Ocean' }).waitFor()
    assert.equal(await bar.locator('b').count(), 0)
    f.device.state.ps = 11
    f.peek.notify()
    await page.getByRole('heading', { name: 'Sunset' }).waitFor()
    await bar.getByText(/Next · Ember/).waitFor()
    await bar.getByText(/in ~\d+s/).waitFor()
    assert.ok(await bar.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
    await shot('playing')
    assert.equal(f.writes.length, 0)
    await tap('Pause playlist')
    await bar.getByText('Manual override').waitFor()
    await shot('override')
    assert.equal(f.device.state.pl, -1)
    await tap('Resume playlist')
    await page.getByRole('heading', { name: 'Ocean' }).waitFor()
    await tap('Back to preview')
    await tap('Apply to lights')
    await bar.getByText('Manual override').waitFor()
    await page.reload()
    await tap('Effects')
    await tap('Resume playlist')
    await button('Pause playlist').waitFor()
    await tap('Live edit')
    await button('Resume playlist').waitFor()
    await tap('Resume playlist')
    await button('Pause playlist').waitFor()
    assert.equal(await button('Preview').getAttribute('aria-pressed'), 'true')
    assert.equal(f.device.state.pl, 42)
    assert.equal(f.writes.filter((d) => d.ps === 42).length, 3)
    if (phone) {
      await page.setViewportSize({ width: 320, height: 600 })
      await shot('small')
    }
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'playlist, countdown, pause, apply, reload, Live and resume passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
