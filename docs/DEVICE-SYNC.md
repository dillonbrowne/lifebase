# CalDAV, CardDAV and calendar links

Connect calendar and contact clients. For iPhone setup start with [direct iPhone sync](apple-sync.md).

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
