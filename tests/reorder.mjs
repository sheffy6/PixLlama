import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

async function exercise(engine, phone, touch = false) {
  const f = await fixture()
  const browser = await engine.launch()
  const name = touch ? 'touch' : engine.name()
  try {
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1440, height: 970 } },
    )
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(3500)
    const rail = page.locator('.block-rail')
    const groups = rail.getByRole('button')
    const group = (i) => groups.nth(i)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const press = (loc) => (phone ? loc.tap() : loc.click())
    const tap = (name) => press(button(name))
    const order = () =>
      groups.evaluateAll((els) =>
        els.map((el) => el.getAttribute('aria-label').split(', ').slice(1).join(' ')),
      )
    const selected = async (i) => assert.equal(await group(i).getAttribute('aria-pressed'), 'true')
    const strip = () =>
      page
        .locator('.lamp-line i')
        .evaluateAll((els) => els.map((el) => el.style.getPropertyValue('--lamp')))
    const house = () => page.locator('.preview canvas').evaluate((el) => el.toDataURL())
    const shot = (step) =>
      page.screenshot({ path: '/tmp/reorder-' + name + '-' + step + '.png', scale: 'css' })
    const center = async (loc) => {
      const { x, y, width, height } = await loc.boundingBox()
      return { x: x + width / 2, y: y + height / 2 }
    }
    // Playwright's touchscreen.tap doesn't support continuous motion. Exercise
    // real touch drags in the isolated Chromium fixture, and touch taps plus
    // pointer drags in the iPhone-sized WebKit fixture.
    const input = touch && (await page.context().newCDPSession(page))
    const finger = (type, point) =>
      input.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
    const down = async (point) => {
      if (touch) return finger('touchStart', point)
      await page.mouse.move(point.x, point.y)
      await page.mouse.down()
    }
    const move = (point) =>
      touch ? finger('touchMove', point) : page.mouse.move(point.x, point.y, { steps: 4 })
    const up = () => (touch ? finger('touchEnd') : page.mouse.up())
    const grip = (i) => group(i).locator('.group-grip')
    const drag = async (from, to) => {
      const start = await center(touch ? grip(from) : group(from))
      const end = await center(touch ? grip(to) : group(to))
      await down(start)
      await move(end)
      await rail.locator('.dragging').waitFor()
    }
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    await tap('Patterns')
    const first = await order()
    await press(group(1))
    await selected(1)
    await press(group(0))
    await selected(0)
    await page.waitForTimeout(250)
    const originalStrip = await strip()
    const originalHouse = await house()
    await drag(0, 1)
    await page.waitForTimeout(180)
    assert.deepEqual(await order(), first)
    assert.notDeepEqual(await strip(), originalStrip)
    assert.ok((await house()) !== originalHouse, 'house previews the proposed order')
    await shot('drag')
    await up()
    await rail.locator('.dragging').waitFor({ state: 'hidden' })
    assert.deepEqual(await order(), first.slice().reverse())
    await selected(1)
    await tap('Undo')
    assert.deepEqual(await order(), first)
    assert.ok(await button('Undo').isDisabled())
    await selected(0)
    await drag(1, 0)
    if (touch) await finger('touchCancel')
    else {
      await page.keyboard.press('Escape')
      await up()
    }
    assert.deepEqual(await order(), first)
    assert.deepEqual(await strip(), originalStrip)
    assert.ok(await button('Undo').isDisabled())
    assert.equal(f.writes.length, 0)
    if (!phone) {
      await group(0).press('Alt+ArrowRight')
      assert.deepEqual(await order(), first.slice().reverse())
      assert.ok(await group(1).evaluate((b) => b === document.activeElement))
      await group(1).press('Alt+ArrowLeft')
      assert.deepEqual(await order(), first)
    }
    await tap('Holiday lights')
    const tri = await order()
    const response = page.waitForResponse('**/api/apply')
    await tap('Live edit')
    assert.ok((await response).ok())
    await page.locator('.live-choice:not(:has(.spin))').waitFor()
    const writes = f.writes.length
    const [red, green, gold] = f.writes.at(-1).seg[0].col
    await drag(0, 1)
    const bounds = await rail.boundingBox()
    if (phone) {
      await move({ x: bounds.x + bounds.width - 5, y: bounds.y + bounds.height / 2 })
      await page.waitForFunction(() => {
        const el = document.querySelector('.block-rail')
        return el.scrollLeft > 0 && el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
      })
    } else await move(await center(group(2)))
    await page.waitForTimeout(195)
    assert.equal(f.writes.length, writes, 'Live must wait for drop')
    const commit = page.waitForResponse('**/api/apply')
    await up()
    assert.ok((await commit).ok())
    await page.waitForTimeout(180)
    assert.deepEqual(await order(), [tri[1], tri[2], tri[0]])
    await selected(2)
    assert.equal(f.writes.length, writes + 1)
    assert.deepEqual(f.writes.at(-1).seg[0].col, [green, gold, red])
    await shot('drop')
    await drag(2, 1)
    if (touch) await finger('touchCancel')
    else {
      await page.keyboard.press('Escape')
      await up()
    }
    await page.waitForTimeout(170)
    assert.equal(f.writes.length, writes + 1)
    await tap('Preview')
    await tap('Undo')
    assert.deepEqual(await order(), tri)
    assert.equal(f.writes.length, writes + 1)
    if (touch) {
      await tap('Winter frost')
      const frost = await order()
      const start = await center(group(1).locator('b'))
      await down(start)
      await move({ x: start.x - 36, y: start.y })
      await move({ x: start.x - 106, y: start.y })
      await up()
      await page.waitForFunction(() => document.querySelector('.block-rail').scrollLeft > 40)
      assert.deepEqual(await order(), frost, 'swiping a label should scroll without moving a group')
      await press(group(3))
      const last = await center(grip(3))
      await down(last)
      await move({ x: bounds.x + 4, y: last.y })
      await page.waitForFunction(() => document.querySelector('.block-rail').scrollLeft === 0)
      await up()
      assert.deepEqual(await order(), [frost[3], ...frost.slice(0, 3)])
      await selected(0)
      await tap('Undo')
      assert.deepEqual(await order(), frost)
      await selected(3)
      assert.equal(f.writes.length, writes + 1)
    }
    assert.deepEqual(errors, [])
    console.log(name, 'reorder passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
await exercise(chromium, false)
await exercise(webkit, true)
await exercise(chromium, true, true)
