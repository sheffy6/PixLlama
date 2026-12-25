import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, devices, webkit } from 'playwright'
import { fixture } from './fixture.mjs'

const look = { fx: 80, pal: 52, sx: 45, ix: 72, bri: 67, colors: ['#ccff00', '#000000', '#ffffff'] }
const cue = { name: 'Stars', seconds: 45, fade: 1, look }
for (const engine of [chromium, webkit]) {
  const phone = engine === webkit
  const f = await fixture()
  const browser = await engine.launch()
  const page = await browser.newPage(
    phone
      ? { ...devices['iPhone 13'], viewport: { width: 390, height: 664 } }
      : { viewport: { width: 1366, height: 768 } },
  )
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const press = (el) => (phone ? el.tap() : el.click())
  const tap = (name, scope) => press(button(name, scope))
  const shot = (name) =>
    page.screenshot({ path: '/tmp/reliability-' + engine.name() + '-' + name + '.png', scale: 'css' })
  const visible = async (el) => {
    await el.waitFor()
    assert.ok(
      await el.evaluate((node) => {
        const r = node.getBoundingClientRect()
        return (
          r.top >= 0 &&
          r.bottom <= innerHeight &&
          r.left >= 0 &&
          r.right <= innerWidth &&
          node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
      }),
      'control in view and unobscured: ' + el,
    )
  }
  const fit = async () => {
    assert.deepEqual(
      await page.evaluate(() =>
        [...document.querySelectorAll('html, dialog, .cue-edit, .show-footer, .library-footer')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className),
      ),
      [],
    )
  }
  const online = () => page.locator('.status.online').waitFor()
  const reload = async () => {
    await page.reload()
    await online()
  }
  async function api(path, data) {
    const res = await fetch(f.url + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'X-PixLlama': 'studio', 'Content-Type': 'application/json', 'X-Playlist': '1' },
      body: JSON.stringify(data),
    })
    const value = await res.json()
    assert.equal(res.status, 200, JSON.stringify(value).slice(0, 200))
    return value
  }
  const project = () => api('studio')
  const save = async (data) => api('studio', { ...data, revision: (await project()).revision })
  const unrelated = (name) => save({ action: 'save', name, look })
  try {
    for (const name of ['Christmas', 'Halloween'])
      await save({
        action: 'savePlaylist',
        list: { name, repeats: 0, cues: [cue, { ...cue, name: 'Snow' }] },
      })
    await page.goto(f.url)
    await online()
    await tap('Playlists')
    await tap('Open playlist Christmas')
    const title = page.getByLabel('Playlist name')
    const duration = page.getByLabel('Duration in seconds')
    const fade = page.getByLabel('Fade in seconds')
    const confirm = page.getByRole('alertdialog')
    const dialog = page.locator('dialog.shows')
    const decision = page.locator('dialog.draft-confirm')
    await fit()
    if (!phone) await visible(duration)
    for (const name of ['Halloween', '', 'Unpublished']) {
      await title.fill(name)
      await tap('Delete playlist')
      assert.equal(await confirm.getAttribute('aria-label'), 'Delete “Christmas”?')
      await confirm.getByText(/Unsaved changes/).waitFor()
      await tap('Cancel', confirm)
      assert.equal(await title.inputValue(), name)
    }
    await title.fill('Christmas')
    for (const text of ['0', '', '1:60', '1:3', '1.99', '1e2', '60:00.1', '7200']) {
      await duration.fill(text)
      await duration.blur()
      assert.equal(await duration.inputValue(), text)
      assert.equal(await duration.getAttribute('aria-invalid'), 'true')
      assert.ok(await button('Save playlist').isDisabled())
    }
    await visible(button('Save playlist'))
    await shot('invalid')
    await tap('Move scene later')
    await tap('Scene 1, Snow')
    assert.ok(await button('Save playlist').isDisabled())
    await reload()
    await tap('Go to scene 2')
    assert.equal(await duration.inputValue(), '7200')
    await duration.fill('60:00')
    assert.ok(await button('Save playlist').isEnabled())
    await duration.fill('2')
    for (const text of ['3', '31', '1:00', '-1', '0.02']) {
      await fade.fill(text)
      assert.ok(await button('Save playlist').isDisabled())
    }
    await fade.fill('0,5')
    await duration.fill('1:30')
    await dialog.getByText(/Duration · 90 s/).waitFor()
    await tap('Save playlist')
    await dialog.getByText('Playlist saved', { exact: true }).waitFor()
    const saved = (await project()).playlists[0].cues[1]
    assert.equal(saved.seconds, 90)
    assert.equal(saved.fade, 0.5)
    assert.equal(saved.input, undefined)
    await title.fill('Halloween')
    await tap('Delete playlist')
    await tap('Delete playlist', confirm)
    await button('Open playlist Halloween').waitFor()
    assert.deepEqual(
      (await project()).playlists.map((p) => p.name),
      ['Halloween'],
    )
    await tap('Close', dialog)
    await reload()
    assert.equal(await dialog.count(), 0)
    console.log(engine.name(), 'delete, invalid timing, direct save and reload passed')

    await tap('Effects')
    if (phone) await tap('Photo and layout')
    await tap('Edit layout')
    const layout = page.locator('dialog.editor')
    const pitch = page.getByLabel('LED spacing in inches')
    const trace = layout.locator('.trace')
    await page.waitForFunction(() => document.querySelector('.trace img')?.naturalWidth > 0)
    const points = await trace.locator('span').count()
    const position = { x: 30, y: 25 }
    if (phone) await trace.tap({ position })
    else await trace.click({ position })
    assert.equal(await trace.locator('span').count(), points + 1)
    await pitch.fill('2.5')
    await tap('Close', layout)
    await decision.waitFor()
    await page.keyboard.press('Escape')
    await decision.waitFor({ state: 'hidden' })
    assert.equal(await pitch.inputValue(), '2.5')
    await tap('Change photo')
    await tap('Keep editing', decision)
    await reload()
    await pitch.waitFor()
    assert.equal(await pitch.inputValue(), '2.5')
    assert.equal(await trace.locator('span').count(), points + 1)
    const before = await unrelated('Red')
    // Even a failed conflict refresh must offer a read-only retry.
    const block = (route) => (route.request().method() === 'GET' ? route.abort() : route.continue())
    await page.route('**/api/studio', block)
    await tap('Save layout')
    await visible(button('Retry refresh'))
    await page.unroute('**/api/studio', block)
    await tap('Retry refresh')
    await layout.getByText(/Studio refreshed/).waitFor()
    assert.deepEqual(await project(), before)
    await visible(layout.getByRole('alert'))
    await visible(button('Save layout'))
    await shot('layout')
    await tap('Save layout')
    await layout.waitFor({ state: 'hidden' })
    const result = await project()
    assert.equal(result.layout.pitchInches, 2.5)
    assert.equal(result.layout.paths.flat().length, points + 1)
    assert.deepEqual(result.scenes, before.scenes)
    await tap('Back to preview')
    if (phone) await tap('Photo and layout')
    await tap('Edit layout')
    await pitch.fill('4')
    const other = await save({ action: 'layout', layout: { ...result.layout, pitchInches: 6 } })
    await tap('Save layout')
    await layout.getByText(/requires confirmation/).waitFor()
    await tap('Save layout')
    await tap('Keep editing', decision)
    assert.deepEqual(await project(), other)
    await tap('Close', layout)
    await tap('Discard', decision)
    await layout.waitFor({ state: 'hidden' })
    await reload()
    await tap('Effects')
    await tap('Manage effects')
    const lib = page.locator('.effect-library')
    const toggle = lib.getByRole('switch', { name: 'Show Twinklefox', exact: true })
    await press(toggle)
    await tap('Cancel', lib)
    await tap('Keep editing', decision)
    await reload()
    await toggle.waitFor()
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    const changed = await unrelated('Blue')
    await tap('Save changes')
    await lib.getByText(/Studio refreshed/).waitFor()
    assert.deepEqual(await project(), changed)
    await fit()
    await visible(lib.getByRole('alert'))
    await visible(button('Save changes'))
    await shot('library')
    await tap('Save changes')
    await lib.waitFor({ state: 'hidden' })
    assert.deepEqual((await project()).scenes, changed.scenes)
    await tap('Effects')
    await tap('Manage effects')
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    await press(toggle)
    await save({ action: 'library', library: { effects: {}, palettes: {} } })
    await tap('Save changes')
    await lib.getByText(/requires confirmation/).waitFor()
    await tap('Save changes')
    await tap('Replace saved', decision)
    await lib.waitFor({ state: 'hidden' })
    assert.equal(f.writes.length, 0)
    console.log(engine.name(), 'layout and library conflicts, retry, discard and replacement passed')

    await tap('Patterns')
    await tap('Winter frost')
    const brightness = page.getByRole('slider', { name: 'Brightness', exact: true })
    await brightness.fill('38')
    await tap('Save scene')
    const scene = page.locator('.scene-dialog')
    await scene.getByRole('textbox').fill('Winter draft')
    await tap('Cancel', scene)
    await tap('Live edit')
    await page.locator('.live-choice[aria-pressed=true]:not(:has(.spin))').waitFor()
    const writes = f.writes.length
    assert.ok(writes > 0)
    await tap('Effects')
    await tap('Patterns')
    await wait(350)
    assert.equal(f.writes.length, writes)
    await tap('Effects')
    await Promise.all([page.waitForResponse('**/api/apply'), tap('Running')])
    assert.equal(f.device.state.seg[0].fx, 15)
    await tap('Patterns')
    const after = f.writes.length
    await reload()
    await tap('Back to preview')
    assert.equal(await button('Preview').getAttribute('aria-pressed'), 'true')
    assert.equal(await brightness.inputValue(), '38')
    await tap('Save scene')
    assert.equal(await scene.getByRole('textbox').inputValue(), 'Winter draft')
    await tap('Save scene', scene)
    await scene.waitFor({ state: 'hidden' })
    await tap('One more LED')
    await tap('Effects')
    await tap('Patterns')
    await button('Update scene').waitFor()
    await tap('My scenes')
    await tap('Winter draft Pattern')
    await tap('Keep editing', decision)
    await tap('Patterns')
    await tap('Update scene')
    assert.equal(await scene.getByRole('textbox').inputValue(), 'Winter draft')
    await tap('Cancel', scene)
    assert.equal(f.writes.length, after)
    console.log(engine.name(), 'Live navigation, deliberate changes and preview recovery passed')

    const { count, targetId } = await api('controller')
    const studio = await project()
    const run = await api('show', {
      action: 'start',
      count,
      targetId,
      id: studio.playlists[0].id,
      revision: studio.revision,
    })
    await reload()
    const stop = button('Stop playlist and turn lights off')
    await stop.waitFor()
    const held = Promise.withResolvers()
    let active = 0,
      maximum = 0
    await page.route('**/api/show?timing=1', async (route) => {
      maximum = Math.max(maximum, ++active)
      const response = await route.fetch()
      held.resolve()
      await wait(1350)
      active--
      await route.fulfill({ response }).catch(() => {})
    })
    await Promise.race([
      held.promise,
      wait(5000, null, { ref: false }).then(() => {
        throw Error('poll did not start')
      }),
    ])
    await api('show', { action: 'stop', runId: run.runId })
    await stop.waitFor({ state: 'hidden', timeout: 4800 })
    assert.equal(maximum, 1)
    assert.ok(await button('Turn lights on').isEnabled())
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'slow status reads caught up with remote stop')
  } catch (e) {
    await shot('failure')
    console.error(errors)
    throw e
  } finally {
    await browser.close()
    await f.close()
  }
}
