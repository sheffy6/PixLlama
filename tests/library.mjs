import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

async function exercise(engine, phone) {
  const f = await fixture()
  f.device.effects[42] = 'Fireworks'
  f.metadata[42] = '!,Frequency,Width,,,Overlay;!,!;!;12;ix=192,pal=11,c1=102'
  f.device.effects[100] = 'Matrix rain'
  f.metadata[100] = '!,!;!;!;2'
  f.device.effects[128] = 'Sound wave'
  f.metadata[128] = '!,!;!;!;1v'
  f.device.palettes[6] = 'Party'
  f.swatches[6] = [
    [0, 215, 0, 0],
    [100, 20, 30, 40],
    [255, 255, 242, 3],
  ]
  const browser = await engine.launch()
  const options = phone ? devices['iPhone 13'] : { viewport: { width: 1366, height: 848 } }
  const page = await browser.newPage(options)
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))
  page.setDefaultTimeout(5800)
  const dialog = page.locator('dialog')
  const shot = (key) =>
    page.screenshot({ path: '/tmp/library-' + engine.name() + '-' + key + '.png', scale: 'css' })
  const press = (el) => (phone ? el.tap() : el.click())
  const click = (name, scope = page) => press(scope.getByRole('button', { name, exact: true }))
  const toggle = (name) => dialog.getByRole('switch', { name: 'Show ' + name, exact: true })
  const tiles = page.locator('.gallery .tile')
  const bounds = async () =>
    assert.deepEqual(
      await page.evaluate(() =>
        [
          'html',
          'dialog',
          '.library-list',
          '.library-tools',
          '.gallery-title',
          'aside',
          '.edit-tools',
          '.palette-list',
        ].filter((sel) => {
          const el = document.querySelector(sel)
          return el?.clientWidth && el.scrollWidth > el.clientWidth + 1
        }),
      ),
      [],
    )
  const save = async () => {
    await click('Save changes', dialog)
    await dialog.waitFor({ state: 'hidden' })
  }
  try {
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    await click('Effects')
    assert.equal(await tiles.count(), 23)
    await click('Favorite Twinklefox')
    await click('Manage effects')
    await toggle('Fireworks').waitFor()
    await bounds()
    if (phone) {
      await page.setViewportSize({ width: 320, height: 568 })
      await bounds()
      await page.setViewportSize(options.viewport)
    }
    await shot('effects')
    assert.equal(await dialog.locator('[aria-checked=true]').count(), 23)
    await click('2D', dialog)
    assert.ok(await toggle('Matrix rain').isDisabled())
    assert.ok(await toggle('Fireworks').isEnabled())
    await click('Show matching (1)', dialog)
    assert.equal(await toggle('Fireworks').getAttribute('aria-checked'), 'true')
    assert.equal(await toggle('Matrix rain').getAttribute('aria-checked'), 'false')
    await click('Audio', dialog)
    assert.equal(await dialog.getByRole('switch').count(), 1)
    await click('Show matching (1)', dialog)
    await click('Reset matching', dialog)
    await click('2D', dialog)
    assert.equal(await toggle('Fireworks').getAttribute('aria-checked'), 'true')
    await click('Reset matching', dialog)
    await click('Hidden', dialog)
    await dialog.getByRole('searchbox').fill('firew')
    assert.equal(await dialog.getByRole('switch').count(), 1)
    await click('Show matching (1)', dialog)
    assert.ok(await dialog.getByText('No matching effects.').isVisible())
    assert.ok(await dialog.getByRole('button', { name: 'Show matching (0)' }).isDisabled())
    await click('Clear search', dialog)
    await click('Shown', dialog)
    await press(toggle('Twinklefox'))
    await click('Palettes', dialog)
    assert.equal(await dialog.locator('[aria-checked=true]').count(), 15)
    await shot('palettes')
    await press(toggle('Icefire'))
    await press(toggle('Party'))
    await click('Custom', dialog)
    await dialog.getByRole('searchbox').fill('199')
    await click('Show matching (1)', dialog)
    await click('Reset matching', dialog)
    await click('Show matching (1)', dialog)
    await click('Clear search', dialog)
    await click('All', dialog)
    assert.equal(await toggle('Party').getAttribute('aria-checked'), 'true')
    assert.equal(await toggle('Icefire').getAttribute('aria-checked'), 'false')
    await save()
    await page.getByText('Fireworks', { exact: true }).first().waitFor()
    assert.equal(await tiles.count(), 23)
    assert.equal(await tiles.getByText('Twinklefox').count(), 0)
    assert.equal(f.writes.length, 0)
    const second = await browser.newPage(options)
    await second.goto(f.url)
    await click('Effects', second)
    await second.locator('.tile').getByText('Fireworks').waitFor()
    assert.equal(await second.locator('.tile').getByText('Twinklefox').count(), 0)
    await second.close()
    await page.getByRole('searchbox').fill('firew')
    await press(tiles.locator('.select'))
    await page.locator('.preview canvas[data-renderer="wled"]').waitFor()
    if (phone) await click('Controls')
    await shot('controls')
    await bounds()
    assert.equal(await page.getByLabel('Frequency').inputValue(), '192')
    await page.getByLabel('Width', { exact: true }).fill('157')
    await press(page.getByLabel('Overlay', { exact: true }))
    await click('Color palette, Rainbow')
    await dialog.getByRole('searchbox').fill('icefire')
    assert.equal(await dialog.getByText('Icefire', { exact: true }).count(), 0)
    await dialog.getByRole('searchbox').fill('party')
    await press(dialog.getByText('Party', { exact: true }))
    await click('Save scene')
    await dialog.getByRole('textbox').fill('My fireworks')
    await click('Save scene', dialog)
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(f.writes.length, 0)
    await click('Apply to lights')
    await page.locator('.toast').waitFor()
    await page.waitForFunction(() => !document.querySelector('header .apply:disabled'))
    assert.equal(f.writes.length, 1)
    const seg = f.writes[0].seg[0]
    assert.deepEqual([seg.fx, seg.pal, seg.c1, seg.o1], [42, 6, 157, true])
    await click('Color palette, Party')
    await click('Manage palettes', dialog)
    await click('Reset', dialog)
    await click('Effects', dialog)
    await click('Show all', dialog)
    assert.equal(await dialog.locator('[aria-checked=true]').count(), 26)
    await click('Reset', dialog)
    await save()
    if (phone) await click('Effects')
    assert.equal(await tiles.count(), 23)
    assert.equal(await tiles.getByText('Fireworks').count(), 0)
    assert.equal(await page.getByLabel('Favorite Twinklefox').getAttribute('aria-pressed'), 'true')
    await click('Twinklefox')
    await page.locator('.preview canvas').waitFor()
    await click('My scenes')
    await press(tiles.getByText('My fireworks'))
    await page.locator('.preview canvas[data-renderer="wled"]').waitFor()
    await click('Color palette, Party')
    await press(dialog.getByText('Icefire', { exact: true }))
    await click('Effects')
    await click('Manage effects')
    await press(toggle('Twinklefox'))
    await click('Cancel', dialog)
    await click('Discard', page.locator('dialog.draft-confirm'))
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await tiles.count(), 23)
    assert.equal(f.writes.length, 1)
    await bounds()
    assert.deepEqual(issues, [])
    console.log(engine.name(), phone ? 'phone' : 'desktop', 'Effect Library passed')
  } catch (err) {
    await shot('error')
    console.error(issues)
    throw err
  } finally {
    await browser.close()
    await f.close()
  }
}
await exercise(chromium, false)
await exercise(webkit, true)
