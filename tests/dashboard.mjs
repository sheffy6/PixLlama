import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'
import { fixture } from './fixture.mjs'

for (const engine of [chromium, webkit]) {
  const f = await fixture()
  const browser = await engine.launch()
  const phone = engine === webkit
  try {
    const page = await browser.newPage(
      phone ? devices['iPhone 13'] : { viewport: { width: 1366, height: 768 } },
    )
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const tap = (name) => (phone ? button(name).tap() : button(name).click())
    const connected = () => page.getByText('Connected', { exact: true }).waitFor()
    const shot = async (name) => {
      await page.screenshot({
        path: '/tmp/dashboard-' + engine.name() + '-' + name + '.png',
        scale: 'css',
      })
    }
    const fit = async () => {
      const overflow = await page.evaluate(() => {
        const nodes = [
          document.documentElement,
          ...document.querySelectorAll('header .shell,nav,.playing-panel,.show-status,.quick-picks'),
        ]
        return nodes
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className, el.clientWidth, el.scrollWidth])
      })
      assert.deepEqual(overflow, [], JSON.stringify([page.viewportSize(), overflow]))
    }
    const save = async (data) => {
      const res = await page.request.post(f.url + '/api/studio', {
        headers: { 'X-PixLlama': 'studio', 'X-Playlist': '1' },
        data,
      })
      assert.ok(res.ok(), await res.text())
    }
    const look = { fx: 80, pal: 52, sx: 45, ix: 72, bri: 67, colors: ['#ccff00', '#000000', '#ffffff'] }
    const cue = { name: 'Frost glow', look: { ...look, pal: 36 }, seconds: 45, fade: 0 }
    await save({
      action: 'save',
      revision: 0,
      name: 'Porch lights',
      look: { ...look, fx: 102, pal: 0, colors: ['#ffb450', '#6a1500', '#000000'] },
    })
    await save({
      action: 'savePlaylist',
      revision: 1,
      list: {
        name: 'Winter nights',
        repeats: 1,
        cues: [cue, { ...cue, name: 'Rainbow sky', look: { ...look, fx: 9, pal: 11 } }],
      },
    })
    f.device.state.seg[0].fx = 38
    const colors = [
      [49, 190, 255],
      [136, 86, 255],
      [255, 98, 174],
      [255, 185, 110],
    ]
    for (let i = 0; i < 300; i++) {
      // A smooth test strip makes wiring order visible at phone scale.
      const pos = i / 35,
        a = Math.floor(pos) % colors.length,
        frac = pos % 1
      f.peek.colors.set(
        colors[a].map((channel, j) =>
          Math.round(channel * (1 - frac) + colors[(a + 1) % colors.length][j] * frac),
        ),
        3 * i,
      )
    }
    await page.goto(f.url)
    await connected()
    assert.equal(await button('Home').getAttribute('aria-current'), 'page')
    await page.getByRole('heading', { name: 'Aurora' }).waitFor()
    await page.locator('.preview img').evaluate((img) => img.decode())
    await page.evaluate(() => document.fonts.ready)
    await page.locator('.pick-grid canvas').first().waitFor()
    await shot('home')
    await fit()
    await tap('Effects')
    await page.getByPlaceholder('Search effects').fill('Twinkle')
    await tap('PixLlama home')
    await connected()
    await tap('Back to preview')
    assert.equal(await page.getByPlaceholder('Search effects').inputValue(), 'Twinkle')
    await tap('Home')
    await tap('Choose favorites')
    await tap('Porch lights')
    await tap('Winter nights')
    await tap('Aurora')
    await tap('Close')
    await page.reload()
    await connected()
    await page.getByRole('heading', { name: 'Favorites' }).waitFor()
    assert.equal(await page.locator('.pick-grid button').count(), 3)
    await tap('My scenes')
    await page.locator('.tile.scene .select').click()
    await tap('Update scene')
    const edit = page.getByRole('dialog', { name: 'Update scene' })
    await edit.getByRole('textbox').fill('Patio lights')
    await edit.getByRole('button', { name: 'Update scene' }).click()
    await edit.waitFor({ state: 'hidden' })
    await tap('Home')
    await button('Play scene Patio lights on lights').waitFor()
    assert.equal(await page.locator('.pick-grid button').count(), 3)
    assert.equal(f.writes.length, 0)
    await tap('Turn lights off')
    await page.getByRole('heading', { name: 'Lights off' }).waitFor()
    await button('Turn lights on').waitFor()
    await tap('Play scene Patio lights on lights')
    await page.getByRole('heading', { name: 'Patio lights' }).waitFor()
    assert.equal(f.device.state.on, true)
    assert.equal(f.device.state.seg[0].fx, 102)
    f.device.state.seg[0].fx = 9
    f.peek.notify()
    await page.getByRole('heading', { name: 'Rainbow' }).waitFor()
    await tap('Play effect Aurora on lights')
    await page.getByRole('heading', { name: 'Aurora' }).waitFor()
    await tap('Play playlist Winter nights on lights')
    const bar = page.locator('.playing-panel .show-status')
    await bar.getByText('Next · Rainbow sky').waitFor()
    await bar.getByRole('progressbar').waitFor()
    assert.ok(await button('Play effect Aurora on lights').isDisabled())
    await tap('Pause playlist')
    await button('Resume playlist').waitFor()
    const slider = page.getByRole('slider', { name: 'Brightness' })
    const response = page.waitForResponse('**/api/brightness')
    if (phone) await slider.tap({ position: { x: 62, y: 12 } })
    else await slider.press('ArrowLeft')
    assert.ok((await response).ok())
    const level = f.device.state.bri
    assert.ok(level < 171 && level > 0)
    await page.reload()
    await connected()
    await button('Resume playlist').waitFor()
    await bar.getByText(/Paused/).waitFor()
    await fit()
    await shot('paused')
    assert.ok(
      await button('Stop playlist and turn lights off').evaluate((el) => {
        const nav = document.querySelector('nav.mobile')
        return (
          el.getBoundingClientRect().bottom <=
          (nav.offsetHeight ? nav.getBoundingClientRect().top : innerHeight)
        )
      }),
      'Stop should be visible without scrolling',
    )
    const original = page.viewportSize()
    for (const width of phone
      ? [320, 360, 390, 430, 600, 780, 844]
      : [841, 960, 970, 1024, 1141, 1241, 1280, 1441, 1920]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 740 })
      await fit()
    }
    await page.setViewportSize(original)
    // A second viewer can control the same server clock without opening a
    // second Peek connection or resending the paused scene.
    const observer = await browser.newPage()
    await observer.goto(f.url)
    await observer.getByText('Connected', { exact: true }).waitFor()
    await observer.getByRole('button', { name: 'Resume playlist', exact: true }).waitFor()
    assert.equal(f.peek.clients.size, 1)
    await observer.getByRole('button', { name: 'Skip to next scene' }).click()
    await bar.getByText(/2 of 2 · Rainbow sky · Paused/).waitFor()
    assert.ok(await button('Skip to next scene').isDisabled())
    await tap('Resume playlist')
    await button('Pause playlist').waitFor()
    await observer.getByRole('button', { name: 'Pause playlist', exact: true }).waitFor()
    await observer.close()
    await tap('Stop playlist and turn lights off')
    await bar.waitFor({ state: 'hidden' })
    await page.getByRole('heading', { name: 'Lights off' }).waitFor()
    assert.equal(f.device.state.on, false)
    assert.equal(f.writes.length, 7)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'dashboard, navigation, favorites, brightness and transport passed')
  } finally {
    await browser.close()
    await f.close()
  }
}
