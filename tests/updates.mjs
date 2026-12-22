import { chromium, devices, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { manager } from '../updates/manager.mjs'
import { fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const dir = await mkdtemp(join(tmpdir(), 'updates-ui-'))
  let idle = false
  const updater = manager({
    dataDir: dir,
    initial: { tag: 'v1.1.0', seq: 1 },
    worker: { start: async () => {}, stop: async () => {}, freeze: async () => idle, unfreeze() {} },
    find: async (_, unstable) => ({
      tag: unstable ? 'v1.1.1-unstable.123' : 'v1.1.1',
      notes: 'Release notes <script> example. ' + 'LongWord'.repeat(16),
      seq: 123,
      hash: 'a'.repeat(64),
    }),
    stage: (root) => mkdtemp(join(root, 'build-')),
  })
  const f = await fixture({ updates: { request: updater.request, blocked: () => false } })
  const browser = await engine.launch()
  try {
    const phone = engine === webkit
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1280, height: 820 } },
    )
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(9000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const hit = (loc) => (phone ? loc.tap() : loc.click())
    const click = (name) => hit(button(name))
    const toggle = (name) => page.getByRole('switch', { name })
    const auto = toggle('Automatic updates')
    const preview = toggle('Include unstable builds')
    const shot = async (name) => {
      assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
      await page.screenshot({
        path: '/tmp/pixllama-updates-' + engine.name() + '-' + name + '.png',
        scale: 'css',
      })
    }
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    await click('Settings')
    await click('Software updates')
    assert.equal(await auto.getAttribute('aria-checked'), 'false')
    assert.equal(await preview.getAttribute('aria-checked'), 'false')
    await shot('initial')
    await click('Check for updates')
    await button('Update to v1.1.1').waitFor()
    await hit(preview)
    await button('Update to v1.1.1-unstable.123').waitFor()
    assert.equal(await auto.getAttribute('aria-checked'), 'false')
    await hit(page.getByText('What’s new in', { exact: false }))
    await page.getByText(/Release notes <script>/).waitFor()
    await shot('available')
    await click('Update to v1.1.1-unstable.123')
    await button('Cancel pending change').waitFor()
    await click('Cancel pending change')
    await hit(preview)
    await button('Update to v1.1.1').waitFor()
    idle = true
    await hit(auto)
    await button('Reload PixLlama').waitFor()
    await shot('installed')
    await click('Restore previous version')
    await click('Restore v1.1.0')
    await page.getByText('Previous version restored.', { exact: false }).waitFor()
    assert.equal(await auto.getAttribute('aria-checked'), 'false')
    assert.equal(f.writes.length, 0)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'software updates, preview, idle queue, automatic and restore passed')
  } finally {
    await browser.close()
    await f.close()
    await rm(dir, { recursive: true, force: true })
  }
}
