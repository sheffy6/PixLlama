# <img src="public/mark.svg" width="40" alt="" /> PixLlama

Preview [WLED](https://kno.wled.ge/) effects on a photo of your house. Trace the wiring once, build patterns, arrange scenes into playlists, then watch the actual controller output follow the same path. PixLlama runs on your own computer and works in desktop and mobile browsers.

![The Twinklefox effect on a snowy sample house in PixLlama](docs/desktop.png)

[See the iPhone layout](docs/iphone.png) · [Read the user guide](docs/guide.md) · [Pair a phone](docs/guide.md#trusted-devices)

## Try it without hardware

Install [Node.js 26 LTS](https://nodejs.org/en/download) and npm. If you use nvm, run `nvm install` in the cloned folder before installing dependencies. The included `.nvmrc` selects Node 26.

```sh
git clone https://github.com/sheffy6/PixLlama.git
cd PixLlama
npm ci
npm run dev
```

Open [PixLlama on this computer](http://127.0.0.1:4173). A fresh install starts with a generated sample house and 300 simulated LEDs. **Offline** means no controller is connected. You can still try the effects, upload a photo, edit the layout and save scenes.

1. Choose **Upload photo** and tap the corners in wiring order. Start a **New run** wherever the wire crosses a gap.
2. Try one of 23 effects or open **Patterns** to arrange colors and unlit spaces. **Save scene** keeps the design and brightness.
3. Stay in **Preview** to experiment. The animation estimates the colors and movement you’ll see on the lights.

## Connect WLED

Choose **Get started** on first launch or open **Settings → Connect WLED** later. Pick a nearby controller advertising WLED over Bonjour or enter a private IPv4 address or `.local` name. PixLlama checks the device on HTTP port 80 before you connect. The saved connection uses the checked IP. If your router changes that address, reconnect in Settings.

For unattended setup, you can supply the controller’s base URL in the private file `.pixllama/controller-url` or set `WLED_URL` when starting PixLlama. Replace the example address with your own.

```sh
WLED_URL=http://your-controller.local npm run dev
```

A selection in Settings (including Disconnect) takes precedence over the startup address. An empty `WLED_URL` always forces preview only. Once connected, PixLlama uses the LED count reported by WLED. Applying designs requires one full-length, ungrouped segment without mirroring, offset, an external freeze or real-time input. Photo runs map onto that segment in wiring order.

| Control | What happens |
| --- | --- |
| **Apply to lights** | Turns on the lights and sends the current design once. |
| **Live edit** | Sends the current design immediately and updates the lights as you edit. |
| **Now playing** | Shows the RGB data from WLED Peek. Requires a full-resolution, one-dimensional feed. |
| **Resume playlist** | Restarts a saved WLED playlist interrupted by an edit or manual pause. |
| **[Playlists](docs/guide.md#build-a-playlist)** | Arrange effects, patterns and saved scenes. Scrub through a preview, import a WLED playlist or choose **Play on lights** to start server playback. |
| **Stop & turn off** | Stops the current PixLlama playlist and switches off the lights. Natural completion leaves the last scene lit. |
| **[Automation](docs/automation.md)** | Let a local HTTPS client start a saved playlist, check playback or stop a run. Includes a Home Assistant example. |
| **Turn off** | Switches off the controller output. The pause icon on the photo only pauses the simulation. |

## Use a phone over HTTPS

Development mode listens only on this computer. For a phone, run a production build on a computer that stays awake. Configure a certificate trusted by your devices that covers both `localhost` and your local network name.

- With an existing trusted [mkcert](https://github.com/FiloSottile/mkcert) authority, run `npm run setup:https`. This writes local TLS files under `.pixllama/tls/` and leaves system trust settings alone.
- With your own certificate, set `TLS_CERT` and `TLS_KEY` to the PEM certificate chain and private key paths. Set `STUDIO_HOST` to the matching network name without a scheme or port. An optional `TLS_ISSUER` can point to the public issuer certificate.

```sh
npm run build
npm start
```

On the host, open [https://localhost:4174](https://localhost:4174), select **Trusted devices** and create a single-use pairing code. Scan it on a phone connected to the same network. **Family** gets the editor, photo and scenes. **Guest** gets a temporary remote. See the [pairing guide](docs/guide.md#trusted-devices) for certificate setup and revocation.

Keep both services on a trusted network. Anyone with browser access on the server can manage the studio through localhost. Pairing protects PixLlama access only. Direct access to WLED and the connection from the server to an HTTP controller remain separate.

## Storage and privacy

PixLlama stores your photo, layout, scenes and playlists in `.pixllama/studio.json`. Device records, controller settings and remembered patterns also stay in the data directory. Set `STUDIO_DATA_DIR` to move this data. New installations use `.pixllama/tls/` for HTTPS. Existing installations keep their original private folder for data and certificates. To rename it, stop the server and move the entire folder to `.pixllama/` before restarting. Keep any explicit directory and certificate settings in sync. Keep these directories private and use only one server per data directory.

The repository includes a generated sample image and screenshots taken with a simulated controller. When contributing, keep personal photos, local settings, credentials, backups and real controller exports out of commits. Review screenshots for identifying details.

## Development

```sh
npm test
npx playwright install chromium webkit
npm run test:browser
```

GitHub Actions runs these checks on pull requests and pushes to `main`. Dependabot checks npm packages and workflow actions weekly.

Tests use temporary data and a simulated WLED server. The TLS fixture requires OpenSSL with `req -addext` support. The browser suite builds the app and tests desktop Chromium and touch WebKit.

PixLlama uses the [Spectrum mark](brand/spectrum.svg). To rebuild its icons and the [logo comparison sheet](brand/options.png), install Playwright Chromium and run `node brand/render.mjs spectrum`.

## License

[MIT](LICENSE) © 2026 PixLlama contributors.
