import { doc } from './product'
// The README lists the same groups and features. tests/site.test.ts keeps them in step.
export const features = [
  {
    name: 'AI search with pgvector',
    id: 'ai',
    guide: 'ai',
    summary: 'Find anything by what it means, on your own server.',
    items: [
      [
        'Search by meaning',
        'A bundled model and pgvector find the right page even when no words match. It runs on your server with no API key.',
      ],
      [
        'Hybrid ranking',
        'Combines meaning, full text and close spelling with tags and property filters.',
      ],
      [
        'One database',
        'Vectors sit beside your records in PostgreSQL, with an HNSW index and no separate vector service.',
      ],
      [
        'Always current',
        'Changes are indexed in the background. Switch models and the index rebuilds while text search keeps working.',
      ],
      ['Ask AI', 'Get matching excerpts locally, or connect a chat model for written answers.'],
      [
        'Photo to inventory',
        'Photograph an open box and review a list of what is inside before saving. Use your chat model or a separate one for photos.',
      ],
      [
        'Your choice of model',
        'OpenRouter, OpenAI, Ollama or a compatible service, chosen separately for search, chat and photos.',
      ],
      ['Financial privacy', 'Finance records are not sent to outside AI providers unless you opt in.'],
    ],
  },
  {
    name: 'Memory for AI agents',
    id: 'agents',
    guide: 'permissions',
    summary: 'Let agents use the same second brain, or give them one of their own.',
    items: [
      [
        'MCP server',
        'AI assistants can search, read, create and update records over OAuth or an API key.',
      ],
      [
        'Structured memory',
        'Agents save typed, linked records instead of loose text, and can define new collections if you allow it.',
      ],
      ['Access for each agent', 'Limit an agent by collection, field, action, expiry and usage.'],
      [
        'Service accounts',
        'Give an agent its own identity, so it can work without a person signing in.',
      ],
      [
        'Supervised agents',
        'Run by hand, daily or weekly with limited access. Approve each proposed change.',
      ],
      ['Audit trail', 'See which operations an agent ran and which calls were refused.'],
      [
        'Code Mode',
        'An optional sandbox with no network lets an assistant run code against permitted data.',
      ],
      [
        'Codex for coding agents',
        'Serve approved coding standards by repository, language, framework and file.',
      ],
    ],
  },
  {
    name: 'One account for your phone with Exchange ActiveSync',
    id: 'activesync',
    guide: 'iphone',
    summary:
      'Sync the apps already on your phone with your server through a single account. Android support is a preview.',
    items: [
      [
        'One account, four apps',
        'Add Lifebase as an Exchange account on iPhone and use Notes, Reminders, Calendar and Contacts.',
      ],
      [
        'Android over Exchange (preview)',
        'Use the same account in an Android app that supports Exchange ActiveSync, such as Gmail or Samsung Email. Which data syncs depends on the app, and many don’t sync notes.',
      ],
      [
        'Two-way sync',
        'Create, edit, complete and delete on the phone or in Studio. The other side updates on its next sync.',
      ],
      [
        'Nothing extra to install',
        'Uses the Exchange support built into iOS and many Android phones. You need no Microsoft account, mailbox or mail server.',
      ],
      ['Access for each app', 'Set each app to off, read only, edit, or edit and move to trash.'],
      [
        'Custom sync folders (preview)',
        'Choose objects, fields and filters for each calendar, contact list, reminder list or notes folder. Start read-only and preview matching records.',
      ],
      [
        'Quick setup',
        'Pair with a QR code, install an Apple profile, use automatic discovery or enter the details yourself.',
      ],
      [
        'Safe edits',
        'An outdated phone edit is reported as a conflict instead of overwriting newer work. Retries don’t create duplicates.',
      ],
      [
        'Revocable password',
        'The account has its own app password. Set an expiry, pause it or revoke it without touching your sign-in.',
      ],
    ],
  },
  {
    name: 'Personal CRM',
    id: 'crm',
    guide: 'modules',
    summary: 'Keep track of the people in your life and what you know about them.',
    items: [
      [
        'Rich contacts',
        'Photos, multiple emails, phones and addresses, birthday, job title, company and website.',
      ],
      [
        'Staying in touch',
        'Record when you last spoke and set a follow-up date. Home lists follow-ups due in the next 30 days.',
      ],
      [
        'Connected people',
        'Link people to organizations, meetings, trips, projects and books they recommended.',
      ],
      [
        'Notes on everyone',
        'Every person is also a full document with attachments, comments and history.',
      ],
      [
        'Personal reminders',
        'Set one-time or recurring reminders on any person or record. Snooze or dismiss them.',
      ],
      ['Custom relationships', 'Add your own fields and named relationships with start and end dates.'],
      [
        'Contacts on your phone',
        'Sync over CardDAV, including photos, or import and export vCard files.',
      ],
    ],
  },
  {
    name: 'Phone, calendar and contact sync',
    id: 'sync',
    guide: 'iphone',
    summary:
      'Open standards for every other device, and for recurring events, alarms and contact photos.',
    items: [
      ['CalDAV calendars', 'Two-way events with recurrence, alarms, time zones and free/busy.'],
      [
        'CalDAV reminders',
        'Share tasks as reminder lists with due dates, times, priority and completion. One list can cover a single folder.',
      ],
      ['CardDAV contacts', 'Two-way contacts with photos, labeled numbers and addresses.'],
      ['IMAP Notes (preview)', 'Plain-text notes over an encrypted connection, or capture only.'],
      ['Calendar subscriptions', 'A private link to a read-only calendar that you can revoke.'],
      ['Calendar and contact feeds', 'Pull in outside ICS and vCard feeds every 30 minutes.'],
      ['iPhone setup', 'QR pairing, Apple profiles without passwords and automatic discovery.'],
      [
        'Android with CalDAV and CardDAV',
        'Use CalDAV and CardDAV through a sync app such as DAVx⁵ for calendars, tasks and contacts.',
      ],
      [
        'Siri and Shortcuts',
        'Recipes to capture and dictate notes, add tasks, save web pages, upload files, search, ask, check in habits and draft expenses.',
      ],
      [
        'Device control',
        'A separate password per connection. Make it read-only, set an expiry, pause, rotate or revoke it.',
      ],
      ['Home Screen app', 'Install Studio on your phone, with push reminders.'],
      [
        'Encrypted offline copy',
        'Save chosen collections in the browser under a passphrase, edit offline and sync later.',
      ],
    ],
  },
  {
    name: 'Notes and writing',
    id: 'writing',
    guide: 'workflows',
    summary: 'Write first and organize later.',
    items: [
      [
        'Quick capture',
        'Send a thought or task to Inbox from anywhere in Studio with a keyboard shortcut.',
      ],
      ['Photos and voice memos', 'Capture from your camera or record up to three minutes of audio.'],
      [
        'Barcode scanning',
        'Add belongings with a phone camera or USB reader, then print QR labels for your boxes.',
      ],
      ['Email to Inbox', 'Turn forwarded messages into notes with a mail forwarder.'],
      ['Daily journal', "Open or create today's entry in one step."],
      [
        'Rich documents',
        'Slash commands, Markdown source, attachments, covers, nested pages and embedded views.',
      ],
      ['Wiki links', 'Link pages, headings and blocks, with aliases and backlinks.'],
      ['Knowledge graph', 'Explore links, relationships and hierarchy across the workspace.'],
      ['Conflict handling', 'Compare versions when two edits collide and keep both if you need to.'],
      ['History and recovery', 'Autosave, local drafts, revision restore and reversible trash.'],
    ],
  },
  {
    name: 'Databases and views',
    id: 'databases',
    guide: 'organize',
    summary: 'Give anything its own collection.',
    items: [
      ['Custom collections', 'Create your own record types, default content, page sections and layout.'],
      [
        '36 field types',
        'Text, dates, money, ratings, people, files, photos, locations, coordinates, checklists, ingredients, nutrition, measurements and more.',
      ],
      [
        'Relations, formulas and rollups',
        'Link records, calculate values, and count, sum or average linked records.',
      ],
      ['Eight layouts', 'Table, list, board, calendar, gallery, timeline, graph and canvas.'],
      ['Saved views', 'Filter, sort and group, use rolling dates, then pin or embed the result.'],
      ['Folders and hierarchy', 'Nest records and browse folder paths in the collections you choose.'],
      ['Bulk editing', 'Change up to 100 table rows together, with keyboard navigation.'],
      ['Schema history', "Preview, review and revert changes to a collection's structure."],
    ],
  },
  {
    name: 'Tasks, projects and automation',
    id: 'planning',
    guide: 'organize',
    summary: 'See what needs doing and let rules handle the routine.',
    items: [
      ['Tasks', 'Status, priority, due date and time, time zone and project.'],
      ['Repeating tasks', 'Completing a daily, weekly or monthly task creates the next one.'],
      ['Projects and goals', 'Track progress and deadlines, and connect projects to goals.'],
      ['Drag to plan', 'Move cards between columns and reschedule on the calendar or timeline.'],
      [
        'Automation rules',
        'Act when a record is created or changed, or once a day. Set fields, add tags or create linked tasks.',
      ],
      [
        'Home dashboard',
        'Arrange widgets for tasks, agenda, projects, goals, timeline, checklists, renewals and saved views.',
      ],
      [
        'Themes and shortcuts',
        'Light and dark modes, seven accents or your own color, density and keyboard shortcuts.',
      ],
    ],
  },
  {
    name: 'Sharing and sign-in',
    id: 'sharing',
    guide: 'accounts',
    summary: 'Private until you decide otherwise.',
    items: [
      ['Workspaces', 'A personal workspace for each account, plus shared ones for family or a team.'],
      ['Page sharing', 'Give people or groups view, comment, edit or manage access.'],
      [
        'Guests and public links',
        'Invite guests to single pages or create read-only links that expire.',
      ],
      ['Spaces', 'Pages can inherit access from a space or a parent page.'],
      ['Comments and assignments', 'Discuss a page, mention people and assign follow-ups.'],
      ['Cross-workspace sharing', 'Share a page into another workspace, read-only by default.'],
      ['Passkeys and email links', 'Sign in without a password. Passwords are optional.'],
      [
        'Single sign-on',
        'OpenID Connect with Authentik, Keycloak, Authelia, Pocket ID, Zitadel, Entra, Google and others.',
      ],
      [
        'Cloudflare Access',
        'Optionally require an Access login before Studio opens. MCP apps, phone sync and API keys keep their own sign-in (after RC4).',
      ],
      ['Recovery codes', 'Eight single-use codes for when you lose a passkey.'],
    ],
  },
  {
    name: 'Permissions and audit',
    id: 'permissions',
    guide: 'permissions',
    summary: 'Give each person and tool only what it needs.',
    items: [
      ['Permission profiles', 'Reusable, versioned rules for members, groups, keys and agents.'],
      ['Field-level access', 'Choose which fields can be read or changed, with explicit denials.'],
      ['Service accounts', 'Separate identities for integrations.'],
      ['Access inspector', 'Check what a member or key can do, down to a record and field.'],
      ['Audit log', 'Review recent decisions, who made them and with which credential.'],
      ['Live revocation', 'Reduced or revoked access applies to the next request.'],
      [
        'Agent rollback',
        'Automatic snapshots before an agent makes changes. Preview and undo only its work, or go back to an earlier point (after RC4).',
      ],
    ],
  },
  {
    name: 'Import, export and backup',
    id: 'data',
    guide: 'backups',
    summary: 'Bring your data in and take it with you.',
    items: [
      [
        'Import',
        'Notion exports, Obsidian vaults, Markdown, CSV, vCard, iCalendar and single pages from the Notion API.',
      ],
      ['Export', 'One ZIP with Markdown, CSV, JSON, attachments and a readable HTML copy.'],
      [
        'Attachment storage',
        'Keep files in PostgreSQL or S3-compatible storage. Identical files are stored once.',
      ],
      ['Scheduled backups', 'Automatic snapshots with daily, weekly and monthly retention.'],
      ['Encrypted S3 copies', 'Off-site backups encrypted with your own recovery key.'],
      ['Restore drills', 'Prove a backup works by restoring it to a temporary database.'],
      ['Safe recovery', 'Restore into a separate copy, switch to it and roll back if needed.'],
    ],
  },
  {
    name: 'Developer tools',
    id: 'developers',
    guide: 'api',
    summary: 'Build on the same API that Studio uses.',
    items: [
      [
        'REST API',
        'Every operation Studio uses, with an OpenAPI 3.1 contract and a built-in reference.',
      ],
      ['TypeScript SDK and CLI', 'Typed client, runtime validation and a command-line tool.'],
      ['Scoped API keys', 'Limit a key by collection, field, interface, expiry and usage.'],
      ['Webhooks', 'Signed change events with automatic retries.'],
      ['Module SDK', 'Define your own modules in JSON or TypeScript.'],
    ],
  },
  {
    name: 'Hosting and operations',
    id: 'operations',
    guide: 'cluster',
    summary: 'Start on one machine and grow when you need to.',
    items: [
      ['Docker Compose', 'Run the app and database on one machine.'],
      ['Kubernetes', 'A Helm chart with ordered migrations and separate API and worker deployments.'],
      ['Replicas', 'One to five API replicas with independent workers and no sticky sessions.'],
      ['PostgreSQL core', 'Records, search, permissions and the job queue live in one database.'],
      ['Optional cache', 'In-memory or Valkey caching. Everything works without it.'],
      ['System health', 'See backups, indexing, jobs, database and API latency in Studio.'],
      ['OpenTelemetry', 'Optional metrics, traces and logs with nine Grafana dashboards.'],
    ],
  },
] as const
export const syncColumns = ['Calendar', 'Reminders', 'Contacts', 'Notes'] as const
export const syncMethods = [
  [
    'Exchange ActiveSync',
    'Single events',
    'Due dates, priority and completion',
    'Name, email, phone, job title and birthday',
    'Plain text',
  ],
  ['CalDAV', 'Events, recurrence, alarms and free/busy', 'Tasks, due times and completion', '', ''],
  ['CardDAV', '', '', 'Details and photos', ''],
  ['IMAP (preview)', '', '', '', 'Plain text'],
  ['Subscription link', 'Read-only', '', '', ''],
  ['File import and export', 'ICS', '', 'VCF', 'Markdown'],
] as const satisfies readonly (readonly [string, ...Cells<typeof syncColumns>])[]
export const alternatives = [
  {
    name: 'Notion',
    fit: 'Choose Notion if you want a managed team wiki and shared project databases without maintaining a server.',
    sources: [
      ['Database views', 'https://www.notion.com/help/views-filters-and-sorts'],
      ['Exports', 'https://www.notion.com/help/export-your-content'],
      ['Offline pages', 'https://www.notion.com/help/use-pages-offline'],
      ['Property access', 'https://www.notion.com/help/database-property-access'],
      ['Property types', 'https://www.notion.com/help/database-properties'],
    ],
  },
  {
    name: 'Obsidian',
    fit: 'Choose Obsidian if your notes need to be ordinary files you can edit offline with other tools.',
    sources: [
      ['Local files', 'https://obsidian.md/help/Files+and+folders/How+Obsidian+stores+data'],
      ['Bases', 'https://obsidian.md/help/bases'],
      ['Sync', 'https://obsidian.md/help/sync-notes'],
      ['Barcode plugin', 'https://community.obsidian.md/plugins/qrcode-barcode-scanner'],
    ],
  },
  {
    name: 'Baserow',
    fit: 'Choose Baserow if your starting point is a relational table and you want to build forms and applications around it.',
    sources: [
      ['Self-hosting', 'https://baserow.io/docs/installation/install-with-docker'],
      ['Views', 'https://baserow.io/user-docs/overview-of-baserow-views'],
      ['Field types', 'https://baserow.io/user-docs/baserow-field-overview'],
      ['Table exports', 'https://baserow.io/user-docs/export-tables'],
      ['Field permissions', 'https://baserow.io/blog/baserow-1-33-release-notes'],
    ],
  },
  {
    name: 'Khoj',
    fit: 'Choose Khoj if you want an AI assistant that researches your files and the web. It is now in maintenance mode.',
    sources: [
      ['Project status', 'https://github.com/khoj-ai/khoj#readme'],
      ['Search', 'https://docs.khoj.dev/features/search/'],
    ],
  },
  {
    name: 'Mem0',
    fit: 'Choose Mem0 if you are a developer adding memory to your own AI product.',
    sources: [
      ['Open source', 'https://docs.mem0.ai/open-source/overview'],
      ['MCP server', 'https://docs.mem0.ai/platform/mem0-mcp'],
    ],
  },
] as const
type Cells<T extends readonly unknown[]> = { [K in keyof T]: string }
type Row = readonly [feature: string, guide: string, lifebase: string, ...Cells<typeof alternatives>]
export const comparison = [
  [
    'Made for',
    doc('start'),
    'Your whole life in one place',
    'Team documents and projects',
    'Personal notes in files',
    'Database tools and apps',
    'Questions across files and the web',
    'Memory inside AI apps',
  ],
  [
    'Hosting',
    doc('install'),
    'Your server',
    'Notion’s cloud',
    'Your devices',
    'Cloud or self-hosted',
    'Your server',
    'Mem0’s cloud or your server',
  ],
  [
    'Open source',
    doc('license'),
    'Yes, AGPL-3.0',
    'No',
    'No',
    'Yes, MIT, with paid features',
    'Yes, AGPL-3.0',
    'Yes, Apache-2.0, with a commercial platform',
  ],
  [
    'Primary record',
    doc('start'),
    'A document with typed fields and relations',
    'A page with blocks and properties',
    'A Markdown file with properties',
    'A row with typed fields',
    'An indexed file or page',
    'A short memory extracted from text',
  ],
  [
    'Organizing work',
    doc('organize'),
    'Eight layouts, including board, calendar, timeline, graph and canvas',
    'Database views including board, calendar and timeline',
    'Bases over note properties, plus graph view',
    'Grid, gallery, forms, Kanban and calendar',
    'Not its purpose',
    'Not its purpose',
  ],
  [
    'Personal CRM',
    doc('modules'),
    'Built in',
    'Build it yourself',
    'Build it or use plugins',
    'Build it yourself',
    'Not its purpose',
    'Not its purpose',
  ],
  [
    'Barcode scanning',
    doc('inventory'),
    'Built in, by camera or USB reader',
    'Third-party tools',
    'Community plugin, from images',
    'Not built in',
    'Not its purpose',
    'Not its purpose',
  ],
  [
    'Calendar and contacts on your phone',
    doc('iphone'),
    'Built-in CalDAV and CardDAV servers',
    'Separate calendar app or third-party tools',
    'Community plugins',
    'Not built in',
    'No',
    'No',
  ],
  ['Exchange ActiveSync server', doc('iphone'), 'Built in', 'No', 'No', 'No', 'No', 'No'],
  [
    'Search by meaning on your server',
    doc('ai'),
    'Built in, no API key',
    'No',
    'Community plugins',
    'Not built in',
    'Built in, runs locally by default',
    'Self-hosted. Uses OpenAI by default',
  ],
  [
    'Field-level permissions',
    doc('permissions'),
    'Yes',
    'Business and Enterprise plans',
    'No',
    'Edit limits on Advanced and Enterprise plans',
    'Not listed',
    'Not listed',
  ],
  [
    'Across devices',
    doc('iphone'),
    'Browser, installable web app and phone sync',
    'Web, desktop and mobile apps with offline pages',
    'Local apps with optional sync',
    'Browser',
    'Browser, Obsidian and Emacs',
    'API, libraries and a web dashboard',
  ],
  [
    'Moving data out',
    doc('workflows'),
    'Markdown, CSV, JSON, HTML and attachments in a ZIP',
    'HTML, Markdown and CSV',
    'Copy the folder',
    'Table and view exports including CSV',
    'Your original files stay in place',
    'API, or structured export on its platform',
  ],
] as const satisfies readonly Row[]
