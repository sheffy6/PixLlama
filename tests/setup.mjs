import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const f = await fixture({ setup: true })
  const browser = await engine.launch()
  const phone = engine === webkit
  try {
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1366, height: 870 } },
    )
    page.setDefaultTimeout(5000)
    const issues = []
    page.on('pageerror', (e) => issues.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const tap = (name) => (phone ? button(name).tap() : button(name).click())
    const dialog = page.locator('dialog')
    const shot = async (key) => {
      assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), key)
      await page.screenshot({ path: '/tmp/setup-' + engine.name() + '-' + key + '.png', scale: 'css' })
    }
    await page.goto(f.url)
    await button('Get started').waitFor()
    await dialog.locator('.photo img').evaluate((img) => img.decode())
    await shot('start')
    await tap('Get started')
    await dialog.getByText('Demo strip').waitFor()
    await shot('find')
    const address = page.getByLabel('Controller address')
    await address.fill('unknown.local')
    await tap('Check')
    await dialog.getByRole('alert').waitFor()
    await dialog.getByText('Demo strip').click()
    await button('Connect controller').waitFor()
    await shot('probe')
    await tap('Connect controller')
    await tap('Trace the sample house')
    await tap('Save layout')
    await button('Open PixLlama').waitFor()
    await shot('ready')
    await tap('Pair a device')
    await dialog.getByText('This computer').waitFor()
    await tap('Close')
    await tap('Open PixLlama')
    await page.locator('.status.online').waitFor()
    await page.reload()
    await page.locator('.status.online').waitFor()
    await tap('Settings')
    await button('Change controller').waitFor()
    await shot('settings')
    await tap('Disconnect')
    await button('Connect WLED').waitFor()
    await tap('Run setup again')
    await tap('Explore the demo')
    await page.reload()
    await page.locator('.status.offline').waitFor()
    await button('Explore effects').waitFor()
    assert.equal(f.peek.clients.size, 0)
    await tap('Explore effects')
    await button('Preview').waitFor()
    await tap('PixLlama home')
    await button('Explore effects').waitFor()
    await tap('Settings')
    await tap('Connect WLED')
    await address.fill('demo.local')
    await tap('Check')
    await tap('Connect controller')
    await button('Disconnect').waitFor()
    await tap('Close')
    await page.locator('.status.online').waitFor()
    assert.equal(f.writes.length, 0)
    assert.deepEqual(issues, [])
    console.log(engine.name(), 'onboarding, preview mode and Settings passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
