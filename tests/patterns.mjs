import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

async function exercise(engine, phone) {
  const f = await fixture()
  const browser = await engine.launch()
  try {
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1420, height: 960 } },
    )
    page.setDefaultTimeout(4500)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const press = (loc) => (phone ? loc.tap() : loc.click())
    const tap = (name) => press(btn(name))
    const apply = async (name) => {
      const res = page.waitForResponse('**/api/apply')
      await tap(name)
      assert.ok((await res).ok())
      await page.locator('.live-choice:not(:has(.spin))').waitFor()
    }
    const screenshot = async (name) => {
      await page.waitForTimeout(250)
      await page.screenshot({
        path: '/tmp/pattern-' + name + '-' + engine.name() + '.png',
        scale: 'css',
      })
    }
    await page.goto(f.url)
    await tap('Effects')
    await page.locator('.status.online').waitFor()
    if (phone) await tap('Photo and layout')
    await tap('Edit layout')
    await page.getByLabel('LED spacing in inches').fill('4')
    await tap('Save layout')
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await tap('Patterns')
    const size = page.getByRole('textbox', { name: 'Group size' })
    const summary = page.locator('.repeat-heading')
    await btn('Feet').waitFor()
    await screenshot('top')
    await tap('Downlights')
    assert.match(await summary.innerText(), /6 LEDs · 24 in/)
    const strip = page.locator('.lamp-line span')
    const box = await strip.boundingBox()
    const position = { x: (box.width * 3) / (phone ? 24 : 48), y: box.height / 2 }
    if (phone) await strip.tap({ position })
    else await strip.click({ position })
    assert.equal(await size.inputValue(), '5')
    await tap('Group 1, Warm white, 1 LED')
    await tap('Inches')
    assert.equal(await size.inputValue(), '4')
    await size.fill('11.8')
    await size.press('Enter')
    assert.equal(await size.inputValue(), '12')
    await tap('Feet')
    await size.fill('3')
    await size.press('Enter')
    await tap('LEDs')
    assert.equal(await size.inputValue(), '9')
    await tap('One more LED')
    await tap('One fewer LED')
    await tap('Blue')
    await screenshot('edit')
    await tap('Duplicate group')
    await tap('Gold')
    await tap('Move left')
    assert.ok(await btn('Group 1, Gold, 9 LEDs').isVisible())
    await tap('Remove group')
    await tap('Undo')
    assert.ok(await btn('Group 1, Gold, 9 LEDs').isVisible())
    await tap('Add group')
    await tap('Off')
    await page.getByLabel('Custom color').fill('#12abcd')
    await btn('Group 2, #12ABCD, 9 LEDs').waitFor()
    await page.getByRole('slider', { name: 'Brightness' }).fill('41')
    assert.match(await summary.innerText(), /32 LEDs · 128 in/)
    await tap('Save scene')
    const modal = page.locator('dialog')
    await modal.getByRole('textbox').fill('My roof')
    await press(modal.getByRole('button', { name: 'Save scene' }))
    await modal.waitFor({ state: 'hidden' })
    await page.reload()
    await page.locator('.status.online').waitFor()
    await tap('My scenes')
    await tap('My roof Pattern')
    await btn('Group 2, #12ABCD, 9 LEDs').waitFor()
    assert.equal(await page.getByRole('slider', { name: 'Brightness' }).inputValue(), '41')
    await tap('One more LED')
    await screenshot('actions')
    await tap('Update scene')
    assert.equal(await modal.getByRole('textbox').inputValue(), 'My roof')
    await modal.getByRole('textbox').fill('Roof lights')
    await press(modal.getByRole('button', { name: 'Update scene' }))
    await modal.waitFor({ state: 'hidden' })
    await tap('My scenes')
    assert.equal(await page.locator('.tile.scene').count(), 1)
    await press(page.locator('.tile.scene strong').getByText('Roof lights'))
    await btn('Group 1, Gold, 10 LEDs').waitFor()
    await tap('One fewer LED')
    await tap('Save as new')
    await modal.getByRole('textbox').fill('Second roof')
    await press(modal.getByRole('button', { name: 'Save scene' }))
    await modal.waitFor({ state: 'hidden' })
    await page.reload()
    await page.locator('.status.online').waitFor()
    await tap('My scenes')
    await page.locator('.tile.scene').nth(1).waitFor()
    assert.deepEqual(await page.locator('.tile.scene strong').allTextContents(), [
      'Second roof',
      'Roof lights',
    ])
    await tap('Second roof Pattern')
    await btn('Group 1, Gold, 9 LEDs').waitFor()
    // Another browser edits the same scene while this one has the dialog open.
    await tap('Update scene')
    const headers = { 'X-PixLlama': 'studio' }
    const url = f.url + '/api/studio'
    const project = async () => (await page.request.get(url, { headers })).json()
    const before = await project()
    const other = await page.request.post(url, {
      headers,
      data: {
        ...before.scenes[0],
        action: 'updateScene',
        name: 'Other browser',
        revision: before.revision,
      },
    })
    assert.ok(other.ok())
    await press(modal.getByRole('button', { name: 'Update scene' }))
    await modal.getByText(/Another device changed/).waitFor()
    await press(modal.getByRole('button', { name: 'Save as new' }))
    assert.equal(await modal.getByRole('textbox').inputValue(), '')
    assert.equal((await project()).scenes.length, 2)
    await modal.getByRole('textbox').fill('My draft')
    await press(modal.getByRole('button', { name: 'Save scene' }))
    await modal.waitFor({ state: 'hidden' })
    assert.deepEqual(
      (await project()).scenes.map((s) => s.name),
      ['My draft', 'Other browser', 'Roof lights'],
    )
    assert.equal(f.writes.length, 0)
    await apply('Live edit')
    assert.equal(f.lamps[9], '12abcd')
    await apply('Winter frost')
    assert.equal(f.lamps[0], '275aff')
    await apply('Holiday lights')
    assert.equal(f.device.state.seg[0].fx, 84)
    assert.equal(f.device.state.seg[0].frz, false)
    await apply('Candy cane')
    assert.equal(f.device.state.seg[0].fx, 83)
    const writes = f.writes.length
    await tap('Effects')
    await tap('Patterns')
    await tap('Effects')
    await page.waitForTimeout(350)
    assert.equal(f.writes.length, writes)
    assert.equal(f.device.state.seg[0].fx, 83)
    await apply('Twinklefox')
    assert.equal(f.device.state.seg[0].fx, 80)
    await tap('Preview')
    await tap('Patterns')
    for (const width of phone
      ? [320, 357, 375, 390, 430, 601, 768]
      : [841, 917, 960, 1024, 1061, 1200, 1280, 1450]) {
      await page.setViewportSize({ width, height: 800 })
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'width ' + width,
      )
      assert.ok(
        await page
          .locator('header .apply')
          .evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
        'apply at ' + width,
      )
      assert.ok(
        await page.locator('.stepper').evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
        'controls at ' + width,
      )
    }
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'pattern builder passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
await exercise(chromium, false)
await exercise(webkit, true)
