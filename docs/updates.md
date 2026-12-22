# Software updates

PixLlama starts at `v0.1.0`. While we're working toward 1.0, publish the next regular releases as `v0.1.1`, `v0.1.2` and so on. The stable channel carries these numbered releases. Builds with an `-unstable.N` suffix are previews and require a separate opt-in.

Open **Settings → Software updates** on the host or in an administrator browser. Family, guests and automation tokens cannot change software. An update affects the whole studio.

| Automatic updates | Include unstable builds | What happens                                                                 |
| ----------------- | ----------------------- | ---------------------------------------------------------------------------- |
| Off               | Off                     | Check for stable releases and choose when to install. This is the default.   |
| Off               | On                      | See stable releases and newer tested previews. Choose when to install.       |
| On                | Off                     | Check now and every six hours. Install eligible stable releases when idle.   |
| On                | On                      | Automatically install the newest eligible stable or preview build when idle. |

**Check for updates** queries public GitHub releases. Expand the notes to review a release. Switching channels refreshes the list immediately. Turning off previews keeps your current version until a newer stable release is available. A downgrade requires an explicit restore.

PixLlama waits for active PixLlama playlists and writes to finish. You can cancel a queued change, which also turns off automatic installation if it scheduled the change. A continuously looping playlist can delay installation indefinitely. The studio briefly goes offline while restarting. Reload your browser to use the new UI. The updater sends no light commands.

## One-time setup

Start with a trusted stable [release](https://github.com/sheffy6/PixLlama/releases/latest) of the source. Use a security-patched Node.js 26 and a recent [GitHub CLI](https://cli.github.com/) with `gh attestation verify`, including source digest, source ref and hosted runner checks. The CLI can verify the public release bundle without an account token. Keep both tools patched separately.

1. Back up your studio and keep its data directory and TLS settings. Stop the old process before launching the new one.
2. In the stable source checkout run `npm ci --ignore-scripts`, `npm audit` and `npm run build`. Follow the [HTTPS guide](../README.md#use-a-phone-over-https).
3. Run `npm start` as an unprivileged service account. For a service manager the equivalent command is `node updates/manager.mjs` from the checkout. Keep this initial directory in place. Point `STUDIO_DATA_DIR` at your existing, private production data directory. Make sure the service has a writable private home directory and the GitHub CLI on its PATH.
4. Check the version and both switches. Existing installs that run `server.mjs` directly need this one-time change to the launcher. Development mode stays outside the update system.

The launcher runs the application as a child under the same account. It downloads application files into the private data directory, never runs install hooks, and does not need root, a GitHub runner, SSH or an inbound webhook. The trusted launcher remains at the original installation path. To update the launcher itself, use a reviewed source release and retain the existing data directory. Run only one launcher per studio.

## Verification and recovery

The updater checks the SHA-256 digest, verifies the [GitHub attestation](https://docs.github.com/en/actions/concepts/security/artifact-attestations) against the repository ID, hosted runner, exact workflow on main and tag commit, and checks the signed version and build number. It queries the Node release index for missed security releases and sends the public production dependency names and versions to npm for an advisory check. The studio never uploads project or pairing data. A failed signature, missing verifier, unexpected file path, advisory or unavailable security check blocks installation. New vulnerabilities may still be discovered after publication. Keep the server OS and runtime patched.

Before a switch the launcher saves the current studio, device records, automation credentials and controller settings privately in `updates/before-update.json` under the data directory. Treat this file as sensitive. It checks HTTPS, the frontend files, local session and project while writes are blocked. Failed startup or interruption during the trial restores that snapshot and the last working application. Automatic updates turn off after a failed installation. A failed download leaves the running app alone.

Launchers installed from v0.1.1 or later include `admin-login.json` in the private snapshot. The v0.1.0 launcher leaves that file in place. Include the entire data directory in your own backups.

**Restore previous version** becomes available after a successful managed update. It switches the application back, keeps current data including subsequent edits, and disables automatic updates. A return to v0.1.0 requires a QR pairing or local owner access because that version has no password sign-in. The restored installation skips that build until a newer one is published. Keep independent backups for hardware failures and older versions. The first managed install has no previous managed version.

## Publishing

- On each pull request the required **PixLlama tests** job includes dependency review, a lockfile audit, server and browser tests, runtime checks and package validation. A pull request cannot publish a release.
- Pushes to protected `main` produce GitHub prereleases named `vX.Y.Z-unstable.N`, where N is the CI run number. They include only the packaged application and a verification bundle.
- For each subsequent stable release, run `npm version patch --no-git-tag-version` to update the package version and lockfile. Update `RELEASE.md` and merge through the normal checks. From **Actions → CI → Run workflow** select `main` and enable **Publish the version in package.json as a stable release**. A normal manual test run leaves publishing off. Use a new version for each stable release. Preserve the workflow name, file path, release titles and run sequence.
- The signing job checks the current main commit and both CodeQL analyses before signing on GitHub-hosted infrastructure. It never executes code from the downloaded package. The release is associated with the checked commit and includes `pixllama.json.gz` and `pixllama.sigstore.json`. A signature verifies provenance. It cannot guarantee that a release has no bugs.
