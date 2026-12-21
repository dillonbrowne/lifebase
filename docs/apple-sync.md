# Apple devices and mobile access

Use a **Lifebase account** in Calendar, Contacts or Reminders to work with a collection hosted by Lifebase. Adding this account leaves existing iCloud data where it is. To bring an existing iCloud list or folder into Lifebase, use the optional [Mac Bridge](#mac-bridge) instead. Avoid connecting the same list through both paths.

## Connect a device

1. Set `LIFEBASE_URL` to the public HTTPS origin. Preserve `Authorization`, DAV methods, `Depth`, conditional headers and request bodies across the proxy. Forward `/.well-known/caldav`, `/.well-known/carddav`, `/dav/` and `/calendar/`. Keep subscription URLs and credentials out of access logs.
2. Sign in to Studio using your usual method, including a passkey, email or SSO. Open **Settings → Device sync** within ten minutes. Choose a service and collection. Select a new or existing device, name the connection and optionally set an expiry. Start read-only. Grant edits and moving to trash separately.
3. Choose **Create app password**. Copy the generated username and app password now. Each belongs to one connection. Lifebase keeps only a digest. For another device, issue another connection. To transfer the new password to a phone, select **Pair with QR code**, scan within two minutes, sign in to the same workspace as the same user and tap **Finish pairing**. This replaces the first password immediately. Codes work once.
4. On iPhone or iPad go to **Settings → Apps → Calendar, Contacts or Reminders → Accounts → Add Account → Other**. Choose CalDAV for calendar or reminder lists, CardDAV for contacts. Use the HTTPS host and generated credentials. If asked for a path, use `/dav/`. On Mac use **System Settings → Internet Accounts → Add Other Account**. Turn on the relevant app, then select the new account when creating an item.
5. Alternatively, on HTTPS expand a connected device and choose **Apple profile without passwords**. Review the host and accounts in Settings before installation. Enter each app password when prompted. The configuration file contains usernames, not passwords. Only active DAV connections are included.

Device labels group connections for management; they do not bind passwords to hardware. Signing out leaves synchronization active. Pause, rotate, reduce to read-only or revoke an individual connection, or suspend or revoke the whole device. A workspace administrator can disable synchronization. Current membership and permissions apply on every request. Connections need export, schema and full property read access; contacts also need file read access. Cached copies remain on clients after revocation. Account recovery suspends connections for review and removes push subscriptions. Database restore clears device grants; reconnect after recovery.

## Reminders

- **Reminders · Tasks** exposes a CalDAV `VTODO` list. Choose an enabled object with a checkbox or a status/select property and map completion. Optionally map date, time, time zone and priority. With hierarchy enabled, enter an exact folder path to share just that folder. Use a separate connection for each list.
- Existing date-only schemas stay intact. Lifebase retains client time information and alarms in the DAV resource. New default task objects include time and time zone. Replacing a mapped property requires a new connection. Use Studio to edit rich bodies.
- For the standard task repeat mapping Lifebase generates the next daily, weekly or monthly task on completion. The client sees one occurrence. More complex recurrence rules are rejected. Restore a trashed task in Studio to bring back its DAV identity and alarms.
- **Personal record reminders** exposes your outstanding notices for an object. Only titles, links and alarm details are shared. With edits enabled, completing or removing a reminder dismisses that occurrence without deleting the record. Use Studio to schedule it.

## Notes over IMAP (preview)

Off by default. The listener serves a single `Notes` mailbox over implicit TLS 1.2 or later. It requires a valid certificate for the public host. Set `LIFEBASE_IMAP_CERT` and `LIFEBASE_IMAP_KEY` in `.env` to absolute paths to the PEM certificate chain and key, readable by the container's `node` user. Keep the key private. From a source checkout:

```sh
docker compose -f compose.yaml -f deploy/notes.compose.yaml up -d
```

For image-only Compose, use the adjacent `notes.compose.yaml` override. Route TCP 993 directly or through a TLS passthrough proxy. Restart after certificate renewal. Outside Docker set the same PEM paths plus `LIFEBASE_IMAP_PORT=993`; `LIFEBASE_IMAP_HOST` defaults to loopback. To disable, remove the override or unset the port and recreate the service.

Create a **Notes · IMAP preview** connection or a **Notes · capture only** connection. Use the displayed incoming server, port, SSL, username and app password. Enable Notes only. Lifebase provides no SMTP service. If the client requires outgoing mail validation, use Studio or the Mac Bridge instead. Never send a Lifebase credential to a different server.

Test on disposable notes first. The gateway converts text and HTML note messages to text. It rejects attachments, rich-document changes and stale replacements. Two-way edits require the client to retain the note UUID and `X-Lifebase-Version` header. Capture accepts new notes and lists no existing records. The independent TLS client suite covers discovery, message identity, replacement, deduplication, expunge and live access changes. Native Apple setup and edit behavior still need device validation.

## Studio on a phone

Open the production HTTPS site in Safari, choose **Share → Add to Home Screen**, then launch it once online. Quick capture supports camera files and voice memos on browsers with media permission and file access. Stop the recording to attach it; it stops automatically after three minutes.

**Settings → Offline** saves selected titles and text on this browser under a separate passphrase of at least 12 characters. Financial collections and partially visible objects are excluded. The service worker caches public application assets only. The encrypted browser copy persists across sign-outs and can be unlocked offline. A server cannot recall an exported copy. Use **Clear offline copy** before handing over the device; clearing site data also destroys unsynced edits. There is no passphrase recovery.

Queue edits to plain text offline. After reconnecting, unlock under the original account and workspace and select **Sync edit**. Changes to different fields merge. If the same field changed, compare both versions, edit your draft, then choose **Queue reviewed edit** and sync again. Missing, inaccessible or rich records are not overwritten. Clear and reselect collections to refresh the saved snapshot after syncing drafts.

For notifications, generate a VAPID key pair once (`pnpm exec web-push generate-vapid-keys`) and set `LIFEBASE_PUSH_PUBLIC`, `LIFEBASE_PUSH_PRIVATE` and `LIFEBASE_PUSH_SUBJECT=mailto:admin@example.org` on the server. Restart and opt in from **Device sync → Reminder notifications** in the installed app. Push sends an empty payload; the browser displays a generic reminder. The worker checks every minute, retries transient delivery failures within the hour and removes expired endpoints. Recent native personal reminder sync suppresses duplicates unless you opt in to both.

## Shortcuts and Siri

**Settings → API → Apple Shortcuts & Siri** shows the endpoint, request fields and instructions for each available workflow. Choose **Use these permissions**, review the REST-only grant and issue a separate expiring key for each shortcut. In Shortcuts use **Get Contents of URL** with `Authorization: Bearer <API key>` and POST. Use JSON except for multipart uploads. Replace examples with variables, name the shortcut and ask Siri to run it. Remove keys before sharing shortcut definitions.

Recipes cover notes, tasks, dictation, Safari, files, daily journals, search, Ask Lifebase, habit check-ins and draft expenses. Habits and Finance appear when installed. A draft expense key cannot post a transaction. Ask uses the configured AI provider and the key's authorized notes. Revoke these API keys under **API**, separately from device passwords.

## Mac Bridge

On macOS 14 or newer with Xcode and Swift 6, run:

```sh
swift test --package-path apps/mac-bridge
sh apps/mac-bridge/build.sh
open "apps/mac-bridge/.build/Lifebase Bridge.app"
```

This locally built, ad-hoc signed menu bar app runs on demand. Give it an HTTPS origin and a dedicated REST-only API key with `schema.read`, `records.read`, `records.create` and `records.update` on just `tasks` or `notes`. Use full visibility of the source object's fields and enable hierarchy. The key can access the permitted collection; the bridge filters by destination folder locally. Use a dedicated workspace if stronger isolation is needed. The app stores the key in this Mac's Keychain.

Choose **Reminder lists** (EventKit) or **Notes folders** (Automation), grant the macOS permission and choose a specific source. Check the displayed `Apple/…` destination. Click **Sync now**. Reminder import is the default; explicitly enable writes to mirror plain Lifebase tasks in that folder back to the selected list. The bridge uses standard task field names. On date-only schemas the Apple-side time stays local. Notes imports unlocked plain text only; original formatting, locked notes and attachments stay in Notes. No deletions propagate.

Concurrent edits, missing destinations and changed rich documents need review. Keep `~/Library/Application Support/LifebaseBridge/` with this Mac: it stores hashed source identities, fingerprints, record IDs and versions. A populated destination without a matching state file stops synchronization. **Forget key** removes the local credential; revoke it on the server as well. Physical iCloud and permission-prompt testing requires a Mac signed in to the intended Apple account.

## Check a deployment

Check the last success and failure code under **Connected devices**. A 401 usually calls for checking the username, password, expiry or suspension. Check current access and workspace policy for a 403. For 409/412 refresh the client, inspect the current record and check mappings before retrying. The **Device sync** Grafana dashboard shows operation rates, direction, outcomes, latency, conflicts and failed logins. Alloy accepts the standard OTLP configuration. Keep client traces and proxy logs free of passwords, pairing codes, subscription paths and note contents.

For a native smoke test, use a disposable list, folder and contact. Test discovery, edits from both ends, a timed reminder across a daylight-saving change, offline replay, completion, trash/restore, rotation and revocation. For Notes, verify account setup, mailbox discovery, stable identity after an edit and refusal of unsupported attachments before using real data.
