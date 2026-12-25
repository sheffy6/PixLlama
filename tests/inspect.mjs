import { chromium, webkit, devices } from 'playwright'
import { fixture } from './fixture.mjs'
const f = await fixture()
try {
  for (const [engine, settings, name] of [
    [chromium, { viewport: { width: 1440, height: 975 } }, 'desktop'],
    [webkit, { ...devices['iPhone 13'], deviceScaleFactor: 2 }, 'mobile'],
  ]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage(settings)
      page.on('pageerror', (err) => console.log('Error', err))
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.log('Console', msg.text())
      })
      await page.goto(f.url)
      await page.waitForTimeout(850)
      await page.screenshot({ path: '/tmp/pixllama-' + name + '.png', scale: 'css' })
      await page.getByRole('button', { name: 'Effects', exact: true }).click()
      if (name === 'mobile') {
        await page.getByText('Controls', { exact: true }).tap()
        await page.screenshot({ path: '/tmp/pixllama-mobile-controls.png', scale: 'css' })
      }
      if (name === 'mobile') await page.getByRole('button', { name: 'Photo and layout' }).tap()
      await page.getByRole('button', { name: 'Edit layout' }).click({ timeout: 3000 })
      await page.waitForTimeout(350)
      await page.screenshot({ path: '/tmp/pixllama-' + name + '-edit.png', scale: 'css' })
    } finally {
      await browser.close()
    }
  }
} finally {
  await f.close()
}
