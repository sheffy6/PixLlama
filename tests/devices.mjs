import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'
import { fixture } from './fixture.mjs'

const f = await fixture({ secure: true })
const desktop = await chromium.launch()
const mobile = await webkit.launch()
try {
  // Only this disposable, loopback-only fixture uses a self-signed test identity.
  // Tests in trust.test.mjs verify the TLS chain and hostnames explicitly.
  const mac = await desktop.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 850 } })
  const phone = await mobile.newPage({ ...devices['iPhone 13'], ignoreHTTPSErrors: true })
  const guest = await mobile.newPage({ ...devices['iPhone 13'], ignoreHTTPSErrors: true })
  const errors = []
  for (const page of [mac, phone, guest]) {
    page.setDefaultTimeout(7000)
    page.on('pageerror', (e) => errors.push(e.message))
  }
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const shot = async (page, name) => {
    await page.screenshot({ path: '/tmp/trusted-' + name + '.png', scale: 'css' })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.equal(await page.locator('.brand').textContent(), 'PixLlama')
  }
  await mac.goto(f.url)
  await button(mac, 'Trusted devices').click()
  await button(mac, 'Family').waitFor()
  await mac.getByText(/can’t manage controllers, trusted devices, or automation/).waitFor()
  await shot(mac, 'owner')
  await mac.getByText('First time using HTTPS on iPhone or iPad?').click()
  const download = mac.waitForEvent('download')
  await button(mac, 'Download public certificate').click()
  assert.equal((await download).suggestedFilename(), 'Studio-CA.cer')
  await mac.getByText('First time using HTTPS on iPhone or iPad?').click()
  async function code() {
    const response = mac.waitForResponse('**/api/invite')
    await button(mac, 'Create pairing code').click()
    await mac.getByRole('img', { name: 'Single-use pairing code' }).waitFor()
    return (await (await response).json()).urls[0]
  }
  const canceled = await code()
  await button(mac, 'Cancel pairing').click()
  await button(mac, 'Create pairing code').waitFor()
  await phone.goto(canceled)
  const fill = async (page, name) => {
    await page.getByRole('textbox', { name: 'Device name' }).fill(name)
    assert.ok(!new URL(page.url()).hash)
    await button(page, 'Pair device').tap()
  }
  await fill(phone, 'Kitchen')
  await phone.getByText(/expired or was already used/).waitFor()
  const family = await code()
  await phone.goto(family)
  await phone.getByRole('alert').waitFor({ state: 'hidden' })
  // A fresh scan in the same Safari tab is a hash-only navigation.
  await phone.getByRole('textbox', { name: 'Device name' }).waitFor()
  await shot(phone, 'family')
  await fill(phone, 'Kitchen')
  await button(phone, 'Now playing').waitFor()
  assert.equal(await button(phone, 'Trusted devices').count(), 0)
  await button(phone, 'Settings').tap()
  await phone
    .getByRole('dialog')
    .getByRole('button', { name: /Edit layout/ })
    .waitFor()
  for (const name of ['Trusted devices', 'Automation', 'Connect WLED', 'Change controller'])
    assert.equal(await button(phone, name).count(), 0)
  await button(phone, 'Close').tap()
  assert.equal(await phone.evaluate(() => document.cookie), '')
  const entries = await phone.context().cookies()
  assert.ok(entries.some((c) => c.secure && c.httpOnly && c.sameSite === 'Strict'))
  await phone.reload()
  await button(phone, 'Now playing').tap()
  await phone.getByText('Connected', { exact: true }).waitFor()
  await button(mac, 'Remove Kitchen').waitFor()
  await button(mac, 'Guest').click()
  const link = await code()
  await guest.goto(link)
  await fill(guest, 'Visitor')
  await button(guest, 'Turn off').waitFor()
  await shot(guest, 'guest')
  await button(mac, 'Remove Visitor').waitFor()
  await shot(mac, 'paired')
  await button(mac, 'Remove Kitchen').click()
  await button(mac, 'Remove access').click()
  await phone.getByRole('heading', { name: 'Pairing required' }).waitFor()
  await shot(phone, 'unpaired')
  assert.equal(await phone.locator('.preview').count(), 0)
  assert.equal(f.writes.length, 0)
  await guest.getByRole('slider', { name: 'Brightness' }).fill('31')
  await button(guest, 'Set brightness').tap()
  await guest.getByText('31%', { exact: true }).waitFor()
  await button(guest, 'Turn off').tap()
  assert.equal(f.device.state.bri, 79)
  await button(guest, 'Turn on').waitFor()
  assert.equal(f.device.state.on, false)
  await button(guest, 'Unpair').tap()
  await button(guest, 'Confirm unpair').tap()
  await guest.getByRole('heading', { name: 'Pairing required' }).waitFor()
  await guest.reload()
  await guest.getByRole('heading', { name: 'Pairing required' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Owner, family and guest browser pairing passed')
} finally {
  await desktop.close()
  await mobile.close()
  await f.close()
}
