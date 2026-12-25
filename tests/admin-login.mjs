import { chromium, webkit, devices } from 'playwright'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { call, fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const f = await fixture({ secure: true })
  const browser = await engine.launch()
  try {
    const phone = engine === webkit
    const options = {
      ignoreHTTPSErrors: true,
      ...(phone ? devices['iPhone 13'] : { viewport: { width: 1200, height: 850 } }),
    }
    const url = f.url.replace('localhost', '127.0.0.1')
    const errors = []
    const password = randomBytes(24).toString('base64url')
    const next = randomBytes(24).toString('base64url')
    const tab = async (context, link = url) => {
      const page = await context.newPage()
      page.setDefaultTimeout(7000)
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(link)
      return page
    }
    const button = (page, name) => page.getByRole('button', { name, exact: true })
    const field = (page, name) => page.getByLabel(name, { exact: true })
    const hit = (loc) => (phone ? loc.tap() : loc.click())
    const press = (page, name) => hit(button(page, name))
    const shot = async (page, name) => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.ok(
        await page
          .locator('dialog,.access-card')
          .first()
          .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      )
      await page.screenshot({
        path: '/tmp/pixllama-login-' + engine.name() + '-' + name + '.png',
        scale: 'css',
      })
    }
    const focus = async (page) => {
      await page.bringToFront()
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    }
    const login = async (page, value) => {
      await field(page, 'Admin password').fill(value)
      await press(page, 'Sign in')
    }
    const invite = async (role) =>
      (await call(f, 'localhost', 'invite', { data: { role } })).body.urls[0]
    const original = await browser.newContext(options)
    const admin = await tab(original, await invite('admin'))
    await field(admin, 'Device name').fill('Original')
    await press(admin, 'Pair device')
    await press(admin, 'Settings')
    await press(admin, 'Admin sign-in')
    await field(admin, 'New password').waitFor()
    await shot(admin, 'setup')
    const other = await browser.newContext(options)
    const waiting = await tab(other)
    await waiting.getByRole('heading', { name: 'Pairing required' }).waitFor()
    await admin.bringToFront()
    await field(admin, 'New password').fill(password)
    await field(admin, 'Confirm password').fill(next)
    await press(admin, 'Set admin password')
    await admin.getByText('The passwords don’t match.').waitFor()
    await field(admin, 'Confirm password').fill(password)
    await press(admin, 'Set admin password')
    await admin.getByText('Admin password saved').waitFor()
    await admin.getByText(url, { exact: true }).waitFor()
    await admin.close()
    await focus(waiting)
    await field(waiting, 'Admin password').waitFor()
    const httpEntry = url.replace('https:', 'http:')
    const page = await tab(other, httpEntry + '/?next=unused#pair=unused')
    await field(page, 'Admin password').waitFor()
    assert.equal(new URL(page.url()).origin, url)
    assert.equal(new URL(page.url()).search, '')
    assert.equal(new URL(page.url()).hash, '')
    assert.equal(await page.getByRole('checkbox').isChecked(), false)
    await hit(page.getByRole('checkbox'))
    await field(page, 'Browser name').fill('Second browser')
    await shot(page, 'signin')
    await press(page, 'Show admin password')
    assert.equal(await field(page, 'Admin password').getAttribute('type'), 'text')
    await press(page, 'Hide admin password')
    await login(page, next)
    await page.getByText('Incorrect admin password.').waitFor()
    await login(page, password)
    await button(page, 'Settings').waitFor()
    assert.ok(
      (await other.cookies()).some(
        (c) =>
          c.secure &&
          c.httpOnly &&
          c.sameSite === 'Strict' &&
          c.expires > Date.now() / 1000 + 29 * 86400,
      ),
    )
    await page.close()
    await focus(waiting)
    await button(waiting, 'Settings').waitFor()
    await waiting.close()
    const reopened = await tab(other, httpEntry)
    assert.equal(new URL(reopened.url()).origin, url)
    const drafts = () =>
      reopened.evaluate(() =>
        Object.keys(sessionStorage).filter((key) => key.startsWith('pixllama:draft:')),
      )
    await press(reopened, 'Patterns')
    await press(reopened, 'Winter frost')
    assert.ok((await drafts()).length)
    await press(reopened, 'Settings')
    await button(reopened, 'Sign out').waitFor()
    await shot(reopened, 'settings')
    await press(reopened, 'Network')
    await reopened.getByRole('img', { name: 'QR code to open PixLlama' }).waitFor()
    assert.equal(await reopened.getByRole('link', { name: url }).getAttribute('href'), url)
    assert.equal(await button(reopened, 'Change ports').count(), 0)
    await shot(reopened, 'network')
    await press(reopened, 'Back to Settings')
    await press(reopened, 'Sign out')
    await field(reopened, 'Admin password').waitFor()
    assert.deepEqual(await drafts(), [])
    await login(reopened, password)
    const host = await tab(await browser.newContext(options), f.url)
    await press(host, 'Settings')
    await press(host, 'Network')
    await press(host, 'Change ports')
    await field(host, 'HTTP redirect port').fill(new URL(f.url).port)
    await press(host, 'Save ports')
    await host.getByRole('alert').filter({ hasText: 'different ports' }).waitFor()
    await shot(host, 'ports')
    await field(host, 'HTTP redirect port').fill('0')
    await field(host, 'HTTPS port').fill('18443')
    await press(host, 'Save ports')
    await host.getByText('Saved for the next restart').waitFor()
    await shot(host, 'pending')
    await press(host, 'Discard changes')
    await button(host, 'Discard changes').waitFor({ state: 'hidden' })
    await host.close()
    await reopened.bringToFront()
    await press(reopened, 'Settings')
    await press(reopened, 'Admin sign-in')
    await field(reopened, 'Current password').waitFor()
    await shot(reopened, 'change')
    await field(reopened, 'Current password').fill(password)
    await field(reopened, 'New password').fill(next)
    await field(reopened, 'Confirm password').fill(next)
    await press(reopened, 'Change password')
    await field(reopened, 'Admin password').waitFor()
    await login(reopened, next)
    await button(reopened, 'Settings').waitFor()
    const kept = await tab(original)
    await press(kept, 'Settings')
    await press(kept.getByRole('dialog'), 'Trusted devices')
    await kept.getByText(/Admin sign-in · Until/).waitFor()
    const family = await tab(await browser.newContext(options), await invite('family'))
    await field(family, 'Device name').fill('Family')
    await press(family, 'Pair device')
    await press(family, 'Settings')
    await button(family, 'Unpair').waitFor()
    assert.equal(await button(family, 'Admin sign-in').count(), 0)
    const fresh = await fixture({ secure: true, setup: true })
    try {
      const owner = await tab(await browser.newContext(options), fresh.url)
      await press(owner, 'Get started')
      await hit(owner.getByText('Demo strip'))
      await press(owner, 'Connect controller')
      await press(owner, 'Use sample house')
      await press(owner, 'Admin sign-in')
      const initial = randomBytes(24).toString('base64url')
      await field(owner, 'New password').fill(initial)
      await field(owner, 'Confirm password').fill(initial)
      await press(owner, 'Set admin password')
      const address = fresh.url.replace('localhost', '127.0.0.1')
      await owner.getByText(address, { exact: true }).waitFor()
      await press(owner, 'Back to setup')
      await press(owner, 'Open PixLlama')
      await owner.getByRole('dialog').waitFor({ state: 'hidden' })
      await owner.close()
      const device = await tab(await browser.newContext(options), address)
      await login(device, initial)
      await press(device, 'Settings')
      await button(device, 'Admin sign-in').waitFor()
      assert.equal(fresh.writes.length, 0)
    } finally {
      await fresh.close()
    }
    assert.equal(f.writes.length, 0)
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      'admin setup, sign-in, remembering, new and existing tabs, rotation and family pairing passed',
    )
  } finally {
    await browser.close()
    await f.close()
  }
}
