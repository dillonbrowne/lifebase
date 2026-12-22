# CalDAV, CardDAV and calendar links

Connect calendar and contact clients. For iPhone setup start with [direct iPhone sync](apple-sync.md). For Android, see [below](#android).

For [custom folders](apple-sync.md#custom-sync-folders-preview), choose one read-only collection in Custom setup. **Connection type** offers CalDAV for events or reminders, CardDAV for contacts, a calendar subscription for events, or IMAP for notes if the gateway is enabled. Each gets its own credential or subscription URL. Custom exports include only selected fields and omit original DAV attachments, alarms and recurrence. For two-way custom editing use Exchange. Existing standalone accounts keep their original capabilities and paths.

## Connect a device

**Settings → Device sync** issues a separate collection-bound username and app password for each CalDAV or CardDAV device. Use the public HTTPS server URL, forward `/.well-known/caldav`, `/.well-known/carddav`, `/dav/` and `/calendar/`, and allow `OPTIONS`, `PROPFIND`, `REPORT`, `GET`, `HEAD`, `PUT` and `DELETE`. Enable writes only when needed. On iPhone use **Settings → Apps → Calendar or Contacts → Accounts → Add Account → Other**. Full collection export and unrestricted property visibility are required, and photos require file access. Download ICS or VCF in the same panel. Import through **Import & export**.

## Share a read-only calendar

For read-only sharing, create a **Subscription link** and open **Subscribe in Calendar**, or paste the HTTPS link into **Add Subscribed Calendar**. Anyone with the URL can see event titles, times and locations for non-private events you manage. Notes, attendees, attachments and alarms are excluded. Revoke the link in Device sync to stop future downloads; subscribers control their cached copies.

## Protocol support

### Calendar data

CalDAV `calendar-query` and `calendar-multiget` reports support `calendar-data` component and property selection, `novalue`, `expand` and `limit-recurrence-set` for events. Expansion uses an inclusive UTC start and exclusive UTC end. GET, ETag and content length refer to the full resource, even when a report returns just selected fields or occurrences.

### Filters and alarms

`calendar-query` supports nested component filters, including `VALARM` under `VEVENT`. Alarm time ranges check absolute triggers, offsets from the event start or end, and repeats. Use `is-not-defined` inside an alarm component filter to find events without alarms. Conditions inside a single alarm filter must match the same alarm.

### Free and busy time

Use `REPORT` with `Depth: 1` and `free-busy-query` on a calendar collection to retrieve availability. The response contains a single `VFREEBUSY` with UTC intervals from events the device can read. Tentative time is marked separately; transparent and cancelled events are skipped. No event titles, identifiers or attendees are returned. As specified by CalDAV, omitting `Depth` selects only the collection itself and returns no busy intervals.

## Android

There are two ways to connect. Avoid adding the same collection through both, or it will appear twice.

### CalDAV and CardDAV

1. In Studio, open **Settings → Device sync** and create an app password for each collection you want: CalDAV for a calendar or task list, CardDAV for contacts.
2. Install a sync app that supports CalDAV and CardDAV, such as [DAVx⁵](https://www.davx5.com/). For tasks, also install a compatible task app such as Tasks.org.
3. Add an account with your server's HTTPS URL and the generated username and password. If the app asks for a path, use `/dav/`. Each password covers one collection, so add an account for each.
4. Turn on the collections you want and run a sync.

### Exchange ActiveSync (preview)

Lifebase's Exchange server isn't limited to iPhone, but it hasn't been verified on Android devices. Try it with a few disposable records first.

1. Follow steps 1–3 of the [Exchange setup](apple-sync.md#one-iphone-account-exchange-activesync). Studio calls it **One iPhone account**. The same address and password can be used on Android. Skip the QR code and Apple profile.
2. In an app that supports Exchange ActiveSync, such as Gmail or Samsung Email, add an **Exchange** account. Enter the generated address and app password. If the app asks for a server, use your Lifebase hostname with SSL and leave the domain blank.
3. Turn on calendar, contacts and tasks if the app offers them. Turn mail off.

Know before you start:

- What syncs depends on the app. Many Android apps don't sync Exchange notes. Outlook for Android isn't a supported route.
- The server speaks ActiveSync 14.0 and 14.1. An app that requires 16.1, or that insists on a mail folder, won't connect.
- There is no push. Set the app to check on a schedule or sync by hand.

If you try it, please [tell us](../SUPPORT.md) the phone, Android version and app, and what did or didn't sync. Leave out your server address and password.
