# Playlist automation

Use Home Assistant, Node-RED or another local client to decide **when** to play. PixLlama stores the playlists and times each scene. WLED runs the effects and receives pixel colors for custom patterns. Nothing is added to WLED’s preset or playlist storage.

## Connect a client

1. Run the [HTTPS server](../README.md#use-a-phone-over-https) and save a playlist in PixLlama. An imported WLED playlist becomes available here after you save the copy.
2. As the owner or an administrator, open **Settings → Automation**. Copy the API URL. The client must trust the certificate for that address. Keep certificate verification on.
3. Choose **Create token** and save it in your automation system’s private credentials. PixLlama shows the token once and keeps only a digest. One token is active at a time. It remains valid until revoked. Revoke it separately when removing administrators or switching installations. Restoring a data backup can restore an older token digest.
4. Send a GET request with the header `Authorization: Bearer YOUR_TOKEN`. Use the exact URL from Settings, with no query parameters. Browser cookies won’t authorize requests. The API accepts local HTTPS clients without an Origin header.

Automation access is off by default. The token can read playlist names, IDs, and playback status, and start or stop playback. It cannot edit designs, download your photo, manage devices, or send arbitrary WLED commands. **Revoke token** blocks future requests and cancels future scenes of a run started by automation, leaving the current output in place (a write already sent to WLED may finish).

## Control playback

| Request to `/api/control`                    | Result                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| GET                                          | Lists saved playlists and shows PixLlama playback status without contacting WLED.                                   |
| POST `{"action":"start","name":"Winter"}`    | Starts a saved playlist with that exact, unique name. A calendar event title can supply the name.                   |
| POST `{"action":"start","id":"PLAYLIST_ID"}` | Starts by the stable ID from GET. This still works after a rename.                                                  |
| POST `{"action":"stop","runId":"RUN_ID"}`    | Stops just the run returned by Start. Recommended for scheduled stops.                                              |
| POST `{"action":"stop"}`                     | Stops the active automation. Use a run ID to guard against delayed requests. Manual runs stay under studio control. |

Send POST bodies as `application/json`. Every successful request includes playback status. Stop also returns `offConfirmed`; only `true` confirms that WLED reported the lights off. During playback, the response looks like:

```json
{
  "playing": {
    "id": "PLAYLIST_ID",
    "name": "Winter",
    "runId": "RUN_ID",
    "automated": true,
    "stopping": false,
    "scene": "Snow",
    "index": 0,
    "total": 3,
    "cycle": 1,
    "repeats": 0
  },
  "error": null,
  "playlists": [{ "id": "PLAYLIST_ID", "name": "Winter" }]
}
```

The scene index starts at zero. A repeat count of zero loops indefinitely. Retrying Start for the same active automated playlist preserves its position and run ID. An independent manual playlist is protected from automation starts and stops. Changing from one active automation to another requires an explicit Stop first. An ambiguous name returns HTTP 409. Missing playlists return 404. Inspect the error message before retrying.

If another run is active, a Stop with a mismatched `runId` returns HTTP 409 and leaves that run alone. If playback is already idle, Stop returns HTTP 200 with `playing: null` and `offConfirmed: false`, even for a previously valid run ID. It sends no command to WLED. Always check `offConfirmed` before reporting that the lights are off.

Stop cancels upcoming scenes and asks WLED to turn off after checking the last confirmed output. If PixLlama detects another app’s changes, it stops advancing and reports the conflict. WLED does not offer an atomic check and power change. Another app can still write between those operations. A controller failure can leave the lights on. Check **Now playing** or WLED if power-off was not confirmed.

When idle, `playing` is `null`. Idle does not guarantee darkness. A completed playlist leaves the last scene on, a manual command takes over, and restarting PixLlama ends its timer. Stop while idle sends no command. Use a **Loop** playlist for a timed show and keep an independent power-off action if you require lights out even after a server outage.

## While someone overrides a schedule

If a person switches playlists or applies a design during an automated run, `playing` retains the scheduled playlist ID and run ID with `paused: true` and `overridden: true`. This lets the original scheduled Stop reach the correct lights. The additional `manual` field describes the manual playlist, if any, and its `override` policy. A single effect or pattern has no manual playlist ID. Check `playing.overridden` before displaying the scheduled name as the current output.

- With the default `next` policy, the next Start received by PixLlama replaces the manual output. This includes a Start for the same playlist. Use the new run ID for that event’s Stop. Reading status alone never triggers a handoff.
- During a timed or indefinite hold, Start returns HTTP 409. A timed or user-requested resume restores the suspended run with its original ID and remaining scene time. A later edit to the saved playlist takes effect on the next fresh start.
- An explicit Stop for that schedule ends the hold and checks the current output before switching off, regardless of duration. A mismatched run ID cannot stop the replacement. A client that sends Stop followed by Start will still switch the lights off between those commands.

## Try one Home Assistant action

The [RESTful Command integration](https://www.home-assistant.io/integrations/rest_command/) can call PixLlama directly. Start with a manual test while the controller is free and other schedules are idle.

1. Add the API URL and the full authorization header value to Home Assistant’s [secrets.yaml](https://www.home-assistant.io/docs/configuration/secrets/). Replace both placeholders and keep this file private.

   ```yaml
   pixllama_url: 'https://your-studio.local:8443/api/control'
   pixllama_authorization: 'Bearer YOUR_TOKEN'
   ```

2. Copy [pixllama-commands.yaml](pixllama-commands.yaml) next to `configuration.yaml`. Add `rest_command: !include pixllama-commands.yaml` or merge the entries into your existing `rest_command` section. Check configuration and restart Home Assistant when convenient.
3. Call `rest_command.pixllama_status` first. Check for a 200 response and the saved playlist. If certificate validation fails, resolve trust on the client before continuing.
4. For a live trial, copy [the manual script](pixllama-trial.yaml) into a new script’s YAML editor. Replace `Winter` with the exact name of a looping PixLlama playlist. **Running the script changes your lights.** It checks for idle playback, plays for 15 seconds, and stops using the returned run ID. Keep Home Assistant running throughout the delay. If interrupted, use **Stop & turn off** in PixLlama.

### Calendar pilot tips

1. Send one matching event title as `playlist_name` to `rest_command.pixllama_start`, keeping other triggers and titles unchanged. Route that title to only one playback system.
2. Save `playing.runId` from the successful Start response with the event occurrence.
3. At shutdown, pass that stored ID as `run_id` to `rest_command.pixllama_stop`. Never substitute a fresh ID from a status poll if the original is missing.
4. Check `offConfirmed`, handle timeouts, and keep any independent power-off fallback you rely on.
5. To roll back, restore the title’s original action and revoke the token when it’s no longer needed.
