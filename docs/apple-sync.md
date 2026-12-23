# Direct iPhone sync and mobile access

Connect your iPhone directly to Lifebase. Select the Lifebase account when creating items you want to sync. Existing iCloud items stay in iCloud.

## One iPhone account (Exchange ActiveSync)

Use one password for Notes, Reminders (Tasks), Calendar and Contacts, or select just a subset. You can also add a separate CalDAV or CardDAV password to the same device. Avoid enabling the same collection twice if you do not want duplicate entries on the phone.

1. Set `LIFEBASE_URL` to the externally reachable HTTPS origin on port 443. Route `OPTIONS` and `POST` on `/Microsoft-Server-ActiveSync` and `/autodiscover/autodiscover.xml` to any API replica. Preserve query strings, Basic authorization, XML and binary WBXML bodies. Keep query strings and authorization headers out of proxy logs. For clients that look up `autodiscover.<server hostname>`, point that DNS name at the same gateway, cover it with a trusted certificate and forward the discovery path. No MX record or mailbox is required.
2. Within ten minutes of signing in to Studio, open **Settings → Device sync → Service → One iPhone account**. Choose read, edit or edit with trash access per service. Off is the default. Calendar and Contacts require their respective modules. **Check server setup** tests the configured host and discovery routes from this browser; run it in Safari on the phone to check that network.
3. Name your phone, optionally set an expiry and choose **Create iPhone account**. Save the generated email-style username and app password. Choose one setup path:
   - **QR and profile:** From Studio on HTTPS, choose **Pair with QR code**. Scan within two minutes, sign in as the same user in the same workspace and finish pairing. This rotates the password. Copy the new password, download the password-free Apple profile, review and install it in Settings and enter the password when prompted. If already on the phone, download the profile directly.
   - **Automatic discovery:** In **Settings → Apps → Mail → Mail Accounts → Add Account → Microsoft Exchange**, enter the generated address and use the app password when prompted. If iOS redirects to a Microsoft sign-in, use manual setup instead.
   - **Manual:** Choose **Configure Manually**, enter the displayed hostname, leave Domain blank, use the generated address for both Email and Username, and enable SSL. Enable only the services you selected in Studio. Keep Mail off.

The server implements a polling subset of ActiveSync 14.0/14.1. It handles text notes, simple contacts, task completion and due dates, and individual calendar events. HTML note input becomes plain text. Use Studio for rich documents and standalone DAV for contact photos, recurrence and alarms. There is no mail delivery, device management or remote wipe. The phone checks for changes on its own schedule; there is no instant push.

The password is scoped to one connection. Every request checks live workspace, record and field access. If a selected collection becomes inaccessible, the connection fails closed. The server stores cursor versions and retry receipts in PostgreSQL. It serializes requests for that connection across pods and re-reads records on retries. Revoking the connection removes its cursors. A stale edit returns a conflict; refresh the account before editing again.

## Custom sync folders (preview)

Use **Quick setup** for the four standard collections. To choose your own objects, open **Settings → Device sync → One iPhone account → Custom setup**. For an existing Exchange account, expand the device and select **Manage collections**. Sign in again if it has been more than ten minutes.

1. Choose **Add collection**, select an object and choose **Expose as**. Name the folder as you want it to appear on the phone. Lifebase suggests compatible fields; verify them before saving. A blank description excludes the body.
2. Choose all accessible records, matching filters, or a saved view. Filters must all match. A view uses its filters, not its sort order, layout or visible columns. If its filters change or the view disappears, review the selection and save again. Formula, rollup, file, photo and relation filters are unavailable.
3. Leave the folder read-only at first. **Preview** checks membership and shows up to three titles. Skipped records include filtered items and events with missing or invalid dates. Choose **Use collection**. Repeat for more folders.
4. Create the account or choose **Save collections**. Refresh the account on the phone and turn on newly selected services in iOS. You can rename, pause or remove a folder without changing the password. To switch the source object or destination, remove the old folder and add another. Keep at least one folder, or revoke the connection.

| Expose as | Example | What to map |
|---|---|---|
| Calendar | Trips → Travel | Departure date, optional return date, times, time zone and destination. Without a start time the event is all day. The end of an all-day event is exclusive. |
| Contacts | Customers → Clients | Record title or display name, optional first and last names, email, phone, company, job title and birthday. |
| Reminders | Shopping → Groceries | Title, optional deadline and priority. For editing, choose a checkbox or the completed and reopened values of a status or select field. Completing an item changes that field. Other open states survive unrelated edits. |
| Notes | Recipes → Kitchen | Title and optional text field or record body. Add selected fields or a link to the original for a read-only summary. A phone cannot replace a rich document. |

**One record, several uses.** Show Trips as events by departure date and as notes with instructions. Both folders refer to the same records. Use one writable Exchange folder per object on a device. **Create**, **Edit** and **Move to trash** are separate grants. Creation requires compatible required fields and a record that matches the folder. Deleting in a trash-enabled folder moves the original to Lifebase trash across all representations. Leaving a filter, pausing or removing a mapping only withdraws the representation.

**Privacy and repair.** Custom folders require export, schema and full field read access. Collections with financial features are excluded, including copies. Field replacement, incompatible schema changes or permission loss can stop sync. Check **Manage collections**, correct or remove the affected mapping and save. Field changes can require the client to refresh that folder. Revocation blocks future requests but cannot erase an offline copy.

