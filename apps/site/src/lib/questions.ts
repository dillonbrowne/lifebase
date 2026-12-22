// The homepage, its Markdown copy and its structured data share these answers.
export const questions = [
  [
    'Is Lifebase for people or AI agents?',
    'Either or both. Use Studio yourself, connect agents over MCP and the API, or let both work from the same records with separate permissions.',
  ],
  [
    'Can I run Lifebase at home?',
    'Yes. Use Docker Compose on a Linux server or Docker Desktop. You manage updates, access and backups.',
  ],
  [
    'Can Lifebase import my notes?',
    'Import Markdown, a ZIP vault or a Notion Markdown export. CSV, vCard and iCalendar cover structured records.',
  ],
  [
    'Does Lifebase send my notes to an AI provider?',
    'Search runs locally by default. Remote embeddings and chat require a provider you configure.',
  ],
  [
    'Can Lifebase track what is in my storage boxes?',
    'Yes, with the Home inventory module. List what is in each box and nest boxes inside rooms or shelves. Coming in the next release: barcode scanning, lists made from a photo and printable QR labels.',
  ],
  [
    'Can Lifebase sync with Android?',
    'Yes. Connect calendars, tasks and contacts over CalDAV and CardDAV with a sync app such as DAVx⁵. You can also add the Exchange account to an Android app that supports ActiveSync. That route is a preview, and what syncs depends on the app.',
  ],
  [
    'Can Lifebase sync with my iPhone?',
    'Yes. Add one Exchange account to sync Notes, Reminders, Calendar and Contacts both ways. Add CalDAV for recurring events and alarms, or CardDAV for contact photos.',
  ],
  [
    'Can I use Lifebase at work?',
    'Yes. The AGPL allows commercial use and hosting. If you modify Lifebase, offer everyone using it over a network the corresponding source for your version at no charge.',
  ],
] as const
