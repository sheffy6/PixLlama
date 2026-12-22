PixLlama v0.1.2 adds **Settings → Network**.

- Copy the studio address or scan the QR code to open it on another device. Sign-in and pairing work as before.
- New local installs use HTTPS on 8443 and redirect HTTP visits on 8080. Existing installs keep their ports.
- Change local ports from the host and restart when ready. Managed servers can keep a second HTTPS port and additional hostnames for old bookmarks and automations.
- HTTP visits to the studio home page redirect to HTTPS. Use HTTPS links directly for invitations and automation.

Read the [network setup guide](https://github.com/sheffy6/PixLlama/blob/main/README.md#network-settings).