**Client support.** Up to 32 folders are supported per connection. Additional calendars, contact lists, reminder lists and notes folders are a preview pending physical iPhone validation. Native apps may hide secondary folders or allow local edits to a read-only folder that the server rejects. Test with disposable records first. If a folder is missing, try a separate read-only connection under **Connection type** with one custom folder selected. Avoid connecting the same records twice.

## Separate service passwords

1. Set `LIFEBASE_URL` to the public HTTPS origin. Preserve `Authorization`, DAV methods, `Depth`, conditional headers and request bodies across the proxy. Forward `/.well-known/caldav`, `/.well-known/carddav`, `/dav/` and `/calendar/`. Keep subscription URLs and credentials out of access logs.
2. Sign in to Studio using your usual method, including a passkey, email or SSO. Open **Settings → Device sync** within ten minutes. Choose a service and collection. Select a new or existing device, name the connection and optionally set an expiry. Start read-only. Grant edits and moving to trash separately.
3. Choose **Create app password**. Copy the generated username and app password now. Each belongs to one connection. Lifebase keeps only a digest. For another device, issue another connection. To transfer the new password to a phone, select **Pair with QR code**, scan within two minutes, sign in to the same workspace as the same user and tap **Finish pairing**. This replaces the first password immediately. Codes work once.
4. On iPhone or iPad go to **Settings → Apps → Calendar, Contacts or Reminders → Accounts → Add Account → Other**. Choose CalDAV for calendar or reminder lists, CardDAV for contacts. Use the HTTPS host and generated credentials. If asked for a path, use `/dav/`. Turn on the relevant app, then select the new account when creating an item.
5. Alternatively, on HTTPS expand a connected device and choose **Apple profile without passwords**. Review the host and accounts in Settings before installation. Enter each app password when prompted. The configuration file contains usernames, not passwords. It includes active DAV and Exchange connections, excluding IMAP and subscription links.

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

Create a **Notes · IMAP preview** connection or a **Notes · capture only** connection. Use the displayed incoming server, port, SSL, username and app password. Enable Notes only. Lifebase provides no SMTP service. If the client requires outgoing mail validation, use Studio on your iPhone instead. Never send a Lifebase credential to a different server.

Test on disposable notes first. The gateway converts text and HTML note messages to text. It rejects attachments, rich-document changes and stale replacements. Two-way edits require the client to retain the note UUID and `X-Lifebase-Version` header. Capture accepts new notes and lists no existing records. The independent TLS client suite covers discovery, message identity, replacement, deduplication, expunge and live access changes. Native Apple setup and edit behavior still need device validation.

## Studio on a phone

Open the production HTTPS site in Safari, choose **Share → Add to Home Screen**, then launch it once online. Quick capture supports camera files and voice memos on browsers with media permission and file access. Stop the recording to attach it; it stops automatically after three minutes.

**Settings → Offline** saves selected titles and text on this browser under a separate passphrase of at least 12 characters. Financial collections and partially visible objects are excluded. The service worker caches public application assets only. The encrypted browser copy persists across sign-outs and can be unlocked offline. A server cannot recall an exported copy. Use **Clear offline copy** before handing over the device; clearing site data also destroys unsynced edits. There is no passphrase recovery.

Queue edits to plain text offline. After reconnecting, unlock under the original account and workspace and select **Sync edit**. Changes to different fields merge. If the same field changed, compare both versions, edit your draft, then choose **Queue reviewed edit** and sync again. Missing, inaccessible or rich records are not overwritten. Clear and reselect collections to refresh the saved snapshot after syncing drafts.

For notifications, generate a VAPID key pair once (`pnpm exec web-push generate-vapid-keys`) and set `LIFEBASE_PUSH_PUBLIC`, `LIFEBASE_PUSH_PRIVATE` and `LIFEBASE_PUSH_SUBJECT=mailto:admin@example.org` on the server. Restart and opt in from **Device sync → Reminder notifications** in the installed app. Push sends an empty payload; the browser displays a generic reminder. The worker checks every minute, retries transient delivery failures within the hour and removes expired endpoints. Recent native personal reminder sync suppresses duplicates unless you opt in to both.

## Shortcuts and Siri

**Settings → API → Apple Shortcuts & Siri** shows the endpoint, request fields and instructions for each available workflow. Choose **Use these permissions**, review the REST-only grant and issue a separate expiring key for each shortcut. In Shortcuts use **Get Contents of URL** with `Authorization: Bearer <API key>` and POST. Use JSON except for multipart uploads. Replace examples with variables, name the shortcut and ask Siri to run it. Remove keys before sharing shortcut definitions.

Recipes cover notes, tasks, dictation, Safari, files, daily journals, search, Ask Lifebase, habit check-ins and draft expenses. Habits and Finance appear when enabled. A draft expense key cannot post a transaction. Ask uses the configured AI provider and the key's authorized notes. Revoke these API keys under **API**, separately from device passwords.

## Check a deployment

Check the last success and failure code under **Connected devices**. A 401 usually calls for checking the username, password, expiry or suspension. Check current access and workspace policy for a 403. For 409/412 refresh the client, inspect the current record and check mappings before retrying. The **Device sync** Grafana dashboard shows operation rates, direction, outcomes, latency, conflicts and failed logins. Alloy accepts the standard OTLP configuration. Keep client traces and proxy logs free of passwords, pairing codes, subscription paths and note contents.

For a native smoke test, use a disposable list, folder and contact. Test discovery, edits from both ends, a timed reminder across a daylight-saving change, offline replay, completion, trash/restore, rotation and revocation. For Notes, verify account setup, mailbox discovery, stable identity after an edit and refusal of unsupported attachments before using real data.
