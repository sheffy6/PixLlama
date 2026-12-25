import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

async function exercise(engine, phone, touch = false) {
  const f = await fixture()
  const browser = await engine.launch()
  const page = await browser.newPage(
    phone ? devices['iPhone 13'] : { viewport: { width: 1440, height: 940 } },
  )
  const name = touch ? 'touch' : engine.name()
  const shot = (key) =>
    page.screenshot({ path: '/tmp/shows-' + name + '-' + key + '.png', scale: 'css' })
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))
  page.setDefaultTimeout(4800)
  const dialog = page.locator('dialog.shows')
  const button = (label, container = dialog) =>
    container.getByRole('button', { name: label, exact: true })
  const press = (el) => (phone ? el.tap() : el.click())
  const tap = (label, scope) => press(button(label, scope))
  const add = async (category, item) => {
    if (phone) {
      await tap('Add scene')
      await dialog.locator('.show-library').waitFor()
    }
    await tap(category, dialog.locator('.show-library'))
    if (item === 'Rainbow') await shot('library')
    await tap('Add ' + item)
  }
  const order = () => dialog.locator('.cue-rail b').allTextContents()
  const rail = dialog.locator('.cue-rail')
  const size = async (width) => {
    const gaps = await page.evaluate(() => {
      const selectors = [
        'header .shell',
        'nav.mobile',
        '.show-tools',
        '.show-picker',
        '.show-create',
        '.show-grid',
        '.cue-edit',
        '.show-footer',
        'dialog.shows',
      ]
      return selectors.flatMap((s) => {
        const el = document.querySelector(s)
        if (!el || !el.clientWidth) return []
        return el.scrollWidth > el.clientWidth + 1
          ? [s + ' ' + el.scrollWidth + '/' + el.clientWidth]
          : []
      })
    })
    assert.deepEqual(gaps, [], String(width) + 'px ' + gaps)
  }
  try {
    await page.goto(f.url)
    await tap('Effects', page)
    await page.locator('.status.online').waitFor()
    if (phone) await tap('Controls', page)
    await tap('Save scene', page)
    const scene = page.getByRole('dialog', { name: 'Save scene' })
    await scene.getByRole('textbox').fill('Starlight')
    await tap('Save scene', scene)
    await scene.waitFor({ state: 'hidden' })
    await tap('Playlists', page)
    await dialog.waitFor()
    await dialog.getByText(/Create a playlist or import/).waitFor()
    await shot('empty')
    const title = dialog.getByLabel('Playlist name')
    assert.equal(await title.count(), 0)
    await tap('New playlist')
    await title.fill('Winter nights')
    await add('Scenes', 'Starlight')
    await add('Effects', 'Rainbow')
    await page.waitForTimeout(180)
    const center = async (i) => {
      const b = await rail.locator('.group-grip').nth(i).boundingBox()
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    const a = await center(0),
      b = await center(1)
    if (touch) {
      const input = await page.context().newCDPSession(page)
      const finger = (type, point) =>
        input.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
      await finger('touchStart', a)
      // Move across the grip in frames, just like the mouse path below.
      // A single jump can register as a fling and suppress the next tap.
      for (let step = 1; step <= 5; step++) {
        await finger('touchMove', { x: a.x + ((b.x - a.x) * step) / 5, y: a.y })
        await page.evaluate(() => new Promise(requestAnimationFrame))
      }
      await rail.locator('.dragging').waitFor()
      await finger('touchEnd')
    } else {
      await page.mouse.move(a.x, a.y)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 5 })
      await rail.locator('.dragging').waitFor()
      await page.mouse.up()
    }
    await rail.locator('.dragging').waitFor({ state: 'hidden' })
    assert.deepEqual(await order(), ['Rainbow', 'Starlight'])
    await button('Scene 2, Starlight').and(rail.locator('[aria-pressed=true]')).waitFor()
    await rail.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
    await add('Patterns', 'Winter frost')
    await tap('Move scene earlier')
    assert.deepEqual(await order(), ['Rainbow', 'Winter frost', 'Starlight'])
    await tap('Duplicate scene')
    await tap('Remove scene')
    await tap('Scene 3, Starlight')
    const duration = dialog.getByLabel('Duration in seconds')
    const fade = dialog.getByLabel('Fade in seconds')
    await duration.fill('5.5')
    await duration.blur()
    await fade.fill('1.5')
    await fade.blur()
    await dialog.getByLabel('Repeat playlist').selectOption('2')
    await page.waitForTimeout(150)
    await shot('builder')
    await size(page.viewportSize().width)
    await tap('Play playlist preview')
    await page.waitForTimeout(300)
    await tap('Pause playlist preview')
    const scrub = dialog.getByLabel('Playlist position')
    assert.ok(Number(await scrub.inputValue()) > 20)
    await scrub.focus()
    await scrub.press('Home')
    await button('Scene 1, Rainbow').and(dialog.locator('[aria-pressed=true]')).waitFor()
    const house = () => dialog.locator('.show-layer canvas').evaluate((c) => c.toDataURL())
    const frame = await house()
    await scrub.fill('2')
    await page.waitForTimeout(160)
    assert.ok((await house()) !== frame, 'scrub redraws the simulated effect')
    await scrub.fill('20.5')
    assert.equal(await dialog.locator('.show-screen canvas').count(), 2)
    await tap('Save playlist')
    await button('Play on lights').and(dialog.locator(':enabled')).waitFor()
    await shot('saved')
    await tap('Close')
    await page.reload()
    await page.locator('.status.online').waitFor()
    await tap('Playlists', page)
    assert.equal(await title.count(), 0)
    await tap('Open playlist Winter nights')
    await page.waitForFunction(
      () => document.querySelector('[aria-label="Playlist name"]')?.value === 'Winter nights',
    )
    assert.deepEqual(await order(), ['Rainbow', 'Winter frost', 'Starlight'])
    await tap('Scene 3, Starlight')
    assert.equal(await duration.inputValue(), '5.5')
    assert.equal(await fade.inputValue(), '1.5')
    await tap('All playlists')
    await tap('Import from WLED')
    await dialog.getByText('Demo loop').waitFor()
    await tap('All playlists')
    await tap('Import from WLED')
    await dialog.getByText('Demo loop').waitFor()
    await shot('imports')
    await press(dialog.getByText('Demo loop'))
    assert.deepEqual(await order(), ['Ocean', 'Sunset', 'Ember'])
    await tap('Close')
    await tap('Cancel')
    await tap('Save playlist')
    await button('Play on lights').and(dialog.locator(':enabled')).waitFor()
    assert.equal(f.writes.length, 0)
    await tap('Play on lights')
    await dialog.locator('.show-status strong').waitFor()
    const saveNext = button('Save for next play')
    assert.ok(await saveNext.isDisabled())
    assert.ok(await button('Delete playlist').isDisabled())
    await dialog.getByText(/No edits yet/).waitFor()
    const saveBox = await saveNext.boundingBox()
    assert.ok(saveBox.y + saveBox.height <= page.viewportSize().height + 1)
    await title.fill('')
    await dialog.getByText('Name your playlist to save it.').waitFor()
    assert.ok(await saveNext.isDisabled())
    await title.fill('New loop')
    await duration.fill('35')
    await duration.blur()
    await dialog.getByText(/The current run stays the same/).waitFor()
    assert.ok(await saveNext.isEnabled())
    await size('playing')
    await shot('play')
    await dialog.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await shot('play-bottom')
    await press(saveNext)
    await dialog.getByText('Saved for next play.').waitFor()
    await dialog.getByText('Playing earlier version').waitFor()
    assert.equal(await dialog.locator('.show-status strong').innerText(), 'Demo loop is playing')
    assert.equal(f.writes.length, 1)
    await tap('Close')
    await page.reload()
    await page.getByText('Playing earlier version').waitFor()
    await tap('Stop playlist and turn lights off', page)
    await page.locator('.show-status').waitFor({ state: 'hidden' })
    assert.equal(f.writes.length, 2)
    assert.equal(f.writes[0].seg[0].fx, 0)
    assert.equal(f.writes[1].on, false)
    assert.equal(f.device.state.on, false)
    await button('Turn lights on', page).waitFor({ state: 'attached' })
    await tap('Playlists', page)
    assert.equal(await dialog.locator('.saved-show').count(), 2)
    await tap('Open playlist New loop')
    assert.equal(await title.inputValue(), 'New loop')
    assert.equal(await duration.inputValue(), '35')
    await tap('Delete playlist')
    await tap('Delete playlist', dialog.getByRole('alertdialog'))
    await dialog.getByText('Playlist deleted').waitFor()
    assert.equal(await title.count(), 0)
    assert.equal(await dialog.locator('.saved-show').count(), 1)
    await tap('Open playlist Winter nights')
    await page.waitForFunction(
      () => document.querySelector('[aria-label="Playlist name"]')?.value === 'Winter nights',
    )
    if (!phone) {
      for (const width of [
        320, 375, 390, 414, 660, 735, 736, 840, 841, 885, 910, 970, 975, 1031, 1141, 1201, 1341, 1440,
      ]) {
        await page.setViewportSize({ width, height: 750 })
        await page.waitForTimeout(80)
        await size(width)
        if ([320, 736, 841, 1141].includes(width)) await shot(width)
      }
    }
    assert.deepEqual(issues, [])
    console.log(name, 'playlist edit, reorder, preview, import, save, playback and stop passed')
  } catch (e) {
    await shot('failed')
    console.error(name, issues)
    throw e
  } finally {
    await browser.close()
    await f.close()
  }
}
await exercise(chromium, false)
await exercise(webkit, true)
await exercise(chromium, true, true)
