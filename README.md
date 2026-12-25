# <img src="public/mark.svg" width="40" alt="" /> PixLlama

**PixLlama** is a local lighting studio for designing, previewing, and controlling [WLED](https://kno.wled.ge/) lights on your house. Upload a photo and trace your roofline once, then test effects and custom patterns on screen before applying them to your lights—or edit live, run playlists, and see what’s playing right on the photo. It runs on your own computer and works in desktop and mobile browsers.

![PixLlama Home showing simulated WLED output on the sample house and four quick picks](docs/desktop.png)

[See the iPhone layout](docs/iphone.png) · [Read the user guide](docs/guide.md) · [Sign in on a phone](docs/guide.md#admin-sign-in)

## Try it without hardware

Requires [Node.js 26 LTS](https://nodejs.org/en/download) and npm. If you use nvm, run `nvm install` in the cloned folder to match `.nvmrc` before installing dependencies.

```sh
git clone https://github.com/sheffy6/PixLlama.git
cd PixLlama
npm ci
npm run dev
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) in your browser. A fresh install starts with a generated sample house and 300 simulated LEDs. **Offline** means no controller is connected—you can still try effects, upload a photo, edit the layout, and save scenes.

1. Open **Effects**, choose **Upload photo**, and tap corners in wiring order. Start a **New run** wherever there’s an unlit gap.
2. Try one of the 23 recommended effects or open **Patterns** to arrange colors and unlit gaps. **Save scene** stores the design and brightness. Reopen it in **My scenes** to [update it or save a copy](docs/guide.md#edit-a-saved-scene).
3. Stay in **Preview** to experiment without touching your actual lights. The animation estimates the colors and movement you’ll see on your house.

## Home

After setup, PixLlama opens on the [Now playing dashboard](docs/guide.md#now-playing). Click the PixLlama logo or tap **Home** to return from the editor. On phones, the main navigation stays at the bottom.

With WLED connected, watch live LED output on the photo, switch power, adjust brightness, or pause and skip through a PixLlama playlist. **Choose favorites** pins scenes, effects, and playlists in this browser. Tapping a pick plays it on the lights immediately. Open **Effects**, **Patterns**, **My scenes**, or **Playlists** to preview first.

## Effect Library

Go to **Effects → Manage effects** to choose what appears in PixLlama. The default collection includes 23 effects and 15 palettes. Connect WLED to browse its full library. A local WebAssembly worker runs WLED 16.0.1 algorithms for up to 160 strip effects on your photo, including saved scenes and playlist previews. See [preview options and limits](docs/guide.md#effect-previews).

Library choices follow you across paired devices. Hiding a design keeps saved scenes and playlists intact. [Learn how to customize the library](docs/guide.md#effect-library).

## Connect WLED

Choose **Get started** on first launch or open **Settings → Connect WLED** later. Pick a controller discovered on your network (via Bonjour/mDNS), or enter a local IPv4 address or `.local` hostname. PixLlama checks the device on HTTP port 80 and saves its verified IP—if your router later assigns a new address, reconnect in Settings.

For unattended setup, put the controller’s base URL in `.pixllama/controller-url` or set `WLED_URL` when starting PixLlama:

```sh
WLED_URL=http://your-controller.local npm run dev
```

A selection in Settings (including **Disconnect**) takes precedence over the startup address. Setting `WLED_URL=""` always forces preview-only mode.

**WLED requirements:** Once connected, PixLlama uses the LED count reported by WLED. Applying designs requires one full-length, ungrouped segment without mirroring, offset, an external freeze, or real-time input. Traced runs map onto that segment in wiring order.

| Control                                         | What it does                                                                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apply to lights**                             | Turns on the lights and sends the current design once.                                                                                       |
| **Live edit**                                   | Applies the current design immediately and updates the lights as you edit.                                                                   |
| **Now playing**                                 | Streams live LED colors from WLED Peek onto your house photo. Requires a 1D strip.                                                           |
| **Turn off**                                    | Switches off the controller output. (The pause icon on the photo only pauses the preview simulation.)                                        |
| **[Playlists](docs/guide.md#build-a-playlist)** | Arrange effects, patterns, and saved scenes. Scrub a preview, import a WLED playlist, or choose **Play on lights** for server-side playback. |
| **Switch to**                                  | Switch to another saved playlist from Home or its editor without turning off the lights. |
| **[Manual override](docs/guide.md#override-an-automated-playlist)** | Take control of a scheduled playlist, set a return timer or resume the interrupted scene. |
| **Stop & turn off**                             | Stops the active PixLlama playlist and turns off the lights. (When a playlist finishes on its own, the last scene stays lit.)                |
| **Resume playlist**                             | Continues a paused PixLlama scene. Restarts a saved WLED playlist from the beginning.                                                        |
| **[Automation](docs/automation.md)**            | Trigger saved playlists, check status, or stop playback from a local HTTPS client such as Home Assistant or Node-RED.                        |

## Use a phone over HTTPS

Development mode (`npm run dev`) only listens on this computer. To use a phone or another device, run a production build on a machine that stays awake with an HTTPS certificate trusted by your devices that covers both `localhost` and your local network name.

- With an existing trusted [mkcert](https://github.com/FiloSottile/mkcert) authority, run `npm run setup:https`. This writes local TLS files under `.pixllama/tls/` and leaves system trust settings alone.
- With your own certificate, set `TLS_CERT` and `TLS_KEY` to the PEM certificate chain and private key paths, and set `STUDIO_HOST` to the matching network name (without scheme or port). Optionally set `TLS_ISSUER` to the public issuer certificate.

```sh
npm run build
npm start
```

**For your own devices**, open [https://localhost:8443](https://localhost:8443) on the host or use an existing administrator browser. Choose **Settings → Admin sign-in** and set a password once. Open the displayed studio address on your phone or another browser on the same network and sign in. You can close the original tab. [Learn about sign-in and recovery](docs/guide.md#admin-sign-in).

**For other people**, open **Trusted devices** and create a single-use QR code. **Family** can control lights and edit the photo, layout, scenes, playlists and Effect Library. **Guest** gets a temporary remote. Keep the admin password private. See the [pairing guide](docs/guide.md#trusted-devices) for certificate setup and revocation.

### Network settings

On a new local install, open [https://localhost:8443](https://localhost:8443) on the host. [http://localhost:8080](http://localhost:8080) redirects there. Upgrading an existing studio keeps its HTTPS port, usually 4174. Development mode stays on loopback HTTP at port 4173.

Open **Settings → Network** to copy the HTTPS address or scan it with a phone. This QR code contains just the address. Use **Trusted devices** for pairing. Browsers may need to sign in again when switching to a new hostname.

On the host, choose **Change ports**, save, then stop and restart `npm start`. Use two different ports from 1024 through 65535, or enter 0 to turn off the separate HTTP listener. The current address keeps working until restart. If a port becomes unavailable, use the environment overrides below to regain access and correct `network.json` in the studio data directory with the server stopped.

#### Managed servers

Setting a port in the service environment overrides local port settings. Older launchers installed before v0.1.2 also manage ports through the environment. Restart the service after changes.

| Variable             | Purpose                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `PORT`               | HTTPS port. Use 443 for a dedicated server with permission to bind it.                                                    |
| `HTTP_REDIRECT_PORT` | Optional HTTP redirect port. Set 80 for a bare hostname or 0 to disable. Defaults to off when ports are managed.          |
| `HTTPS_ALIAS_PORT`   | Optional second HTTPS port to keep previous bookmarks, pairing links and automation URLs working.                         |
| `STUDIO_HOST`        | Preferred DNS name or private IP for new links.                                                                           |
| `STUDIO_ALIASES`     | Additional accepted names, separated by commas. Every name must resolve to this server and be covered by its certificate. |

For example, to migrate an existing studio to `https://pixllama.local`, first configure DNS or mDNS for both names and issue a trusted certificate covering both names, `localhost` and any IP address you use. Then set the following service variables, substituting the previous name and port.

```sh
STUDIO_HOST=pixllama.local
STUDIO_ALIASES=your-studio.local
PORT=443
HTTP_REDIRECT_PORT=80
HTTPS_ALIAS_PORT=4174
```

Keep the service unprivileged. If the HTTP port is occupied, HTTPS stays available and **Network** reports the conflict. An HTTP visit to `/` or `/index.html` on either the redirect or HTTPS port keeps the hostname and drops query strings and fragments. Always use the original HTTPS link for pairing and the HTTPS API address for automation. PixLlama rejects API requests over HTTP.

Keep PixLlama and WLED on a trusted local network. Anyone with local browser access on the host can manage PixLlama via `localhost`. Pairing protects PixLlama access only—direct access to WLED and HTTP traffic between the server and controller remain separate.

## Software updates

Open **Settings → Software updates** to check for a release, read its notes and install when ready. Automatic updates and unstable builds both start off. Use `npm start` and install the GitHub CLI for signature verification. The [update guide](docs/updates.md) covers the one-time setup, security checks, automatic recovery and restoring a previous version.

## Storage and privacy

- **Data location:** PixLlama stores your photo, layout, scenes, and playlists in `.pixllama/studio.json`. Device records, controller settings, and remembered patterns stay in the same directory. Set `STUDIO_DATA_DIR` to move it.
- **HTTPS certificates:** New installations store local TLS files in `.pixllama/tls/`.
- **Legacy `.luma/` directory:** Existing installations continue using `.luma/` until migrated. To rename it, stop the server, move the entire `.luma/` folder to `.pixllama/`, keep any explicit directory or certificate settings in sync, and restart.
- **Isolation:** Keep data directories private and run only one PixLlama server per data directory.

The repository includes a generated sample image and screenshots taken with a simulated controller. When contributing, keep personal photos, local settings, credentials, backups, and real controller exports out of commits, and review screenshots for identifying details.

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

The PixLlama application is [MIT licensed](LICENSE) © 2026 PixLlama contributors.

The optional [WLED preview engine](engine/README.md) and its worker are separately licensed under [EUPL 1.2](public/assets/wled/LICENSE.txt). Based on WLED 16.0.1 © 2016–present Christian Schwinne and contributors and the MeowScript simulator © 2026 MeowScript LLC. Modified December 22, 2026 by PixLlama contributors. Redistribute the [matching engine source](public/assets/wled/source.tgz), [worker source](public/assets/wled/worker.js), [notices](public/assets/wled/NOTICE.txt) and [palette credits](public/assets/wled/palettes.tsv) with the module. Installed copies include these under **Settings → WLED previews → Source and licenses**.
