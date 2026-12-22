# Using PixLlama

[Setup and installation](../README.md)

## First launch

Choose **Get started** to find WLED or enter its address manually. Check the LED count and firmware, then connect. Use the sample layout or add a photo and trace your own runs. **Explore the demo** skips setup. Existing projects open directly in the studio.

Open **Settings** with the gear icon to see controller capabilities, change the connection, edit the layout, manage paired browsers or run setup again. Only owners and administrators can manage connections. Disconnecting leaves the lights as they are.

## Use the studio

1. Open PixLlama on the computer running the server. To add an iPhone, see [Trusted devices](#trusted-devices).
2. Choose **Upload photo** and select a picture of the house. A straight-on photo around dusk gives the best results. The browser creates a scaled JPEG. If the browser cannot decode the picture, try a JPEG or PNG.
3. Tap corners in wiring order. Drag a handle to reposition it. Use **New run** for a gap without LEDs and **Undo** to reverse a step. Zoom in to trace tight corners. If the first lamp is at the other end, choose **Reverse** to flip the preview wiring order. Enter the approximate center-to-center spacing in inches to estimate the lit length, excluding gaps. Save the layout when finished.
4. Pick an effect or open **Patterns**. On iPhone, use **Controls** to change effect settings. Pattern controls are below the light strip. Hearts mark browser-local favorites. **Save scene** stores the design and its brightness on the studio server for all paired devices.
5. In **Preview**, edits stay on screen until you choose **Apply to lights**. Apply turns the segment on and sends the design once. To send edits as you make them, switch to **Live edit** over the house photo.
6. Use **Turn off** or **Turn on** in the toolbar to switch power while keeping the controller’s last effect. The pause icon only pauses the simulation. Manual edits skip the fade and preserve WLED’s default transition. Use WLED’s own interface for firmware configuration and hardware settings.

## Build a playlist

1. Open **Playlists** and choose **New** or **Open or import**. Opening the builder ends Live edit. Give your playlist a name and choose how many times to play it. **Loop** repeats until stopped.
2. Choose from saved scenes, effects and patterns. On iPhone tap **Add scene** to open the same library. **Scenes → Current design** adds the design you were editing. Each entry keeps its own copy, so deleting a scene later is safe.
3. Drag a scene by its dotted handle to change the order. On a phone, swipe the cards to scroll. You can also select a card and use the arrows or press Alt and Left or Right. Set **Duration** from 1 to 3,600 seconds. **Fade in** uses part of that duration, up to 30 seconds. Individual LED patterns switch instantly.
4. Press the play icon below the photo for a simulation. Drag the time slider to inspect a transition. The preview shows one pass on the timeline, with small ticks at scene boundaries. Editing, previewing, importing and saving leave the lights untouched.
5. Choose **Save playlist** and then **Play on lights**. PixLlama checks each step before applying the first scene. Keep the server running. Playback continues when you close the browser or lock your phone. **Stop & turn off** cancels the next step and switches off the lights. If another app has taken control, PixLlama leaves its output alone. When a playlist finishes naturally, the final scene stays on.

A studio can hold 32 playlists with up to 32 scenes each. Stop an active playlist before editing the saved copy. Manual lighting commands take over immediately. Before the next step, PixLlama checks for a changed controller state, a new WLED playlist or a loss of access and stops if it detects a conflict. A server restart also ends playback. The last design may remain visible.

### Automate playback

Open **Settings → Automation** to connect a local client over HTTPS. The playback bar shows which scene is running and labels shows started by automation. See [Playlist automation](automation.md) for the commands and a short Home Assistant trial.

### Import from WLED

Choose **Open or import → Import from WLED**. Select a playlist to preview an editable copy. Review the notes before saving it. PixLlama leaves the original WLED presets and playlists untouched.

The importer reads supported RGB designs, timing and repeat counts. It lists skipped presets and any adjustments. Overlapping full-strip layers use the first layer. Longer runs are trimmed to the connected strip. Independent segments, macros and nested playlists are skipped. Shuffle and end actions are omitted. For a custom palette, PixLlama stores preview colors and checks the palette on WLED before playing. Import again if it changes.

## WLED playlists and manual override

When WLED runs a saved playlist, the studio shows its name and the current preset. **Pause playlist** keeps that effect running and stops rotation. **Apply to lights**, **Live edit** and playing a saved scene automatically take control, including for custom pixel patterns. The studio remembers the interrupted playlist across browser and server restarts. **Stop live** only stops sending edits.

**Resume playlist** ends Live edit and asks WLED to restart the saved playlist from the beginning. Turn on the lights first. The studio checks the controller and saved playlist before restarting it. Unsaved playlists must be saved or stopped in WLED first. A manual override sends no periodic commands. An automation or another controller can start a playlist again at any time.

**Now playing** shows the underlying effect and, when the order is known, the next preset. WLED doesn't report elapsed time. After the live feed observes a preset change, the studio estimates the time left using the saved duration. The estimate resets on reconnect. Shuffled or ambiguous sequences omit the prediction.

## Now playing

Choose **Now playing** over the photo to watch the controller's LED output. The house follows the saved path in wiring order. The strip below shows the received RGB colors from LED 1 through the last LED. The house uses the controller brightness and a simulated glow, so apparent brightness and positions are approximate. No effect from the studio catalog is needed.

If the photo includes planned runs, open **All runs** beside **Now playing** and choose the installed run. This places the full strip on that one path in the photo. Runs are numbered in wiring order. The browser remembers your choice. It leaves the saved layout, your design and the controller unchanged.

Opening Now playing stops Live editing and keeps the current draft. **Back to preview** returns to that draft. Viewing sends no power or design changes. The toolbar power button is still available and changes the lights if you press it. When the lights are off, the house and strip stay dark.

The server shares one [WLED Peek stream](https://kno.wled.ge/interfaces/websocket/#live-led-stream-peek) across active viewers. WLED supports one Peek subscriber at a time, so opening Peek in another app can interrupt Now playing and vice versa. Use **Retry** to resume after another viewer takes over. PixLlama releases the feed when all viewers leave or hide the tab. This view requires a full-resolution, one-dimensional strip feed. It clears the output if the stream fails or WLED sends only a subset of the LEDs.

## Live edit

**Live edit** immediately turns the lights on and applies the current design. Changing effects, switching between effects and patterns, editing groups, adjusting sliders and selecting a scene all update the lights. While a command is running, PixLlama keeps only the latest pending edit.

**Stop live** or **Preview** discards pending edits. A command already sent can still finish. The lights keep the last design until you use the power button or apply another design. Live also ends on power changes, a hidden tab, a failed command or a lost connection. Each tab starts in Preview.

## Patterns

Start with **Candy cane**, **Holiday lights**, **Downlights** or **Winter frost**. Tap a light in the strip or a group underneath to edit its color and size. **Off** creates an unlit gap. Tap the color name for a custom color. Use the copy icon to duplicate a group or **+** to insert a group after it.

Drag a group to reorder it. On iPhone, drag the dotted grip or color square and swipe the labels to scroll. Hold near either end to scroll during a drag. The house and strip preview the new order as you drag. Live sends the change when you drop. Press Escape to cancel or use **Undo** after dropping. You can also move a group with the arrow buttons or focus it and press **Option** (Alt) with the left or right arrow.

Enter the LED spacing under **Edit layout** to enable inches and feet. Lengths round to the nearest whole LED. Downlights repeats one warm white LED followed by five dark LEDs. Change the dark group to adjust the distance between lights. The pattern can have up to 32 groups and must fit at least once. Repeats continue across the traced runs in wiring order, ending with a partial repeat if needed.

PixLlama uses WLED's Solid, Solid Pattern or Solid Pattern Tri when the design fits. Other patterns use [individual LED control](https://kno.wled.ge/interfaces/json-api/#per-segment-individual-led-control) in batches. WLED holds those colors on a frozen segment. Applying a native effect in PixLlama releases that hold. PixLlama remembers the last custom pattern in `.pixllama/pixel-state.json` to restore it when you cycle power from PixLlama. After a controller restart or changes through another app, you may need to reapply a saved scene.

## Trusted devices

For phone pairing, the owner opens [PixLlama over HTTPS](https://localhost:4174) on the host computer. The server requires both a loopback connection and the localhost name for owner access. Anyone who can run software or open a browser on the host can manage the studio. Lock the computer when unattended. An administrator can invite and remove family and guest devices. Administrator invitations and administrator removal require local owner access through the server API.

1. As owner or administrator, click the phone icon for **Trusted devices**. In a narrow window, open **Settings** and choose **Trusted devices**.
2. For the local development certificate, expand **First time using HTTPS on iPhone?** before creating your first code. If Safari already trusts the certificate issuer, skip to step 3.
   - **Only on your own trusted devices**, download the public certificate and transfer it securely to your phone. Compare the SHA-256 fingerprint in the panel with the certificate details. Trusting this development authority is a device-wide decision. Its private key can sign certificates for other sites too. Never send the private key, bypass warnings or install an unfamiliar certificate. Avoid installing a development root on visitors’ devices.
   - Follow Apple’s steps to [install the profile](https://support.apple.com/en-us/102400) and [enable certificate trust](https://support.apple.com/en-us/102390). On iPhone open Settings → Profile Downloaded, then Settings → General → About → Certificate Trust Settings. If the certificate is already trusted, no changes are needed.
3. Choose the level of access and click **Create pairing code**. Keep the dialog open. The QR code grants one browser access and expires after five minutes. Creating another code replaces the previous one. **Cancel pairing** invalidates it immediately.
4. On the same Wi-Fi, scan with Camera, open in Safari, enter a recognizable device name and tap **Pair device**. Bookmark the HTTPS page after pairing. The server’s local network name is preferred. Try the IP address option if local names do not resolve. Each host and browser needs its own pairing.
5. To revoke access, use **Remove** next to that browser. Revocation blocks new requests and closes its open Now Playing streams. A command already sent to the controller can still finish. A paired browser can also choose **Unpair** in Settings or on the guest remote. Revoking a browser does not remove a manually installed trust profile.

| Role | Access | Duration |
| --- | --- | --- |
| Owner | All studio functions and device management on the server | Local access |
| Administrator | Full studio, family and guest device management | Up to 365 days |
| Family | Full studio, house photo, layout, scenes, controls and Now Playing | Up to 180 days |
| Guest | Power, brightness and playing existing saved scenes, without the photo or editor | Up to 12 hours |

Pairing is per browser. Clearing cookies, changing host names or using private browsing can require a fresh pairing. Saved photos, scenes and paths stay on the server. Browser-local favorites and the choice of run in Now Playing are specific to the current browser and address.

### Connection boundaries

- Phones use HTTPS for the app, API, commands and LED stream. A single-use code travels in the QR link fragment, is removed from the address bar and is redeemed by POST. Each session uses a random, host-only [Secure, HttpOnly, SameSite=Strict cookie](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). Only its digest and device details persist in `.pixllama/devices.json`. Invitations live in memory and expire on restart.
- If you configure an HTTP address, the server communicates with WLED over **HTTP and WebSocket** on your network. The studio has no control over direct access to WLED. Keep the board isolated from untrusted clients. Never port-forward either service. See [WLED’s remote access guidance](https://kno.wled.ge/advanced/access-over-internet/).
- The computer running PixLlama must stay awake. The listener accepts owner access on localhost and HTTPS pairing on configured local network names from private IPv4 clients. A guest Wi-Fi network may isolate devices. Do not proxy untrusted requests onto the owner origin.
