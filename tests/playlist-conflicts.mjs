import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, devices, webkit } from 'playwright'
import { fixture } from './fixture.mjs'

const look = { fx: 80, pal: 52, sx: 45, ix: 72, bri: 67, colors: ['#ccff00', '#000000', '#ffffff'] }
const cue = { name: 'Stars', seconds: 300, fade: 0.6, look }
const original = { name: 'Winter', repeats: 1, cues: [cue, { ...cue, name: 'Moon' }] }

async function exercise(engine, phone) {
  const f = await fixture()
  const browser = await engine.launch()
  const page = await browser.newPage(
    phone ? devices['iPhone 13'] : { viewport: { width: 1440, height: 940 } },
  )
  page.setDefaultTimeout(6000)
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))
  const dialog = page.locator('dialog.shows')
  const button = (name, scope = dialog) => scope.getByRole('button', { name, exact: true })
  const press = (el) => (phone ? el.tap() : el.click())
  const tap = (name, scope) => press(button(name, scope))
  const message = (text) => dialog.getByText(text).waitFor()
  const title = dialog.getByLabel('Playlist name')
  const duration = dialog.getByLabel('Duration in seconds')
  const repeats = dialog.getByLabel('Repeat playlist')
  const confirm = dialog.getByRole('alertdialog')
  const studioUrl = f.url + '/api/studio'
  const posted = []
  let reads = 0
  let attempts = 0
  let controllerWrites = 0
  page.on('request', (req) => {
    if (req.url() !== studioUrl) return
    if (req.method() === 'POST') posted.push(req.postDataJSON())
    else reads++
  })

  // A second client changes the real fixture independently of the browser.
  async function api(path, data) {
    const r = await fetch(f.url + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'X-PixLlama': 'studio', 'Content-Type': 'application/json', 'X-Playlist': '1' },
      body: JSON.stringify(data),
    })
    const result = await r.json()
    assert.equal(r.status, 200, JSON.stringify(result))
    return result
  }
  let studio = await api('studio')
  async function remote(update) {
    const next = await api('studio', { revision: studio.revision, ...update })
    assert.equal(next.revision, studio.revision + 1)
    studio = next
    return studio.playlists[0]
  }
  const save = (list) => remote({ action: 'savePlaylist', list })
  const unrelated = () => remote({ action: 'save', name: 'Roof ' + studio.revision, look })
  async function check() {
    assert.equal(posted.length, attempts, 'one mutation per explicit confirmation')
    assert.deepEqual(await api('studio'), studio)
    assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), studio)
    assert.equal(f.writes.length, controllerWrites, 'no extra WLED writes')
  }
  async function draft(expected) {
    assert.equal(await title.inputValue(), expected.name)
    assert.equal(await duration.inputValue(), String(expected.cues[0].seconds))
    assert.equal(await repeats.inputValue(), String(expected.repeats))
    assert.deepEqual(
      await dialog.locator('.cue-rail b').allTextContents(),
      expected.cues.map((c) => c.name),
    )
    await check()
  }
  async function mutate(label, revision, code) {
    const remove = label === 'Delete playlist'
    if (remove) await tap(label)
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === studioUrl && r.request().method() === 'POST'),
      tap(label, remove ? confirm : dialog),
    ])
    attempts++
    const body = posted.at(-1)
    assert.equal(body.action, remove ? 'deletePlaylist' : 'savePlaylist')
    assert.equal(body.revision, revision)
    const result = await response.json()
    if (code) {
      assert.equal(response.status(), 409)
      assert.equal(result.code, code)
      await dialog.locator('.show-grid:not([inert])').waitFor()
    } else {
      assert.equal(response.status(), 200)
      const id = remove ? body.id : result.playlists[0].id
      const rest = studio.playlists.filter((s) => s.id !== id)
      if (!remove && !body.list.id) assert.equal(rest.length, studio.playlists.length)
      assert.deepEqual(result, {
        ...studio,
        revision: studio.revision + 1,
        playlists: remove ? rest : [{ id, ...body.list }, ...rest],
      })
      studio = result
      await message(
        remove ? 'Playlist deleted' : body.forRun ? 'Saved for next play.' : 'Playlist saved',
      )
    }
    await check()
    return body
  }

  // Capture a real read, then deliver its snapshot after newer requests finish.
  async function holdRead(url) {
    const captured = Promise.withResolvers()
    AbortSignal.timeout(6000).addEventListener('abort', () =>
      captured.reject(new Error('No read of ' + url)),
    )
    const release = Promise.withResolvers()
    let held = false
    async function hold(route) {
      if (held) return route.fallback()
      held = true
      const response = await route.fetch()
      captured.resolve(route.request())
      await release.promise
      await route.fulfill({ response })
    }
    await page.route(url, hold)
    return {
      captured: captured.promise,
      async deliver() {
        const request = await captured.promise
        const delivered = page.waitForResponse((r) => r.request() === request)
        release.resolve()
        await (await delivered).finished()
        await page.unroute(url, hold)
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        )
      },
    }
  }

  try {
    const first = await save(original)
    await page.goto(f.url)
    await page.locator('.status.online').waitFor()
    await button('Playlists', page).and(page.locator(':enabled')).waitFor()
    await unrelated()
    const oldSync = await holdRead(studioUrl)
    await tap('Playlists', page)
    await oldSync.captured
    await tap('Open playlist Winter')
    await title.fill('Local')
    await repeats.selectOption('3')
    await duration.fill('128.5')
    await duration.blur()
    const local = {
      ...first,
      name: 'Local',
      repeats: 3,
      cues: [{ ...cue, seconds: 128.5 }, first.cues[1]],
    }

    // A new playlist has the same name and moves ours down the list. Reorder
    // the JSON keys on read to make sure equality is structural.
    await save({ ...original, repeats: 2 })
    await page.route(studioUrl, async (route) => {
      if (route.request().method() === 'POST') return route.continue()
      const response = await route.fetch()
      const data = await response.json()
      const saved = data.playlists.find((s) => s.id === first.id)
      saved.cues[0].look = Object.fromEntries(Object.entries(look).reverse())
      await route.fulfill({ response, json: data })
    })
    await mutate('Save playlist', 1, 'STALE_REVISION')
    await message(/Studio refreshed/)
    await draft(local)
    await oldSync.deliver()
    await page.unroute(studioUrl)
    await tap('Close')
    await tap('Cancel', confirm)
    await draft(local)

    // A second writer wins again. A failed read must leave only a read retry.
    await unrelated()
    await page.route(studioUrl, (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 503, json: { error: 'Offline' } })
        : route.continue(),
    )
    await mutate('Save playlist', 3, 'STALE_REVISION')
    await message(/Couldn’t refresh/)
    await page.unroute(studioUrl)
    await title.fill('Still local')
    local.name = 'Still local'
    await draft(local)
    assert.ok(await button('Delete playlist').isDisabled())
    await tap('Retry refresh')
    await message(/Studio refreshed/)
    await draft(local)
    assert.deepEqual((await mutate('Save playlist', 4)).list, local)

    // Change only a nested design in the same ID. Never combine the two versions.
    const changed = await save({
      ...local,
      cues: [{ ...local.cues[0], look: { ...look, bri: 19 } }, local.cues[1]],
    })
    await title.fill('My copy')
    await mutate('Save playlist', 5, 'STALE_REVISION')
    await message(/changed on another device/)
    assert.ok(await button('Delete playlist').isDisabled())
    assert.equal(await button('Save playlist').count(), 0)
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await tap('Keep editing')
    await repeats.selectOption('5')
    await tap('Reload latest')
    await tap('Cancel', confirm)
    const { id, ...copy } = { ...local, name: 'My copy', repeats: 5 }
    await draft(copy)
    assert.ok(await button('Delete playlist').isDisabled())
    await unrelated()
    assert.deepEqual((await mutate('Save as copy', 6, 'STALE_REVISION')).list, copy)
    await message(/studio changed again/)
    await draft(copy)
    const copied = await mutate('Save as copy', 7)
    assert.deepEqual(copied.list, copy)
    assert.ok(!('forRun' in copied))
    assert.deepEqual(
      studio.playlists.find((s) => s.id === id),
      changed,
    )
    const savedCopy = studio.playlists[0]
    assert.notEqual(savedCopy.id, id)

    // A stale delete of a modified target needs a confirmed reload. Re-read
    // at confirmation so even a change made with the prompt open is visible.
    await title.fill('Unsaved edits')
    await save({ ...savedCopy, repeats: 2 })
    await mutate('Delete playlist', 8, 'STALE_REVISION')
    await message(/changed on another device/)
    await draft({ ...copy, name: 'Unsaved edits' })
    // A failed reload must not discard later edits on a read retry.
    await page.route(studioUrl, (route) => route.abort(), { times: 1 })
    await tap('Reload latest')
    await tap('Discard', confirm)
    await message(/Couldn’t refresh/)
    await title.fill('Later edits')
    await tap('Retry refresh')
    await button('Reload latest').waitFor()
    await draft({ ...copy, name: 'Later edits' })
    await tap('Reload latest')
    const newest = await save({ ...savedCopy, name: 'Newest', repeats: 10 })
    await tap('Discard', confirm)
    await message('Latest playlist loaded')
    await draft(newest)
    assert.ok(await button('Save playlist').isDisabled())
    await unrelated()
    await mutate('Delete playlist', 10, 'STALE_REVISION')
    await message(/confirm deletion again/)
    await draft(newest)
    assert.equal((await mutate('Delete playlist', 11)).id, savedCopy.id)

    // Remote removal must never attach a new draft to the old ID.
    await tap('Open playlist Still local')
    await title.fill('Recovered')
    await remote({ action: 'deletePlaylist', id })
    await mutate('Save playlist', 12, 'STALE_REVISION')
    await message(/deleted on another device/)
    assert.ok(await button('Delete playlist').isDisabled())
    assert.equal(await button('Reload latest').count(), 0)
    const recovered = { ...changed, name: 'Recovered' }
    await draft(recovered)
    const created = await mutate('Save as new', 13)
    assert.ok(!('id' in created.list))
    const restored = studio.playlists[0]
    assert.notEqual(restored.id, id)
    assert.deepEqual(restored, { ...recovered, id: restored.id })
    assert.ok(!studio.playlists.some((s) => s.id === id))

    await tap('All playlists')
    await tap('New playlist')
    await title.fill('Brand new')
    if (phone) await tap('Add scene')
    await tap('Add Roof 10')
    // The server test covers the actual commit lock. Here a busy response
    // can still read the previous revision before the other writer commits.
    await page.route(
      studioUrl,
      (route) =>
        route.fulfill({
          status: 409,
          json: { code: 'STUDIO_BUSY', error: 'Saving' },
        }),
      { times: 1 },
    )
    await mutate('Save playlist', 14, 'STUDIO_BUSY')
    await message(/Studio refreshed/)
    await unrelated()
    await mutate('Save playlist', 14, 'STALE_REVISION')
    await message(/Studio refreshed/)
    const fresh = {
      name: 'Brand new',
      repeats: 0,
      cues: [{ name: 'Roof 10', seconds: 10, fade: 1, look }],
    }
    await draft(fresh)
    assert.deepEqual((await mutate('Save playlist', 15)).list, fresh)

    await tap('All playlists')
    await tap('Import from WLED')
    await press(dialog.getByText('Demo loop'))
    const [imported] = await api('imports')
    await unrelated()
    await mutate('Save playlist', 16, 'STALE_REVISION')
    await message(/Studio refreshed/)
    await draft(imported.list)
    assert.deepEqual((await mutate('Save playlist', 17)).list, imported.list)

    // Start playback after a delete leaves the browser. Then switch runs
    // during a save and deliver an earlier status poll out of order.
    await tap('All playlists')
    await tap('Open playlist Recovered')
    await title.fill('Next play')
    const { count, targetId } = await api('controller')
    const studioReads = reads
    let run
    async function startOnMutation() {
      await page.route(
        studioUrl,
        async (route) => {
          if (run) {
            await api('show', { action: 'stop', runId: run.runId })
            controllerWrites++
          }
          run = await api('show', {
            action: 'start',
            id: restored.id,
            revision: studio.revision,
            count,
            targetId,
          })
          controllerWrites++
          await route.continue()
        },
        { times: 1 },
      )
    }
    const timingUrl = '**/api/show?timing=1'
    await page.route(timingUrl, (route) => route.fulfill({ status: 503, json: { error: 'Offline' } }))
    await startOnMutation()
    await mutate('Delete playlist', 18, 'PLAYLIST_ACTIVE')
    await message(/Couldn’t check playback/)
    await page.unroute(timingUrl)
    await tap('Retry refresh')
    await message('Stop this playlist before deleting it.')
    await button('Save for next play').waitFor()
    assert.ok(await button('Delete playlist').isDisabled())
    const firstRun = run
    const heldStatus = await holdRead(timingUrl)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await heldStatus.captured
    await startOnMutation()
    const rejected = await mutate('Save for next play', 18, 'PLAYBACK_CHANGED')
    assert.equal(rejected.forRun, firstRun.runId)
    await message(/Playback changed/)
    assert.notEqual(run.runId, firstRun.runId)
    await heldStatus.deliver()
    const nextPlay = { ...restored, name: 'Next play' }
    await draft(nextPlay)
    const accepted = await mutate('Save for next play', 18)
    assert.equal(accepted.forRun, run.runId)
    assert.deepEqual(accepted.list, nextPlay)
    assert.deepEqual(await api('show'), { ...run, savedChanges: true })
    assert.equal(reads, studioReads, 'playback conflicts only refresh status')
    assert.deepEqual(
      f.writes.map((w) => w.on),
      [true, false, true],
    )
    assert.deepEqual(issues, [])
    console.log(
      engine.name(),
      'playlist conflicts, explicit recovery, late responses and playback passed',
    )
  } catch (error) {
    console.error(
      engine.name(),
      issues,
      posted.map((p) => [p.action, p.revision]),
    )
    await page.screenshot({ path: '/tmp/playlist-conflicts-' + engine.name() + '.png' })
    throw error
  } finally {
    await browser.close()
    await f.close()
  }
}
await exercise(chromium, false)
await exercise(webkit, true)
