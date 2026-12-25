# Using PixLlama

[Setup and installation](../README.md)

## First launch

Choose **Get started** to find WLED on your network or enter its address manually. Check the LED count and firmware, then connect. Use the sample layout or upload a photo and trace your own runs. **Explore the demo** skips setup. Existing installations open on the [Now playing dashboard](#now-playing).

Open **Settings** with the gear icon to inspect controller capabilities, change the connection, edit the layout, manage paired browsers, or run setup again. Only owners and administrators can manage connections. Disconnecting leaves your lights as they are.

## Using the editor

1. Open PixLlama on the computer running the server. To use your own phone or another browser, see [Admin sign-in](#admin-sign-in).
2. Open **Effects**. On a phone, tap the three dots for **Photo and layout**. Choose **Upload photo** and select a picture of your house. A straight-on photo around dusk gives the best results. Your browser creates a scaled JPEG. If it can’t decode the image, try a JPEG or PNG.
3. Tap corners in wiring order. Drag a handle to reposition it. Use **New run** for a gap without LEDs and **Undo** to reverse a step. Zoom in to trace tight corners. If the first light is at the other end, choose **Reverse** to flip the preview wiring order. Enter the approximate center-to-center spacing in inches to estimate the lit length (excluding gaps). Save the layout when finished.
4. Pick an effect under **Effects** or open **Patterns**. On a phone, tap the up arrow beside **Live edit** to collapse the house preview while browsing. Tap the down arrow to restore it. **Preview** and **Live edit** stay visible either way. Use **Controls** to adjust effect settings. Pattern controls appear below the LED strip. Hearts mark browser-local favorites. **Save scene** stores the design and its brightness on the PixLlama server for all paired devices.
5. In **Preview**, edits stay on screen until you choose **Apply to lights**. Apply turns the segment on and sends the design once. To send edits as you make them, switch to **Live edit** over the house photo. Changing tabs only changes the preview. Selecting a design or adjusting a control sends the change while Live edit is on.
6. Use **Turn off** or **Turn on** in the toolbar to switch power while keeping the controller’s last effect. The pause icon on the photo only pauses the preview simulation. Manual edits apply immediately without fading, while leaving WLED’s default transition setting intact. Use WLED’s own web interface for firmware configuration and hardware settings.

### Edit a saved scene

Open **My scenes** and select a saved pattern or effect. The editor shows its name above the save buttons. Choose **Update scene** to change the design or rename it. The scene stays in the same place in My scenes and remains pinned wherever you marked it as a favorite. Choose **Save as new** to keep both versions.

If someone else changes the same scene while you edit, you can save your draft as a new scene or reopen the latest version in **My scenes**. Playlists keep their own copies of scenes. To use an updated scene in an existing playlist, replace that step with the new version from **Scenes**.

## Effect Library

Open **Effects → Manage effects**. On a phone, the button sits below the house photo. You can also open **Color palette → Manage palettes** from the controls of an effect that uses palettes. Opening the library ends Live edit and leaves the lights as they are.

1. Choose **Effects** or **Palettes**. Search by name or WLED slot number, or select **Hidden** to find new choices. The **Recommended** filter shows the original 23 effects or 15 palettes.
2. Turn individual rows on or off. With a search or filter active, **Show matching** enables only compatible results. The number shows how many hidden entries will change. **Reset matching** restores the recommended visibility of those results. Clear the search and choose **All** to use **Show all** or **Reset** for the entire tab.
3. Select **Save changes** to update both tabs across paired devices. If you cancel with unsaved edits, choose **Keep editing** or **Discard**. The editor, playlist builder and Home picks use the new selection. Hiding something keeps the current design, saved scenes, playlist steps and browser favorites intact. Showing a favorite again brings it back to Home.

Use **2D** to find matrix effects. **Strip + 2D** effects work on a roofline. Matrix-only entries are listed for reference and cannot be enabled on a strip. **Audio** effects need audio input or sound simulation in WLED.

### Effect previews

Choose an effect in **Preview** to try it on the house photo. Move the sliders, change its palette, or try it in a playlist. These changes stay on screen until you apply them or turn on **Live edit**. Open **Now playing** for actual LED output.

- **WLED preview** runs the WLED 16.0.1 effect in your browser. It supports up to 1,024 LEDs on a single strip. PixLlama checks both the slot and the name before using a WLED algorithm. Audio effects use simulated sound. Some WLED controls use values from 0 to 255 or 0 to 31.
- **Basic preview** uses the lightweight animation for a recommended effect when the engine or the required palette is unavailable.
- **Live only** means the editor can save the design but cannot simulate it. Image, Copy Segment and Slow Transition need features outside the virtual strip.

**Settings → WLED previews** is on by default. Switch it off to use basic previews in this browser. The control applies to the editor, scenes, thumbnails and playlist previews. The same panel links to the engine source and licenses.

The browser uses a local copy of the engine. The server reads color stops for controller palettes and the LED gamma value when available. Refresh the Effect Library after changing these on your board. The preview falls back to gamma 2.2 if WLED does not expose the value. The photo, colors and preview frames stay local.

Blink, strobe, chase flash and lightning effects start paused when selected. Other effects may also flash. Use the pause button or enable reduced motion on your device before browsing. The preview for a timed Sunrise opens at the midpoint in the editor. Playlist previews follow the timeline. Randomness, audio, screen brightness and animation phase can differ from your lights. Large timeline jumps use a short warm-up, so a stateful effect can look different after scrubbing.

Use **Refresh from WLED** after changing firmware or custom palettes. The studio reads the connected controller’s effect details and color samples. A custom palette without a name appears by slot number. If the colors change, select the palette again and save a new copy of the design or reimport the playlist. When the controller is offline, you can keep editing the recommended collection.

## Build a playlist

Open **Playlists** to browse all your saved playlists. The list marks the playing or paused playlist. Tap any row to preview or edit it, then choose **All playlists** to go back. Browsing leaves playback alone, even when an automation started it. Opening Playlists ends Live edit.

1. Choose **New playlist**. Give it a name and choose how many times to play it (**Loop** repeats until stopped).
2. Choose from saved scenes, effects, and patterns. On mobile, tap **Add scene** to open the same library. **Scenes → Current design** adds the design you were editing. Each entry keeps its own copy, so deleting a saved scene later won’t affect the playlist.
3. Drag a scene by its dotted handle to reorder it. On mobile, swipe the cards to scroll. You can also select a card and use the arrow buttons or press **Alt** (Option) + Left/Right arrow. Enter **Duration** in seconds or minutes and seconds. Both `90` and `1:30` mean a minute and a half. Durations range from 1 to 3,600 seconds. **Fade in** can be 0 to 30 seconds and must fit within the scene. Both fields accept tenths of a second, including decimal commas. Fix any scene marked **Check timing** before saving. Per-LED patterns switch instantly without fading.
4. Press the play icon below the photo for a preview simulation. Drag the time slider to inspect a transition. The preview shows one pass on the timeline, with ticks at scene boundaries. Editing, previewing, importing, and saving leave your lights untouched.
5. Choose **Save playlist** and then **Play on lights**. PixLlama checks every scene before applying the first one. Keep the server running—playback continues even when you close your browser or lock your phone. **Stop & turn off** cancels upcoming scenes and switches off the lights. If another app has taken control, PixLlama leaves its output alone. When a playlist finishes naturally, the final scene stays lit.

To switch, open another playlist, preview it if you like, and choose **Switch to** followed by its name. Save any edits first. You can also switch from a playlist in **Quick picks** or **Favorites**. Switching starts the first scene without a power-off command. If a scene fails the initial checks, the previous playlist stays playing or paused. If WLED loses contact during a write, check the lights before trying again.

You can edit a playing or paused PixLlama playlist. Choose **Save for next play** to update the saved playlist without changing the lights. **Playing earlier version** means the current run keeps its original scenes, timing and repeats. The new version starts the next time you start the playlist. Stop playback before deleting the playlist.

PixLlama can store up to 32 playlists with up to 32 scenes each. Applying a design takes over once it passes the controller checks. If PixLlama rejects the design before sending it, the playlist keeps running. Before each next step, PixLlama checks for controller state changes, a new WLED playlist, or lost access and stops if it detects a conflict. A server restart also ends playback, leaving the last design lit.

### Recover an interrupted edit

If you reload the same signed-in tab, PixLlama reopens an unfinished playlist, layout, or Effect Library edit. Choose **Back to preview** from Home to return to your effect or pattern. Each keeps its own settings and scene name. Restoring a draft leaves Live edit off and sends nothing to the lights.

Drafts use temporary browser storage in this tab. A layout draft includes its photo. Save before closing the tab, signing out, switching devices, or clearing browser data. If storage is unavailable or full, save before reloading.

When another device saves, the layout and Effect Library editors keep your edits while fetching the latest studio. Review and save again. If the same settings may have changed, **Replace saved** overwrites the shared version. Choose **Keep editing** to cancel the replacement. To leave the shared version untouched and drop your draft, close the editor and choose **Discard**.

### Recover a playlist draft

If another device saves while you edit, PixLlama checks the latest studio when you try to save or delete. Your draft stays open. If the check fails, choose **Retry refresh**. This only reads the latest data. Keep the editor open until you save or discard your draft.

- If the change was elsewhere, review your draft and save again. This also works for new playlists and imports. To retry a deletion, choose **Delete playlist** and confirm again. The prompt uses the saved name even after you type a new name.
- If someone changed this playlist, choose **Save as copy** to keep both versions, or **Keep editing** to continue working on your draft. To use the other version, choose **Reload latest** and confirm **Discard**. You can then edit or delete the latest version.
- If someone deleted the playlist, **Save as new** gives your draft a new playlist ID.
- If playback changed, check which playlist is running. Choose **Save for next play** to leave the current run unchanged. A playing or paused playlist must be stopped before you can delete it.

PixLlama never merges scenes or retries a save or deletion automatically. Checking for changes leaves the lights alone.

### Automate playback

Open **Settings → Automation** to connect a local client over HTTPS. The playback bar shows which scene is running and labels playlists started by automation. See [Playlist automation](automation.md) for API commands and a short Home Assistant trial.

### Import from WLED

Choose **Playlists → Import from WLED**. Select a playlist to preview an editable copy and review any import notes before saving. PixLlama leaves the original WLED presets and playlists untouched.

The importer reads supported RGB designs, timing, and repeat counts, and lists skipped presets along with any adjustments. Overlapping full-strip layers use the first layer only, and longer presets are trimmed to the connected strip. Independent segments, macros, and nested playlists are skipped; shuffle and end actions are omitted. For custom WLED palettes, PixLlama stores preview colors and verifies the palette on WLED before playing—import again if you change it in WLED.

## Override an automated playlist

When **Now playing** says **Started by automation**, use **Apply to lights** in the editor or switch to another playlist to take control. **Manual override** shows which schedule is paused. Choose how long to keep your new look.

- **Until next scheduled event** is the default. The next Start or Stop sent to PixLlama ends the override.
- **15 minutes**, **30 minutes** or **1 hour** resumes the original playlist automatically. Changing the duration starts a new timer. Applying another look keeps the timer you already set.
- **Until I change it** ignores scheduled starts. Choose **Resume scheduled playlist** when ready.

**Resume scheduled playlist** returns to the interrupted scene and its remaining time. It uses the version playing when you took over. If the manual playlist finishes first, its final look stays lit. Closing the browser leaves the timer running. Restarting the server, changing controllers or revoking automation access cancels the pending return.

**Stop & turn off**, **Turn off** and a scheduled Stop all end the override, including a timed or indefinite one. A Stop prevents the timer from turning the lights back on. If the controller output changed outside PixLlama, check **Now playing** before taking control again. PixLlama responds to commands from your [automation client](automation.md). It has no copy of your calendar.

## WLED playlists and manual override

When WLED runs a saved playlist, PixLlama shows its name and current preset. **Pause playlist** keeps that effect running and stops playlist rotation. **Apply to lights**, **Live edit**, and playing a saved scene automatically take control, including for custom pixel patterns. PixLlama remembers the interrupted playlist across browser and server restarts. **Stop live** only stops sending live edits.

**Resume playlist** ends Live edit and asks WLED to restart the saved playlist from the beginning (turn on the lights first). PixLlama verifies the controller and saved playlist before restarting it. Unsaved playlists must be saved or stopped in WLED first. While overridden, PixLlama sends no periodic commands—another app or schedule can start a playlist again at any time.

**Now playing** shows the underlying effect and, when the order is known, the next preset. WLED doesn’t report elapsed time; after the live feed observes a preset change, PixLlama estimates time remaining from the saved duration. The estimate resets on reconnect, and shuffled or ambiguous sequences omit the prediction.

## Now playing

**Home** opens after setup or sign-in. Select the PixLlama logo, **Home**, or the editor’s **Now playing** button to return here. On a phone, **Home** is the first tab in the bottom bar. Returning home ends Live edit and keeps your draft. **Back to preview** returns to the editor. Opening Home sends no lighting commands.

- **Power and brightness** control the connected lights. Release the slider to set the brightness. When the lights are off, use **Turn on** to bring back the last look or select a pick to start something else.
- **Quick picks** play on the lights immediately. **Choose favorites** lets you pin saved scenes, playlists, and effects on this browser. Selecting hearts in **Effects** changes the same list. Remove all favorites to see suggestions again. Quick effects keep the current brightness if the lights are on and start at 80% if off. Saved scenes and playlists use their stored levels.
- **PixLlama playlists** show the current scene, progress, time remaining, and the next scene. **Pause** holds the playlist timer while the current WLED effect keeps running. **Resume** continues from the remaining time. **Skip** advances one scene and preserves the pause state. A brightness change lasts until the next scene. **Stop & turn off** ends playback and switches the lights off. Use **Switch to** for another saved playlist. To change to a scene or effect during playback, open it in the editor and choose **Apply to lights**.
- **WLED playlists** have [separate pause and resume behavior](#wled-playlists-and-manual-override). Resuming one starts it from the beginning.

Settings shows **Now playing idle** when there’s no active feed. **Now playing connected** means PixLlama is receiving one color per LED. If the controller doesn’t support the feed or the last check failed, Settings shows **Now playing unavailable**. Open **Now playing** to see the reason and retry.

Home displays the controller’s live LED output on the photo. The house follows your saved path in wiring order, and the strip below shows the received RGB colors from LED 1 through the last LED. The house preview uses controller brightness and a simulated glow, so apparent brightness and positions are approximate. No effect from the PixLlama catalog is required.

If your photo includes planned runs, open **All runs** over the photo and choose the installed run. This maps the full strip onto that one path in the photo (runs are numbered in wiring order). Your browser remembers this choice without changing the saved layout, your design, or the controller.

When the lights are off, the house and strip stay dark. When the feed is unavailable, the house stays dark and the dashboard shows the connection issue. You can still use the editor to preview a design.

The server shares one [WLED Peek stream](https://kno.wled.ge/interfaces/websocket/#live-led-stream-peek) across active viewers. WLED supports only one Peek subscriber at a time, so opening Peek in another app can interrupt Now playing and vice versa. Use **Retry** to resume after another viewer takes over. PixLlama releases the feed when all viewers leave or hide the tab. Now playing requires a full-resolution 1D strip feed and clears the display if the stream drops or WLED sends only a subset of LEDs.

## Live edit

**Live edit** immediately turns the lights on and applies your current design. Changing effects, switching between effects and patterns, editing groups, adjusting sliders, and selecting a scene all update the lights. While a command is in flight, PixLlama keeps only the latest pending edit.

**Stop live** or **Preview** discards pending edits (a command already sent can still finish). The lights keep the last design until you turn them off or apply something else. Live edit also ends on power changes, a hidden tab, a failed command, or a lost connection. Every tab starts in Preview.

## Patterns

Start with **Candy cane**, **Holiday lights**, **Downlights**, or **Winter frost**. Tap an LED in the strip or a group underneath to edit its color and size. **Off** creates an unlit gap. Tap the color name for a custom color. Use the copy icon to duplicate a group or **+** to insert a group after it.

Drag a group to reorder it. On mobile, drag the dotted grip or color square and swipe the labels to scroll; drag near the left or right edge to scroll while dragging. The house and strip preview the new order as you drag, and Live edit sends the change on drop. Press **Escape** to cancel or **Undo** after dropping. You can also reorder a group with the arrow buttons or by focusing it and pressing **Alt** (Option) + Left/Right arrow.

Enter your LED spacing under **Edit layout** to enable inches and feet. Lengths round to the nearest whole LED. Downlights repeats one warm white LED followed by five dark LEDs—change the dark group to adjust spacing between lights. A pattern can have up to 32 groups and must fit at least once. Repeats continue across traced runs in wiring order, ending with a partial repeat if needed.

PixLlama uses WLED’s Solid, Solid Pattern, or Solid Pattern Tri when the design fits. Other patterns use [individual LED control](https://kno.wled.ge/interfaces/json-api/#per-segment-individual-led-control) in batches, which holds those colors on a frozen segment in WLED. Applying a native effect in PixLlama releases that hold. PixLlama remembers the last custom pattern in `.pixllama/pixel-state.json` so it can restore it when you cycle power from PixLlama. After a controller restart or changes from another app, you may need to reapply a saved scene.

## Admin sign-in

PixLlama has one optional local admin password. There is no default password. Use a trusted HTTPS connection on your local network. For certificate setup on iPhone, see [Trusted devices](#trusted-devices).

1. On the server, open [PixLlama over HTTPS](https://localhost:8443), or use a browser already paired as an administrator. Older installs may still use port 4174. Check [Network settings](../README.md#network-settings) for the active address. Choose **Admin sign-in** at the end of setup or in **Settings**.
2. Set a unique password of 15 to 128 characters. Save it in your password manager. Keep your existing administrator pairing as a backup.
3. Open the **Studio address** shown after saving on your other browser or phone. Bookmark that address. Enter the password and select **Sign in**. If the browser already has Family or Guest access, use a separate browser profile or **Unpair** it first.
4. Sign-in lasts up to 12 hours by default. Choose **Remember this browser for 30 days** only on a personal device. Give it a recognizable name. You can close the original browser. Private browsing, clearing cookies or changing the hostname can require another sign-in.

**Settings → Sign out** ends this browser’s password session. Use **Trusted devices → Remove** to end another session. Someone with the password can sign in again. Changing the password in **Settings → Admin sign-in** requires the current password and ends all password sessions. QR pairings and automation tokens stay active. Revoke those separately if needed.

### Forgot the password?

Only the server owner can reset it. From a shell on the machine or container running PixLlama, run the following command with the path to your trusted certificate authority and the correct local port. This disables password sign-in and signs out password sessions immediately. It preserves QR pairings and your lighting project.

```sh
curl -4fsS --cacert /path/to/issuer.pem \
  -H 'X-PixLlama: studio' -H 'Content-Type: application/json' \
  -d '{"action":"reset"}' https://localhost:8443/api/admin-password
```

Use an existing paired administrator browser or the local owner page to set a new password. On a headless server without a paired administrator, the owner can create a one-time administrator link by using the same command with `-d '{"role":"admin"}'` and the path `/api/invite`. Open one of the returned URLs in a trusted browser within five minutes. Keep that link private.

## Trusted devices

The server requires both a loopback connection and the `localhost` hostname for HTTPS owner access. Anyone who can run software or open a browser on the host can manage PixLlama, so lock the computer when unattended. An administrator can invite and remove family and guest devices. Only the local owner can issue an administrator QR pairing or revoke another paired administrator.

1. As owner or administrator, click the phone icon for **Trusted devices**. In a narrow window, open **Settings** and choose **Trusted devices**.
2. For a local development certificate on iOS, expand **First time using HTTPS on iPhone or iPad?** before creating your first code. If your browser already trusts the certificate issuer, skip to step 3.
   - **Only on your own trusted devices**, download the public certificate and transfer it securely to your device. Compare the SHA-256 fingerprint shown in PixLlama with the certificate details. Trusting a development authority is a device-wide decision—its private key can sign certificates for other sites too. Never share the private key, bypass browser warnings, or install an unfamiliar certificate, and avoid installing a development root on visitors’ devices.
   - Follow Apple’s steps to [install the profile](https://support.apple.com/en-us/102400) and [enable certificate trust](https://support.apple.com/en-us/102390). On iPhone or iPad, open **Settings → Profile Downloaded**, then **Settings → General → About → Certificate Trust Settings**.
3. Choose the access level and click **Create pairing code**. Keep the dialog open—the QR code grants one browser access and expires after five minutes. Creating another code replaces the previous one, and **Cancel pairing** invalidates it immediately.
4. On the same Wi-Fi, scan the QR code, open the link in your browser, enter a recognizable device name, and tap **Pair device**. Bookmark the HTTPS page after pairing. The server’s local network name is preferred; try the IP address option if `.local` names don’t resolve. Each host and browser needs its own pairing.
5. To revoke access, choose **Remove** next to that device. Revocation blocks new requests and closes its open **Now playing** streams (a command already sent to the controller can still finish). A paired browser can also choose **Unpair** in Settings or on the guest remote. Revoking a browser doesn’t remove a manually installed trust profile.

| Role                     | Access                                                                                                                               | Duration            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| Owner                    | All PixLlama functions and device management on the server                                                                           | Local access        |
| Administrator (QR)       | Family permissions plus controller settings, software updates, automation, sign-in and device management                             | Up to 365 days      |
| Administrator (password) | Same administrator permissions                                                                                                       | 12 hours or 30 days |
| Family                   | Control lights, use Now playing, and edit the photo, layout, scenes, and playlists. No controller, device, or automation management. | Up to 180 days      |
| Guest                    | Power, brightness, and playing existing saved scenes, without the photo or editor                                                    | Up to 12 hours      |

Pairing is per browser. Clearing cookies, changing hostnames, or using private browsing can require a fresh pairing. Saved photos, scenes, playlists, and paths stay on the server. Browser-local favorites and the selected run in Now playing are stored per browser and address.

### Connection boundaries

- Remote browsers use HTTPS for the app, API, commands and LED stream. A single-use code travels in the QR link fragment, is stripped from the address bar and is redeemed by POST. Invitations expire on restart.
- Each session uses a random, host-only [Secure, HttpOnly, SameSite=Strict cookie](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). PixLlama saves token digests and device details in `devices.json` for QR pairings and `admin-login.json` for password sessions. The latter also holds a salted Argon2id password hash. Keep the data directory and backups private. Restoring a backup may restore old credentials.
- If you configure an HTTP controller address, the server communicates with WLED over **HTTP and WebSocket** on your network. PixLlama has no control over direct access to WLED—keep the controller isolated from untrusted clients and never port-forward either service. See [WLED’s remote access guidance](https://kno.wled.ge/advanced/access-over-internet/).
- The computer running PixLlama must stay awake. The listener accepts owner access on `localhost` and HTTPS sign-in and pairing on configured local network names from private IPv4 clients. A guest Wi-Fi network may isolate devices. Do not proxy untrusted requests onto the owner origin.
