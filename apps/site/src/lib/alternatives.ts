import type { Slug } from './guides'
import { comparisons } from './comparisons'

// Check each source before changing a claim about another product.
export const groups = [
  'All-in-one workspaces',
  'Notes and wikis',
  'Databases and projects',
  'People, files and calendars',
  'AI memory and search',
  'Food, fitness and home',
] as const
export type Alternative = {
  verified: string
  slug: string
  group: (typeof groups)[number]
  name: string
  heading: string
  title: string
  description: string
  answer: string
  reasons: readonly (readonly [title: string, body: string, guide: Slug])[]
  stay: readonly string[]
  rows: readonly (readonly [feature: string, lifebase: string, other: string])[]
  move: readonly string[]
  questions: readonly (readonly [question: string, answer: string])[]
  sources: readonly (readonly [label: string, href: string])[]
}
const original = [
  {
    slug: 'notion',
    verified: 'December 2026',
    group: 'All-in-one workspaces',
    name: 'Notion',
    heading: 'An open source Notion alternative you host yourself',
    title: 'Open source, self-hosted Notion alternative · Lifebase',
    description:
      'Lifebase is an open source Notion alternative for personal use. Keep documents and databases on your own server, and sync tasks, events and contacts with your phone.',
    answer:
      'Lifebase is an open source, self-hosted alternative to Notion for one person or a household. Like Notion, every record is a page with typed properties, relations and several views. Unlike Notion, it runs on your server and syncs calendars, reminders and contacts with the apps on your phone.',
    reasons: [
      [
        'Your pages stay on your server',
        'Records, attachments and the search index live in your PostgreSQL database. You decide who can reach it and how it is backed up.',
        'backups',
      ],
      [
        'It works with your phone’s own apps',
        'One Exchange account syncs Notes, Reminders, Calendar and Contacts on an iPhone. CalDAV and CardDAV cover other devices.',
        'iphone',
      ],
      [
        'People, money and meals are ready to use',
        'Use built-in modules such as contacts, finance and recipes instead of building each database from an empty page.',
        'modules',
      ],
      [
        'Search by meaning without an AI plan',
        'Semantic search runs locally with no API key. Connect a chat model only if you want one.',
        'ai',
      ],
    ],
    stay: [
      'You want a managed service with no server to look after.',
      'Your team already writes and plans together in Notion.',
      'You rely on Notion’s desktop and mobile apps, templates or integrations.',
    ],
    rows: [
      ['Hosting', 'Your own server', 'Notion’s cloud'],
      ['Source code', 'Open source, AGPL-3.0', 'Proprietary'],
      [
        'Pages and databases',
        'Every record is a document with typed fields',
        'Pages with blocks and databases',
      ],
      [
        'Calendar on your phone',
        'Two-way sync with the phone’s calendar app',
        'Notion Calendar app, which connects to Google, iCloud and Outlook',
      ],
      [
        'Contacts and reminders',
        'Sync through Exchange, CardDAV and CalDAV',
        'Build a database or connect another tool',
      ],
      [
        'Offline',
        'Encrypted browser copy of chosen collections',
        'Download pages one at a time, or automatically for recent pages on paid plans',
      ],
      ['AI agents', 'Built-in MCP server with scoped access', 'Hosted Notion MCP'],
      ['Export', 'Markdown, CSV, JSON, HTML and attachments', 'Markdown, CSV and HTML'],
    ],
    move: [
      'In Notion, export your pages as Markdown & CSV and include subpages.',
      'In Lifebase, open Settings → Import & export and choose the Notion format.',
      'Try a few pages first. Check links, images and dates, then recreate any database relations the export left out.',
    ],
    questions: [
      [
        'Can I run Notion locally?',
        'Downloading a Notion page for offline use is different from hosting a workspace. Use Notion offline for a flight, an export for a local copy, or Lifebase to run the database and web app yourself. Lifebase needs a server even if it runs on your laptop.',
      ],
      [
        'What happens to Notion relations?',
        'Notion exports relations as URLs in CSV. A task may still show its project URL, but it cannot open a local project until you recreate the relation. Check a filtered view against the original before moving the rest.',
      ],
      [
        'Is there a free, self-hosted version of Notion?',
        'Notion does not offer one. Lifebase is free, open source software with documents, databases and views that you run on your own server.',
      ],
      [
        'Can I import my Notion workspace?',
        'Yes. Lifebase imports Notion’s Markdown and CSV export. Some database behavior is not in the export, so check relations afterward.',
      ],
      [
        'Can a team use Lifebase instead of Notion?',
        'Lifebase has shared workspaces, page sharing and permissions, but it is designed for personal and household use. A large team that wants a managed wiki is better served by Notion.',
      ],
    ],
    sources: [
      ['Notion export', 'https://www.notion.com/help/export-your-content'],
      ['Notion relations and rollups', 'https://www.notion.com/help/relations-and-rollups'],
      ['Notion offline pages', 'https://www.notion.com/help/use-pages-offline'],
      ['Notion Calendar', 'https://www.notion.com/help/manage-your-calendars-and-events'],
      ['Notion MCP', 'https://www.notion.com/help/notion-mcp'],
    ],
  },
  {
    slug: 'obsidian',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'Obsidian',
    heading: 'An open-source Obsidian alternative backed by PostgreSQL',
    title: 'Open source Obsidian alternative with a database · Lifebase',
    description:
      'Lifebase is an open source, self-hosted Obsidian alternative. Keep linked notes and a graph, add typed records, and use them from any browser or your phone’s own apps.',
    answer:
      'Lifebase is an open source, self-hosted alternative to Obsidian for people whose notes have become a database. It keeps wiki links, backlinks and a graph, and adds typed fields, relations, permissions and phone sync. Obsidian stores Markdown files on your device. Lifebase stores records in PostgreSQL on your server and exports Markdown.',
    reasons: [
      [
        'Links and structure in one record',
        'Type [[ to link a note, then add dates, people, money or status as real fields that you can filter, sort and total.',
        'organize',
      ],
      [
        'Open it anywhere without setting up sync',
        'Your server holds the workspace. Use a browser or install Studio on a phone’s Home Screen.',
        'iphone',
      ],
      [
        'Core features don’t depend on plugins',
        'Tasks, calendar, contacts, search by meaning and automations are built in and tested together.',
        'workflows',
      ],
      [
        'Share one page safely',
        'Give another person or an AI assistant access to a page, a collection or only certain fields.',
        'permissions',
      ],
    ],
    stay: [
      'You want your notes to be ordinary files that any editor can open.',
      'You work offline most of the time.',
      'You don’t want to run a server, or you depend on particular community plugins.',
    ],
    rows: [
      ['Where notes live', 'PostgreSQL on your server', 'Markdown files on your device'],
      ['Source code', 'Open source, AGPL-3.0', 'Proprietary app, free for personal and work use'],
      ['Links and graph', 'Wiki links, backlinks and graph', 'Wiki links, backlinks and graph'],
      ['Structured data', 'Typed fields, relations, formulas and rollups', 'Note properties and Bases'],
      [
        'Using several devices',
        'Browser and installable web app',
        'Obsidian Sync from $4 a month, or your own file sync',
      ],
      [
        'Calendar, reminders and contacts',
        'Built-in Exchange, CalDAV and CardDAV servers',
        'Community plugins',
      ],
      ['Permissions', 'By workspace, page, collection and field', 'Shared vaults through Sync'],
      [
        'Offline',
        'Encrypted copy of chosen collections, plain-text edits',
        'Local vault files remain editable offline',
      ],
    ],
    move: [
      'ZIP your vault, including its attachments.',
      'In Lifebase, open Settings → Import & export and import the Markdown vault.',
      'Check an internal link, an image and a nested note. Keep the original vault until you are happy with the result.',
    ],
    questions: [
      [
        'Is Obsidian open source?',
        'No. Obsidian is free to use and stores notes in open Markdown files, but the app itself is proprietary. Lifebase is licensed under AGPL-3.0.',
      ],
      [
        'Can Lifebase open my vault in place?',
        'No. Importing creates a separate copy in PostgreSQL. Try a folder with two linked notes and an image, then export it again and check the Markdown and attachment. Keep Obsidian if other tools need to edit the same files.',
      ],
      [
        'How does this compare with Obsidian Bases?',
        'Bases builds views over properties in Markdown files. In Lifebase, a book can link to a person via Recommended by. Give a reader access to the book without sharing your entire contact list.',
      ],
      [
        'Does Lifebase support Obsidian plugins?',
        'No. Lifebase has its own modules, automations, API and SDK.',
      ],
    ],
    sources: [
      [
        'How Obsidian stores data',
        'https://obsidian.md/help/Files+and+folders/How+Obsidian+stores+data',
      ],
      ['Obsidian pricing', 'https://obsidian.md/pricing'],
      ['Obsidian Bases', 'https://obsidian.md/help/bases'],
      ['Free for work', 'https://obsidian.md/blog/free-for-work/'],
    ],
  },
  {
    slug: 'airtable',
    verified: 'December 2026',
    group: 'Databases and projects',
    name: 'Airtable',
    heading: 'A self-hosted Airtable alternative for your personal life',
    title: 'Self-hosted, open source Airtable alternative · Lifebase',
    description:
      'Lifebase is a self-hosted Airtable alternative with typed fields, relations and eight layouts. There is no per-user price or record limit, and every row is a full document.',
    answer:
      'Lifebase is an open source, self-hosted alternative to Airtable for personal databases. It has typed fields, linked records, formulas, rollups and board, calendar and timeline layouts. It has no per-user price or built-in record limit, and every record is also a document. Airtable is the stronger choice for building team apps and interfaces.',
    reasons: [
      [
        'No plan limits on your records',
        'Your server’s capacity is the limit. Airtable’s Free plan allows 1,000 records in each base.',
        'scaling',
      ],
      [
        'Every row is a document',
        'Write notes, embed files and link pages inside a record instead of squeezing text into a cell.',
        'start',
      ],
      [
        'Useful collections from the start',
        'Use the modules for contacts, books, trips, recipes and finance, then change the fields to suit you.',
        'modules',
      ],
      [
        'Your phone’s apps stay in step',
        'Tasks, events and people sync with your phone instead of living only in a table.',
        'devices',
      ],
    ],
    stay: [
      'You are building shared apps, forms or client portals for a team.',
      'You want a managed service with commercial support.',
      'You depend on Airtable’s integrations, extensions or scripting.',
    ],
    rows: [
      ['Hosting', 'Your own server', 'Airtable’s cloud'],
      [
        'Price',
        'Free software. You pay for your server',
        'Free plan. Team is $20 a month per collaborator, billed yearly',
      ],
      ['Records', 'No built-in limit', '1,000 per base on Free, 50,000 on Team'],
      [
        'Layouts',
        'Eight, including table, board, calendar, timeline, graph and canvas',
        'Grid, form, calendar, gallery, kanban, timeline, list and Gantt. Timeline and Gantt need a paid plan',
      ],
      ['Inside a record', 'A full document with links and history', 'Fields, comments and attachments'],
      [
        'Calendar and contacts on your phone',
        'Exchange, CalDAV and CardDAV servers',
        'Airtable mobile app',
      ],
      ['AI agents', 'Built-in MCP server with scoped access', 'Hosted Airtable MCP server'],
      ['Export', 'Markdown, CSV, JSON, HTML and attachments', 'CSV from each grid view'],
    ],
    move: [
      'On the web or desktop, download a grid view as CSV for each Airtable table. Remove filters first if you need all the rows. Save attachments separately.',
      'Put the record name first. Each CSV becomes a new collection with that column as the title and the others as text.',
      'Try two equipment records linked to one room. Rebuild the room relation and check both links. Recreate formulas from the original definitions, not the exported results.',
    ],
    questions: [
      [
        'Can I self-host Airtable?',
        'Airtable is a cloud service. Lifebase is an open source alternative you can run with Docker Compose or Kubernetes.',
      ],
      [
        'Does Lifebase have forms and interfaces like Airtable?',
        'Lifebase focuses on personal records, views and documents. For public forms and custom team apps, Airtable or Baserow fits better.',
      ],
      [
        'How many records can Lifebase hold?',
        'There is no built-in limit. Capacity depends on your PostgreSQL server and storage.',
      ],
    ],
    sources: [
      ['Airtable plans', 'https://support.airtable.com/docs/airtable-plans'],
      ['Airtable views', 'https://support.airtable.com/docs/getting-started-with-airtable-views'],
      ['Airtable MCP server', 'https://support.airtable.com/docs/using-the-airtable-mcp-server'],
    ],
  },
  {
    slug: 'monica',
    verified: 'December 2026',
    group: 'People, files and calendars',
    name: 'Monica',
    heading: 'A Monica alternative that connects people to everything else',
    title: 'Self-hosted Monica CRM alternative · Lifebase',
    description:
      'Lifebase is an open source personal CRM and Monica alternative. Track people and follow-ups, then link them to notes, tasks, trips and events in one self-hosted workspace.',
    answer:
      'Lifebase is an open source, self-hosted alternative to Monica. Both are personal CRMs under the AGPL. Monica focuses on relationships and the things you want to remember about people. Lifebase treats people as one part of a wider workspace with documents, tasks, projects, calendars and your own custom collections.',
    reasons: [
      [
        'People link to the rest of your life',
        'Connect someone to a company, meeting, trip, project or the book they recommended.',
        'modules',
      ],
      [
        'Follow-ups sit beside your tasks',
        'Record when you last spoke and set the next date. Home lists follow-ups due in the next 30 days.',
        'workflows',
      ],
      [
        'One iPhone account for four apps',
        'Contacts sync alongside Notes, Reminders and Calendar, or use CardDAV when you need photos.',
        'iphone',
      ],
      [
        'Change it without waiting for a feature',
        'Add fields, named relationships, collections and automations in Studio.',
        'organize',
      ],
    ],
    stay: [
      'You want an app that does one job: remembering people.',
      'You prefer a hosted option run by the people who make it.',
      'Your history is already in Monica and it covers what you need.',
    ],
    rows: [
      [
        'Focus',
        'A connected workspace that includes a personal CRM',
        'People, relationships and what you want to remember',
      ],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, AGPL-3.0'],
      ['Hosting', 'Your own server', 'Your own server or Monica’s cloud'],
      [
        'Reminders',
        'One-time and recurring, on any record',
        'Important dates by email or another channel',
      ],
      ['Contact sync', 'CardDAV and Exchange ActiveSync', 'CardDAV'],
      [
        'Notes and documents',
        'Every record is a rich document with history',
        'Notes and journal entries about people',
      ],
      ['Custom data', 'Your own collections, fields and layouts', 'Built around its contact model'],
      ['AI agents', 'Built-in MCP server and optional local search', 'Built-in MCP server'],
    ],
    move: [
      'Export your contacts from Monica as vCard files.',
      'Check that Contacts is enabled in Lifebase, then import the files under Settings → Import & export.',
      'Check names, birthdays and photos. Notes, reminders and relationships are not part of a vCard, so copy the ones you need.',
    ],
    questions: [
      [
        'What is a personal CRM?',
        'A personal CRM helps you remember the people in your life: how you know them, when you last spoke, important dates and who to contact next.',
      ],
      [
        'Is Lifebase a free personal CRM?',
        'Yes. Lifebase is free, open source software. You provide the server it runs on.',
      ],
      [
        'Can Lifebase sync contacts with my phone?',
        'Yes. Use one Exchange account on an iPhone, or CardDAV for full contact details and photos.',
      ],
    ],
    sources: [
      ['Monica website', 'https://www.monicahq.com/'],
      ['Monica source code', 'https://github.com/monicahq/monica'],
    ],
  },
  {
    slug: 'anytype',
    verified: 'December 2026',
    group: 'All-in-one workspaces',
    name: 'Anytype',
    heading: 'An Anytype alternative that runs on your server',
    title: 'Self-hosted Anytype alternative, open source · Lifebase',
    description:
      'Lifebase is an open source, self-hosted Anytype alternative. Use typed, linked records from a browser, sync your phone’s calendar and contacts, and connect scripts through one API.',
    answer:
      'Lifebase is an open source, self-hosted alternative to Anytype. Both organize life as typed, linked objects. Anytype is local-first: encrypted data lives on each device and syncs between them. Lifebase is server-first: one PostgreSQL database that you open in a browser and connect to phones, scripts and AI assistants.',
    reasons: [
      [
        'Nothing to install on each computer',
        'Open Studio in a browser, or add it to your phone’s Home Screen.',
        'install',
      ],
      [
        'It syncs with standard calendar and contact apps',
        'Built-in Exchange, CalDAV and CardDAV servers work with the apps you already use.',
        'devices',
      ],
      [
        'Standard parts underneath',
        'PostgreSQL holds the data. A REST API, SDK, webhooks and MCP server reach it from anywhere you allow.',
        'api',
      ],
      [
        'An open source license',
        'All of Lifebase is AGPL-3.0, which permits commercial use. Anytype’s apps use a source-available license with commercial limits.',
        'license',
      ],
    ],
    stay: [
      'You want end-to-end encryption, where even the server cannot read your data.',
      'You work offline and want native desktop and mobile apps.',
      'You don’t want to run a server.',
    ],
    rows: [
      ['Where data lives', 'PostgreSQL on your server', 'On each device, with encrypted sync'],
      ['End-to-end encryption', 'No. The server can read your records', 'Yes'],
      ['License', 'Open source, AGPL-3.0', 'Source-available apps, open source sync protocol'],
      ['Apps', 'Browser and installable web app', 'Native desktop and mobile apps'],
      [
        'Layouts',
        'Eight, including table, board, calendar, timeline, graph and canvas',
        'List, grid, calendar, kanban, gallery and graph',
      ],
      ['Self-hosting', 'Docker Compose or Kubernetes', 'Optional self-hosted sync network'],
      ['API', 'REST, SDK, webhooks and MCP on the server', 'Local API through the desktop app'],
      ['Export', 'Markdown, CSV, JSON, HTML and attachments', 'Markdown or Any-Block, from desktop'],
    ],
    move: [
      'In the Anytype desktop app, open Channel Settings → Export and choose Markdown.',
      'ZIP the exported folder with its files.',
      'Import it into Lifebase under Settings → Import & export. Check links, then set up properties as fields.',
    ],
    questions: [
      [
        'Is Anytype open source?',
        'Partly. Its sync protocol is open source. The apps use the Any Source Available License, which limits commercial use to approved networks.',
      ],
      [
        'Is Lifebase end-to-end encrypted?',
        'No. Connections use HTTPS and backups can be encrypted, but your server can read your records. That is what makes server search, sharing and phone sync possible.',
      ],
      [
        'Can I use Lifebase offline?',
        'Partly. You can keep an encrypted browser copy of chosen collections and edit plain text offline. Anytype is stronger for fully offline work.',
      ],
    ],
    sources: [
      ['Anytype views', 'https://doc.anytype.io/anytype/organize/views'],
      ['Anytype license', 'https://github.com/anyproto/anytype-ts/blob/main/LICENSE.md'],
      ['Anytype self-hosting', 'https://doc.anytype.io/anytype/data/sync-and-backup/self-host'],
      ['Anytype import and export', 'https://doc.anytype.io/anytype/data/import-and-export'],
      ['Anytype encryption', 'https://doc.anytype.io/anytype/data/privacy-and-encryption'],
    ],
  },
  {
    slug: 'baserow',
    verified: 'December 2026',
    group: 'Databases and projects',
    name: 'Baserow',
    heading: 'A Baserow alternative for personal records and notes',
    title: 'Baserow alternative for personal use · Lifebase',
    description:
      'Lifebase is a self-hosted Baserow alternative for personal use. Combine typed records with full documents, private search and phone sync instead of starting from empty tables.',
    answer:
      'Lifebase is an open source, self-hosted alternative to Baserow for personal use. Baserow is a general database builder with tables, forms and applications. Lifebase starts with ready-made collections for notes, tasks and people, makes every record a document and syncs with your phone.',
    reasons: [
      [
        'Start with a workspace, not a blank table',
        'Notes, tasks, projects and people are ready. Hide any collections you don’t need.',
        'modules',
      ],
      [
        'Write inside every record',
        'Each record has a rich document, links, comments and version history.',
        'start',
      ],
      [
        'Search by meaning on your server',
        'Find a note by what it says, not only by matching words. No API key is needed.',
        'ai',
      ],
      [
        'Sync with your phone',
        'Use the built-in Exchange, CalDAV and CardDAV servers for tasks, events and people.',
        'devices',
      ],
    ],
    stay: [
      'You want to build forms, dashboards or applications on top of tables.',
      'You need a managed cloud option.',
      'Your work is mostly tables and rarely needs long documents.',
    ],
    rows: [
      ['Built for', 'Your notes, plans and people', 'Databases and apps for any purpose'],
      ['Hosting', 'Your own server', 'Your own server or Baserow’s cloud'],
      [
        'Source code',
        'Open source, AGPL-3.0. Every feature included',
        'Open source core, MIT, with paid features',
      ],
      ['Primary record', 'A document with typed fields and relations', 'A row with typed fields'],
      [
        'Layouts',
        'Eight, including timeline, graph and canvas',
        'Grid, gallery, form, Kanban and calendar',
      ],
      ['Field permissions', 'Included', 'Edit limits on Advanced and Enterprise plans'],
      ['Phone sync', 'Exchange, CalDAV and CardDAV', 'Not built in'],
      ['Export', 'Markdown, CSV, JSON, HTML and attachments', 'Table and view exports, including CSV'],
    ],
    move: [
      'Export each Baserow table as CSV.',
      'Put the item name first. Import a few rows as a new collection. Linked labels arrive as text and calculated results do not include the formula.',
      'For a household inventory, try a shelf, a box and two tools in Inventory. Nest the tools in the box and scan its QR label. A CSV import alone does not configure those features.',
    ],
    questions: [
      [
        'Are both Lifebase and Baserow open source?',
        'Yes. Lifebase is AGPL-3.0 with every feature included. Baserow’s core is MIT, with separately licensed paid features.',
      ],
      [
        'Which is better for a personal database?',
        'Choose Lifebase if your records need notes, links and phone sync. Choose Baserow if you want to design tables, forms and apps.',
      ],
    ],
    sources: [
      ['Baserow self-hosting', 'https://baserow.io/docs/installation/install-with-docker'],
      ['Baserow views', 'https://baserow.io/user-docs/overview-of-baserow-views'],
      ['Baserow exports', 'https://baserow.io/user-docs/export-tables'],
      ['Baserow field permissions', 'https://baserow.io/blog/baserow-1-33-release-notes'],
    ],
  },
  {
    slug: 'khoj',
    verified: 'December 2026',
    group: 'AI memory and search',
    name: 'Khoj',
    heading: 'A Khoj alternative with a workspace built in',
    title: 'Self-hosted Khoj alternative · Lifebase',
    description:
      'Lifebase is an open source, self-hosted Khoj alternative. Keep the notes, people and tasks themselves in it, search them by meaning and share them with AI agents.',
    answer:
      'Lifebase and Khoj are both open source second brains you host yourself, and both search by meaning. Khoj is an AI assistant that reads documents you keep elsewhere and researches the web. Lifebase is where the notes, tasks, people and events live, with search and agent access built in. Khoj’s hosted service closed in April 2026, and the project now describes itself as in maintenance mode.',
    reasons: [
      [
        'A place to keep things, not only ask about them',
        'Write documents, track tasks and link people in Lifebase. Khoj indexes files, Notion pages and other sources that you manage somewhere else.',
        'start',
      ],
      [
        'Agents can write as well as read',
        'Connect an assistant over MCP to create and update typed, linked records, with access limited by collection and field.',
        'api',
      ],
      [
        'Useful without a chat model',
        'Search by meaning, tasks, views and phone sync work with no language model or API key.',
        'ai',
      ],
      [
        'One app for the rest of your life',
        'Sync your phone’s calendar, reminders and contacts, and add finance, trips or inventory. You can reuse their features in your own collections without code.',
        'modules',
      ],
    ],
    stay: [
      'You want an assistant that researches the web as well as your files.',
      'You want to chat with PDF, Word or Org-mode files where they are.',
      'You work mainly in Obsidian or Emacs and want AI inside them.',
    ],
    rows: [
      ['Made for', 'Keeping and organizing your life', 'Asking questions across your files and the web'],
      ['Hosting', 'Your own server', 'Your own server. The hosted service closed in April 2026'],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, AGPL-3.0'],
      ['Development', 'Active, release candidate', 'Maintenance mode'],
      ['Search by meaning', 'Built in, runs locally', 'Built in, runs locally by default'],
      ['Web research', 'No', 'Yes'],
      ['MCP', 'Is an MCP server that assistants connect to', 'Its agents can use MCP servers'],
      [
        'Tasks, calendar and contacts',
        'Built in, with phone sync',
        'Not its purpose. It can schedule recurring AI queries',
      ],
    ],
    move: [
      'Your original files are still where Khoj read them. Gather the Markdown notes you want to keep.',
      'In Lifebase, open Settings → Import & export and import them as Markdown or a ZIP.',
      'Ask a few questions you used to ask Khoj, and check that search finds the right notes.',
    ],
    questions: [
      [
        'Is Khoj Cloud still available?',
        'No. Khoj closed its hosted service on April 15, 2026. You can still run Khoj on your own server.',
      ],
      [
        'Can Lifebase answer questions like Khoj?',
        'Yes, from your own records, if you connect a chat model. Without one, Ask AI returns matching excerpts. It does not search the web.',
      ],
      [
        'Can I use both?',
        'Yes. They are separate programs, so you can keep records in Lifebase and use Khoj for web research. There is no built-in connection between them.',
      ],
    ],
    sources: [
      ['Khoj project status', 'https://github.com/khoj-ai/khoj#readme'],
      ['Khoj Cloud closure', 'https://app.khoj.dev/'],
      ['Khoj search', 'https://docs.khoj.dev/features/search/'],
      ['Khoj automations', 'https://docs.khoj.dev/features/automations/'],
    ],
  },
  {
    slug: 'mem0',
    verified: 'December 2026',
    group: 'AI memory and search',
    name: 'Mem0',
    heading: 'A Mem0 alternative you can read and edit yourself',
    title: 'Self-hosted Mem0 alternative for personal AI memory · Lifebase',
    description:
      'Lifebase is a self-hosted Mem0 alternative for personal use. Give AI agents long-term memory over MCP, stored as notes, tasks and people you can open and edit.',
    answer:
      'Lifebase gives AI agents long-term memory in a workspace you use too. Mem0 is a memory layer developers add to their own apps and agents: it extracts facts from conversations and returns the relevant ones. Lifebase stores full, typed records such as notes, people and tasks, which you and your agents can both open, edit and link.',
    reasons: [
      [
        'Memory you can see',
        'What an agent saves is an ordinary record. Open it, correct it, link it or restore an earlier version in Studio.',
        'start',
      ],
      [
        'No model needed to remember',
        'Saving and searching use the bundled search model. Mem0’s self-hosted server uses a language model and an embedding provider, OpenAI by default.',
        'ai',
      ],
      [
        'An MCP server on your own machine',
        'Agents connect directly to your server. Mem0’s documented MCP server is hosted by Mem0 and stores memories in your Mem0 account.',
        'api',
      ],
      [
        'Limits for each agent',
        'Choose which collections, fields and actions each agent gets, and review what it did in the audit log.',
        'permissions',
      ],
      [
        'Context from your whole life',
        'Agents can use your tasks, people, trips and notes, not only past conversations. You can build a new kind of record from reusable features.',
        'modules',
      ],
    ],
    stay: [
      'You are building a product and need separate memory for each of its users.',
      'You want facts extracted from conversations automatically.',
      'You need Python and JavaScript libraries or ready-made agent framework integrations.',
    ],
    rows: [
      ['Made for', 'One person or household and their agents', 'Developers adding memory to AI apps'],
      ['Hosting', 'Your own server', 'Mem0’s cloud, your server or a library in your app'],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, Apache-2.0, with a commercial platform'],
      ['What is stored', 'Documents with typed fields and links', 'Short memories extracted from text'],
      ['How memories are saved', 'You or an agent writes the record', 'A language model extracts them'],
      [
        'Default search model',
        'Bundled, runs locally',
        'OpenAI embeddings, with other providers available',
      ],
      ['MCP server', 'Built in, on your server', 'Hosted by Mem0'],
      ['App for people', 'Full workspace with phone sync', 'Dashboard for managing memories'],
    ],
    move: [
      'List the memories you want to keep using Mem0’s dashboard or API.',
      'Save them as CSV or Markdown and import them into a notes collection in Lifebase.',
      'Connect your assistant to Lifebase over MCP and tell it which collection to use for memories.',
    ],
    questions: [
      [
        'Does Lifebase save memories automatically?',
        'No. An agent saves a record when it calls a tool, so your assistant’s instructions should say what to remember. Mem0 can extract facts from conversations for you.',
      ],
      [
        'Can several agents share the same memory?',
        'Yes. Connect each one with its own access. They can share collections or be kept apart.',
      ],
      [
        'Can I use Mem0 without sending data to OpenAI?',
        'Yes. Mem0 lets you change its language model, embeddings and vector store. Lifebase’s search needs no outside provider by default.',
      ],
    ],
    sources: [
      ['Mem0 open source', 'https://docs.mem0.ai/open-source/overview'],
      ['Mem0 self-hosted setup', 'https://docs.mem0.ai/open-source/setup'],
      ['Mem0 MCP server', 'https://docs.mem0.ai/platform/mem0-mcp'],
      ['Mem0 license', 'https://github.com/mem0ai/mem0/blob/main/LICENSE'],
    ],
  },
  {
    slug: 'appflowy',
    verified: 'December 2026',
    group: 'All-in-one workspaces',
    name: 'AppFlowy',
    heading: 'An AppFlowy alternative for your whole life',
    title: 'Open source AppFlowy alternative · Lifebase',
    description:
      'Lifebase is an open source AppFlowy alternative for personal use. Host the full server yourself, search by meaning and sync your phone’s calendar and contacts.',
    answer:
      'Lifebase and AppFlowy are both workspaces with documents and databases that you can host yourself. AppFlowy focuses on projects and wikis, with desktop and mobile apps. Lifebase focuses on personal life, with a CRM, phone sync and memory for AI agents. All of Lifebase is AGPL-3.0, while AppFlowy’s current server is distributed under a commercial license with a free tier.',
    reasons: [
      [
        'The server is open source too',
        'You can read, change and build all of Lifebase. AppFlowy’s apps are open source, but its open server repository is archived in favor of a commercial version.',
        'license',
      ],
      [
        'No seat limit on your own server',
        'Create accounts for your household. AppFlowy’s free self-hosted tier includes one user seat and up to three guest editors.',
        'accounts',
      ],
      [
        'It works with your phone’s own apps',
        'Exchange, CalDAV and CardDAV sync events, reminders and contacts without another app.',
        'iphone',
      ],
      [
        'One app for more of your life',
        'Contacts, finance, recipes, trips and inventory are built in and linked. You can reuse their features in your own collections without code.',
        'modules',
      ],
    ],
    stay: [
      'You want native desktop and mobile apps.',
      'Your team needs project management, meeting notes or AI presentations.',
      'You prefer a hosted service with a free plan.',
    ],
    rows: [
      ['Made for', 'One person, a household or a small group', 'Individuals and teams'],
      ['Hosting', 'Your own server', 'AppFlowy’s cloud or your own server'],
      [
        'Source code',
        'Open source, AGPL-3.0',
        'Apps are AGPL-3.0. The current server has a commercial license',
      ],
      ['Self-hosted users', 'No seat limit', 'One seat and three guests on the free tier'],
      [
        'Apps',
        'Browser and installable web app',
        'Windows, macOS, Linux, iPhone, Android and web. Free self-hosting is web only',
      ],
      ['AI agents', 'Built-in MCP server', 'MCP server with a paid self-hosted license'],
      ['Personal CRM', 'Built in', 'Build it yourself'],
    ],
    move: [
      'Export the documents and databases you need from AppFlowy. Lifebase imports Markdown and CSV.',
      'In Lifebase, open Settings → Import & export and import a few files first.',
      'Check links, dates and images, then recreate relations and views.',
    ],
    questions: [
      [
        'Is AppFlowy fully open source?',
        'Its apps are. AppFlowy archived its open source server repository and now distributes the current self-hosted server under a commercial license, with a free tier.',
      ],
      [
        'Does Lifebase have a desktop app?',
        'No. It runs in a browser and can be installed as a web app. AppFlowy is the better choice if you need native apps.',
      ],
    ],
    sources: [
      ['AppFlowy apps', 'https://github.com/AppFlowy-IO/AppFlowy#readme'],
      [
        'AppFlowy self-hosted server',
        'https://github.com/AppFlowy-IO/AppFlowy-SelfHost-Commercial#readme',
      ],
      ['Archived open server', 'https://github.com/AppFlowy-IO/AppFlowy-Cloud#readme'],
      [
        'AppFlowy MCP server',
        'https://github.com/AppFlowy-IO/AppFlowy-SelfHost-Commercial/blob/main/docs/docker-compose.md#ai-apps-mcp',
      ],
      ['AppFlowy pricing', 'https://appflowy.com/pricing'],
    ],
  },
  {
    slug: 'capacities',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'Capacities',
    heading: 'A Capacities alternative on your own server',
    title: 'Open source, self-hosted Capacities alternative · Lifebase',
    description:
      'Lifebase is an open source Capacities alternative you host yourself. Keep typed, linked notes about people, books and projects, with local search by meaning.',
    answer:
      'Lifebase is an open source, self-hosted alternative to Capacities. Both organize notes as typed objects, such as people, books and projects, instead of files in folders. Capacities is a polished hosted app with native mobile apps and offline access. Lifebase keeps everything in your own PostgreSQL database and lets you control access field by field.',
    reasons: [
      [
        'Your data stays on your server',
        'Capacities stores notes on its servers in the EU, without end-to-end encryption. Lifebase stores them in a database you run.',
        'backups',
      ],
      [
        'Tasks and agent access cost nothing extra',
        'Capacities puts tasks, its API and AI chat connectors in the Pro plan. They are part of Lifebase, which is free software.',
        'install',
      ],
      [
        'Search by meaning runs locally',
        'The bundled model works on your server, so searching sends nothing to an AI company.',
        'ai',
      ],
      [
        'Contacts and events reach your phone',
        'Sync people, events and reminders with the apps already on it.',
        'iphone',
      ],
    ],
    stay: [
      'You want a finished app with nothing to host.',
      'You need native iPhone and Android apps that work offline.',
      'You like its whiteboards, media analysis and capture from WhatsApp or Telegram.',
    ],
    rows: [
      ['Hosting', 'Your own server', 'Capacities’ servers in the EU'],
      ['Source code', 'Open source, AGPL-3.0', 'Proprietary'],
      ['Price', 'Free software', 'Free plan, with paid plans for more features'],
      [
        'Main building block',
        'A document with typed fields and relations',
        'A typed object with properties',
      ],
      ['Tasks', 'Included', 'Paid plans'],
      ['AI agents', 'Built-in MCP server', 'MCP connectors on paid plans'],
      ['Offline', 'Encrypted browser copy of chosen collections', 'Nearly everything, in native apps'],
      ['Export', 'Markdown, CSV, JSON, HTML and attachments', 'Markdown, CSV and media files'],
    ],
    move: [
      'In Capacities, open Settings → Full Export on desktop or the web and export your space.',
      'In Lifebase, create matching collections, then import a few Markdown files or one CSV collection.',
      'Check properties, links and media before importing the rest.',
    ],
    questions: [
      [
        'Can I host Capacities myself?',
        'No. Capacities is a hosted service. Lifebase is an open source option with typed objects that you run yourself.',
      ],
      [
        'Does Lifebase have object types?',
        'Yes. Create your own collections with typed fields, relations and views. Every record is also a full document.',
      ],
    ],
    sources: [
      ['Capacities pricing', 'https://capacities.io/pricing'],
      ['Capacities export', 'https://docs.capacities.io/reference/export'],
      ['Capacities AI chat connectors', 'https://docs.capacities.io/reference/ai-chat-connectors'],
      ['Capacities documentation', 'https://docs.capacities.io/llms-full.txt'],
    ],
  },
  {
    slug: 'dex',
    verified: 'December 2026',
    group: 'People, files and calendars',
    name: 'Dex',
    heading: 'An open source alternative to Dex',
    title: 'Open source, self-hosted Dex CRM alternative · Lifebase',
    description:
      'Lifebase is an open source personal CRM and Dex alternative. Remember people, birthdays and follow-ups on your own server, linked to your notes and plans.',
    answer:
      'Lifebase is an open source personal CRM you host yourself. Dex is a paid service that fills in your relationship history from LinkedIn, email, calendars and messaging apps. Lifebase does not collect that activity for you. Instead, it links the people you add to your notes, meetings, tasks and trips, and keeps them on your own server.',
    reasons: [
      [
        'Your relationships stay private',
        'Contacts and notes live in your own database, not with another company.',
        'backups',
      ],
      [
        'People connect to everything else',
        'Link a person to a trip, a project, a meeting or the book they recommended.',
        'modules',
      ],
      [
        'No subscription',
        'Lifebase is free software. You pay only for the server you run it on.',
        'install',
      ],
      [
        'AI assistants without a monthly limit',
        'The MCP server is included. Dex limits its MCP server on the Premium plan and removes the monthly limit on Professional.',
        'api',
      ],
    ],
    stay: [
      'You want contacts and history added automatically from LinkedIn, email and messages.',
      'You need alerts when someone changes jobs, or briefings before meetings.',
      'You want native mobile apps and no server to run.',
    ],
    rows: [
      ['Hosting', 'Your own server', 'Dex’s servers in the US'],
      ['Source code', 'Open source, AGPL-3.0', 'Proprietary'],
      ['Price', 'Free software', 'Paid, with a free trial'],
      [
        'Adding history',
        'You or your agents write it',
        'Synced from LinkedIn, email, calendar and messages',
      ],
      [
        'Contacts on your phone',
        'Two-way sync through Exchange or CardDAV',
        'Two-way sync through its app',
      ],
      ['Follow-ups', 'Reminders and a follow-up date on each person', 'Keep-in-touch reminders'],
      ['Notes, projects and finance', 'Included', 'Notes about contacts'],
      ['AI agents', 'Built-in MCP server', 'MCP server, with limits that depend on the plan'],
    ],
    move: [
      'In Dex, open Settings → Workflow → Sync & Import/Export. Contacts and timeline notes download as separate CSV files.',
      'Check that Contacts is enabled in Lifebase, rename the CSV columns to match its fields, and import a few people first.',
      'Check names, emails and birthdays, then import the rest.',
    ],
    questions: [
      [
        'Is there an open source alternative to Dex?',
        'Yes. Lifebase and Monica are both open source and can be self-hosted. Lifebase adds documents, tasks, phone sync and agent access. Monica concentrates on relationships.',
      ],
      [
        'Does Lifebase sync with LinkedIn?',
        'No. You can import contacts from a file and sync them with your phone, but Lifebase does not collect LinkedIn, email or message history.',
      ],
    ],
    sources: [
      ['Dex pricing', 'https://getdex.com/pricing/'],
      ['Dex MCP server', 'https://getdex.com/docs/ai/mcp-server'],
      ['Dex contact sync', 'https://getdex.com/integrations/two-way-sync/'],
      ['Dex data export', 'https://getdex.com/docs/workflows/export'],
    ],
  },
  {
    slug: 'affine',
    verified: 'December 2026',
    group: 'All-in-one workspaces',
    name: 'AFFiNE',
    heading: 'An AFFiNE alternative for everyday life',
    title: 'Self-hosted AFFiNE alternative · Lifebase',
    description:
      'Lifebase is an open source, self-hosted AFFiNE alternative for personal life. Keep notes, tasks, people and money together, and sync them with your phone’s apps.',
    answer:
      'Lifebase and AFFiNE both put documents and databases in one workspace you can host yourself. AFFiNE is the stronger choice for whiteboards and visual thinking, with native apps. Lifebase covers more of everyday life: contacts, finance, recipes, trips and home inventory come built in, and calendars, reminders and contacts sync with your phone.',
    reasons: [
      [
        'More than documents and whiteboards',
        'Start with modules for people, tasks, money, travel, recipes and your home. They share one database, so a trip can link to its people, bookings and costs.',
        'modules',
      ],
      [
        'Your phone’s own apps stay in sync',
        'Lifebase is an Exchange, CalDAV and CardDAV server. Edit an event, reminder or contact on your phone and it changes in Lifebase.',
        'iphone',
      ],
      [
        'Reuse features without code',
        'You can add the recipe timer to an inspection checklist, save the result as a component and use it in another collection.',
        'modules',
      ],
      [
        'The whole server is AGPL-3.0',
        'Every part of Lifebase has the same open source license. AFFiNE’s server code has separate license terms from the rest of its repository.',
        'license',
      ],
    ],
    stay: [
      'You think on a whiteboard and want documents, drawings and slides on one canvas.',
      'You want native desktop and mobile apps, or a hosted service.',
      'Your team writes together in real time.',
    ],
    rows: [
      [
        'Made for',
        'One person, a household or a small group',
        'Individuals and teams who write, draw and plan',
      ],
      ['Hosting', 'Your own server', 'AFFiNE Cloud, your own server or local desktop use'],
      ['Source code', 'Open source, AGPL-3.0', 'Mostly MIT, with separate terms for server code'],
      ['Whiteboard', 'Canvas view for arranging records', 'Full whiteboard with drawing and slides'],
      [
        'Database views',
        'Table, list, board, calendar, gallery, timeline, graph and canvas',
        'Table, Kanban and calendar',
      ],
      [
        'Calendar',
        'Runs its own calendar server for your phone',
        'Links Google and CalDAV calendars to its journal',
      ],
      ['Contacts and finance', 'Built in', 'Build it yourself'],
      ['AI agents', 'Built-in MCP server for every module', 'Built-in MCP server for documents'],
      ['Apps', 'Browser and installable web app', 'Web, Windows, macOS, Linux, iPhone and Android'],
    ],
    move: [
      'Export the pages you want to keep from AFFiNE as Markdown.',
      'In Lifebase, open Settings → Import & export and import a few files first.',
      'Check headings, links and images. Whiteboards don’t transfer, so export any you need as images and attach them.',
    ],
    questions: [
      [
        'Does Lifebase have a whiteboard like AFFiNE?',
        'No. Its Canvas view arranges records you already have. For drawing and freeform boards, AFFiNE is the better choice.',
      ],
      [
        'Can AFFiNE sync with a calendar?',
        'Yes. AFFiNE’s server can link Google and CalDAV calendars. Lifebase works the other way: your phone connects to Lifebase, which is the calendar and contacts server.',
      ],
    ],
    sources: [
      ['AFFiNE overview', 'https://github.com/toeverything/AFFiNE#readme'],
      ['AFFiNE license', 'https://github.com/toeverything/AFFiNE/blob/canary/LICENSE'],
      ['AFFiNE plans', 'https://affine.pro/pricing'],
      [
        'AFFiNE calendar connections',
        'https://github.com/toeverything/AFFiNE/tree/canary/packages/backend/server/src/plugins/calendar',
      ],
      [
        'AFFiNE database views',
        'https://github.com/toeverything/AFFiNE/tree/canary/blocksuite/affine/data-view/src/view-presets',
      ],
      [
        'AFFiNE MCP server',
        'https://github.com/toeverything/AFFiNE/tree/canary/packages/backend/server/src/plugins/copilot/mcp',
      ],
    ],
  },
  {
    slug: 'memos',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'Memos',
    heading: 'A Memos alternative with room for the rest of your life',
    title: 'Self-hosted Memos alternative · Lifebase',
    description:
      'Lifebase is a self-hosted Memos alternative for when quick notes aren’t enough. Capture a thought, then link it to tasks, people, events and projects.',
    answer:
      'Memos is a light, quick place to write short notes in a timeline. Lifebase also captures quick notes, but every note can have properties, links and views, and it sits beside your tasks, contacts, calendar and finances. Choose Memos for simplicity. Choose Lifebase when your notes keep turning into things you need to organize.',
    reasons: [
      [
        'Notes can become something more',
        'Capture a thought, then turn it into a task, link it to a person or add it to a project. Memos connects notes with tags and links.',
        'organize',
      ],
      [
        'Search by meaning runs on your server',
        'The search model is bundled and needs no API key. Memos is adding search by meaning in its 26.12 release candidate, using an AI provider you choose.',
        'ai',
      ],
      [
        'It reaches your phone’s own apps',
        'Sync iPhone Notes, Reminders, Calendar and Contacts through one Exchange account.',
        'iphone',
      ],
      [
        'Add only what you need',
        'Disable the modules you don’t use. You can combine features from different modules into your own collection without code.',
        'modules',
      ],
    ],
    stay: [
      'You want one small container that stores its data in a single folder.',
      'A chronological stream of short notes is all you need.',
      'You want to publish short posts from your notes.',
    ],
    rows: [
      ['Made for', 'Organizing notes and the rest of your life', 'Capturing everyday thoughts'],
      ['Hosting', 'Your own server with PostgreSQL', 'Your own server, with SQLite by default'],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, MIT'],
      [
        'Organization',
        'Typed properties, relations, folders and eight views',
        'Timeline, tags and saved views',
      ],
      [
        'Search by meaning',
        'Built in, runs locally',
        'In 26.12 release candidates, with your AI provider',
      ],
      ['AI agents', 'Built-in MCP server for every module', 'Built-in MCP server for memos'],
      ['Tasks, calendar and contacts', 'Built in, with phone sync', 'Not its purpose'],
      ['Web clipper', 'No browser extension', 'Chrome and Firefox'],
    ],
    move: [
      'As a Memos administrator, open Settings → Export & Import and choose Export memos.',
      'Unpack the ZIP, then import its Markdown files into Lifebase from Settings → Import & export.',
      'Check dates, tags and attachments on a few notes. Memos stores some of these details in separate JSON files, which Lifebase doesn’t read.',
    ],
    questions: [
      [
        'Is Lifebase as light as Memos?',
        'No. Memos can run as a single container with SQLite. Lifebase needs PostgreSQL and more memory because it includes search, sync and many more kinds of records.',
      ],
      [
        'Can I still write quick notes?',
        'Yes. Quick capture saves a note without choosing where it belongs, and you can sort it later from the Inbox.',
      ],
    ],
    sources: [
      ['Memos overview', 'https://github.com/usememos/memos#readme'],
      ['Memos export and import', 'https://usememos.com/docs/usage/export-import'],
      ['Memos AI settings', 'https://usememos.com/docs/admin/instance-settings'],
      ['Memos MCP server', 'https://usememos.com/docs/integrations/mcp'],
    ],
  },
  {
    slug: 'plane',
    verified: 'December 2026',
    group: 'Databases and projects',
    name: 'Plane',
    heading: 'A Plane alternative for personal projects',
    title: 'Self-hosted Plane alternative for personal projects · Lifebase',
    description:
      'Lifebase is a self-hosted Plane alternative for personal and household projects. Plan tasks beside your notes, calendar, contacts and money, without team overhead.',
    answer:
      'Plane is project management software for teams, with work items, cycles, modules and analytics. Lifebase suits projects in your own life, such as a renovation, a move or a job search, where tasks sit beside notes, people, events and costs. It doesn’t replace Plane for a software team that plans in sprints.',
    reasons: [
      [
        'Projects connect to the rest of your life',
        'Link a renovation task to the contractor, the quote, the appointment and the expense. They are all records in the same workspace.',
        'organize',
      ],
      [
        'Tasks appear on your phone',
        'Sync tasks with your phone’s reminders app, and events with its calendar.',
        'iphone',
      ],
      [
        'Shape it to your project',
        'Add properties and views to any collection. You can also reuse checklists, timers and other features as components.',
        'modules',
      ],
      [
        'Notes and search are included',
        'Write full documents and find them by meaning, with a search model that runs on your server.',
        'ai',
      ],
    ],
    stay: [
      'Your team plans in cycles and needs burn-down charts, estimates or intake.',
      'You are replacing Jira or Linear at work.',
      'You want a hosted service with paid support.',
    ],
    rows: [
      ['Made for', 'One person, a household or a small group', 'Teams managing projects'],
      ['Hosting', 'Your own server', 'Plane Cloud or your own server'],
      [
        'Source code',
        'Open source, AGPL-3.0',
        'Community Edition is AGPL-3.0. Plane also sells a Commercial Edition',
      ],
      [
        'Task views',
        'Table, list, board, calendar and timeline',
        'List, board, calendar, table and Gantt',
      ],
      ['Sprints and burn-down charts', 'No', 'Yes, as cycles'],
      ['Documents', 'Every record is a document', 'Pages, with a wiki on paid plans'],
      ['AI agents', 'Built-in MCP server for every module', 'Official MCP server for projects'],
      ['Contacts, finance and home records', 'Built in', 'Not its purpose'],
    ],
    move: [
      'Export your work items from Plane as CSV.',
      'In Lifebase, open Settings → Import & export and import a few rows into Tasks.',
      'Map status, priority and due dates, then link tasks to their projects. Cycles, estimates and activity history don’t have a direct match.',
    ],
    questions: [
      [
        'Can Lifebase replace Plane at work?',
        'Usually not. Plane is built for teams and does much more for planning and reporting. Lifebase fits personal and household projects.',
      ],
      [
        'Does Lifebase have boards and due dates?',
        'Yes. Tasks have a status, priority, due date, project and repeat schedule, and you can view them as a table, list, board, calendar or timeline.',
      ],
    ],
    sources: [
      ['Plane overview', 'https://github.com/makeplane/plane#readme'],
      ['Plane plans', 'https://plane.so/pricing'],
      ['Plane MCP server', 'https://developers.plane.so/dev-tools/mcp-server'],
      [
        'Plane work item export',
        'https://github.com/makeplane/plane/blob/preview/apps/api/plane/bgtasks/export_task.py',
      ],
    ],
  },
  {
    slug: 'joplin',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'Joplin',
    heading: 'A Joplin alternative that organizes more than notes',
    title: 'Self-hosted Joplin alternative · Lifebase',
    description:
      'Lifebase is a self-hosted Joplin alternative with databases, tasks, a personal CRM and phone calendar sync. See what you gain and when Joplin is the better choice.',
    answer:
      'Joplin is a private, offline-first notes app with native apps and end-to-end encrypted sync. Lifebase is a wider workspace on your own server, where notes share a database with tasks, people, events and finances. Choose Joplin if encrypted notes on every device matter most. Choose Lifebase to replace several apps with one.',
    reasons: [
      [
        'Notes with structure',
        'Give notes typed properties and relations, then view them as a table, board, calendar or timeline.',
        'organize',
      ],
      [
        'It works with the apps already on your phone',
        'Sync iPhone Notes, Reminders, Calendar and Contacts through one Exchange account.',
        'iphone',
      ],
      [
        'One server for people and AI agents',
        'Agents connect to your server from anywhere you allow. Joplin’s MCP server runs inside its desktop app on your computer.',
        'api',
      ],
      [
        'Build the collection you need',
        'Use modules for recipes, trips, inventory and more. You can mix their features into your own collections without code.',
        'modules',
      ],
    ],
    stay: [
      'You need end-to-end encrypted sync.',
      'You want native apps that keep every note available offline.',
      'You want to sync through Dropbox, OneDrive, WebDAV or S3 instead of running a server.',
    ],
    rows: [
      ['Made for', 'Notes and the rest of your life', 'Private notes and to-dos'],
      ['Hosting', 'Your own server', 'Your devices, with a choice of sync services'],
      [
        'Source code',
        'Open source, AGPL-3.0',
        'Apps are AGPL-3.0. Joplin Server has a personal use license',
      ],
      ['Apps', 'Browser and installable web app', 'Windows, macOS, Linux, iPhone, Android and terminal'],
      ['Offline', 'Encrypted copy of chosen collections in the browser', 'Every note on every device'],
      ['End-to-end encryption', 'No. Your server can read your data', 'Yes'],
      ['Search by meaning', 'Built in, runs on your server', 'Built in on most desktops, runs locally'],
      ['Databases and views', 'Typed properties and eight views', 'Notebooks and tags'],
      ['Calendar and contacts', 'Built in, with phone sync', 'To-dos with alarms'],
    ],
    move: [
      'In Joplin’s desktop app, export your notebooks as Markdown with their attachments.',
      'ZIP the folder and import it in Lifebase from Settings → Import & export.',
      'Check a nested notebook, an internal link and an image. Keep a JEX export as your original backup.',
    ],
    questions: [
      [
        'Is Lifebase end-to-end encrypted like Joplin?',
        'No. Your Lifebase server reads your records to search and sync them. Joplin is the better choice if the server must not be able to read your notes.',
      ],
      ['Can I import a JEX file?', 'No. Export Markdown from Joplin instead.'],
    ],
    sources: [
      ['Joplin sync', 'https://joplinapp.org/help/apps/sync/'],
      ['Joplin import and export', 'https://joplinapp.org/help/apps/import_export/'],
      ['Joplin semantic search', 'https://joplinapp.org/help/apps/ai_semantic_search'],
      ['Joplin MCP server', 'https://joplinapp.org/help/apps/ai_mcp'],
      [
        'Joplin Server license',
        'https://github.com/laurent22/joplin/blob/dev/packages/server/LICENSE.md',
      ],
    ],
  },
  {
    slug: 'siyuan',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'SiYuan',
    heading: 'A SiYuan alternative for notes, people and plans',
    title: 'Self-hosted SiYuan alternative · Lifebase',
    description:
      'Lifebase is a self-hosted SiYuan alternative that adds a personal CRM, finance and phone sync to linked notes. Compare hosting, sync, databases and AI access.',
    answer:
      'SiYuan and Lifebase both combine linked documents, databases and AI agent access in software you can host yourself. SiYuan goes deeper on writing and study, with block references, flashcards, PDF annotation and native apps. Lifebase goes wider, with built-in contacts, finance, travel and home records and a sync server for your phone.',
    reasons: [
      [
        'Sync is part of the server',
        'Browsers and phone apps use the same Lifebase server at no extra cost. SiYuan’s sync between devices is a paid feature.',
        'devices',
      ],
      [
        'Made for a household too',
        'Create accounts, share pages and limit access by collection or field.',
        'sharing',
      ],
      [
        'Calendars and contacts included',
        'Exchange, CalDAV and CardDAV connect Lifebase to your phone’s own apps.',
        'iphone',
      ],
      [
        'Modules instead of a blank database',
        'Start with ready-made collections. You can recombine their features and save them as versioned components.',
        'modules',
      ],
    ],
    stay: [
      'You work with individual blocks, embedded queries and very long documents.',
      'You study with flashcards or annotate PDFs.',
      'You want native apps that work offline without a server.',
    ],
    rows: [
      ['Made for', 'Organizing your life', 'Personal knowledge management'],
      ['Hosting', 'Your own server', 'Your devices, or a Docker server used from a browser'],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, AGPL-3.0, with some paid features'],
      [
        'Apps',
        'Browser and installable web app',
        'Windows, macOS, Linux, iPhone, Android and HarmonyOS',
      ],
      ['Sync', 'Included with your server', 'Paid, through S3, WebDAV or SiYuan’s cloud'],
      ['Links', 'Pages, headings and blocks, with backlinks', 'Blocks and documents, with backlinks'],
      [
        'Database views',
        'Table, list, board, calendar, gallery, timeline, graph and canvas',
        'Table, gallery, Kanban and calendar',
      ],
      ['AI agents', 'Built-in MCP server', 'Built-in MCP server'],
      ['Contacts and finance', 'Built in', 'Build it yourself'],
    ],
    move: [
      'Export your notebooks from SiYuan as Markdown with their assets.',
      'Import the ZIP in Lifebase from Settings → Import & export.',
      'Check block references, embedded queries and databases. Recreate the queries as saved views.',
    ],
    questions: [
      [
        'Is SiYuan free?',
        'Local use is free. Syncing through your own storage or SiYuan’s cloud needs a paid license. Lifebase has no paid version, but you pay for the server you run it on.',
      ],
      ['Does Lifebase have flashcards?', 'No. SiYuan is the better choice for spaced repetition.'],
    ],
    sources: [
      ['SiYuan overview', 'https://github.com/siyuan-note/siyuan#readme'],
      ['SiYuan pricing', 'https://b3log.org/siyuan/en/pricing.html'],
      ['SiYuan database views', 'https://github.com/siyuan-note/siyuan/tree/master/kernel/av'],
      ['SiYuan MCP server', 'https://github.com/siyuan-note/siyuan/tree/master/kernel/mcp'],
    ],
  },
  {
    slug: 'logseq',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'Logseq',
    heading: 'A Logseq alternative with a server and phone sync',
    title: 'Self-hosted Logseq alternative · Lifebase',
    description:
      'Lifebase is a self-hosted Logseq alternative with linked notes, typed records, a personal CRM and phone sync. See how it differs from Logseq’s outliner and graphs.',
    answer:
      'Logseq is an outliner: you write bullet points in a daily journal and connect them with links and tags. Lifebase uses full documents with typed properties, linked to tasks, people, events and money. Choose Logseq if you think in outlines on your own computer. Choose Lifebase for one server that your browser, phone and AI agents all use.',
    reasons: [
      [
        'Structure from the start',
        'Tasks, people, trips and recipes already have useful properties and views. In Logseq you create your own with tags and properties.',
        'modules',
      ],
      [
        'Sync without another service',
        'Every browser and phone uses your server. Logseq’s database sync is for paying supporters, or you can host it yourself.',
        'devices',
      ],
      [
        'Your phone’s own apps work',
        'Edit reminders, events and contacts in the apps already on your phone.',
        'iphone',
      ],
      [
        'Reusable building blocks',
        'You can save properties and tools as a component, place it in several collections and choose when to update each one.',
        'modules',
      ],
    ],
    stay: [
      'You think in nested bullet points and a daily journal.',
      'You want notes on your own computer with no server.',
      'You rely on Logseq’s plugins, flashcards or PDF annotation.',
    ],
    rows: [
      ['Made for', 'Organizing your life', 'Outlining and connected notes'],
      ['Hosting', 'Your own server', 'Your computer, with optional sync'],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, AGPL-3.0'],
      ['Writing', 'Documents with headings and blocks', 'Outlines of linked blocks'],
      [
        'Structured data',
        'Typed properties and eight views',
        'Tags with properties, shown as a table, list or gallery',
      ],
      ['Sync', 'Included with your server', 'For paying supporters, or self-hosted'],
      ['AI agents', 'Built-in MCP server', 'Optional MCP server in the desktop app or CLI'],
      ['Calendar and contacts sync', 'Exchange, CalDAV and CardDAV', 'Not a listed feature'],
      ['Status', 'Release candidate', 'The database version is described as beta'],
    ],
    move: [
      'For a Markdown graph, ZIP its folder. For a database graph, open the three-dot menu and choose Export graph → Export as standard Markdown.',
      'Import it in Lifebase from Settings → Import & export.',
      'Check journals, block references and tasks. Logseq’s Markdown export leaves out block properties, so re-add the ones you need.',
    ],
    questions: [
      [
        'Does Lifebase work like an outliner?',
        'Not in the same way. It has lists and links to blocks, but the main unit is a document. Logseq is better if every thought should be a bullet point.',
      ],
      [
        'What is the Logseq database version?',
        'It stores a graph in a database instead of Markdown files and adds typed properties and table views. Logseq describes it as beta and recommends backups.',
      ],
    ],
    sources: [
      ['Logseq overview', 'https://github.com/logseq/logseq#readme'],
      ['Logseq database version', 'https://github.com/logseq/docs/blob/master/db-version.md'],
      ['Logseq database changes', 'https://github.com/logseq/docs/blob/master/db-version-changes.md'],
    ],
  },
  {
    slug: 'outline',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'Outline',
    heading: 'An Outline alternative for a personal or family wiki',
    title: 'Self-hosted Outline alternative for home · Lifebase',
    description:
      'Lifebase is an open source Outline alternative for a personal or family wiki. Sign in without an outside provider and keep tasks, people and records beside documents.',
    answer:
      'Outline is a polished wiki for teams that write together. Lifebase works as a personal or family wiki that also holds tasks, contacts, calendars and records with their own properties. It has built-in accounts, so you don’t need a separate sign-in provider. For a company knowledge base, Outline is the better choice.',
    reasons: [
      [
        'Accounts are built in',
        'Create an administrator and invite your household. Outline asks you to set up a sign-in provider such as Google, Slack, Microsoft or OpenID Connect.',
        'accounts',
      ],
      [
        'A wiki that can hold data',
        'Any document can have dates, amounts, people and relations, and appear in a table, board or calendar.',
        'organize',
      ],
      [
        'Open source license',
        'Lifebase is AGPL-3.0. Outline uses the Business Source License, which limits offering it as a commercial service and changes to Apache 2.0 later.',
        'license',
      ],
      [
        'Extend it without code',
        'Enable modules for the rest of your household. You can combine their features into new collections.',
        'modules',
      ],
    ],
    stay: [
      'Several people edit the same page at once.',
      'Your company needs a team wiki with paid support.',
      'You want a hosted service.',
    ],
    rows: [
      ['Made for', 'A person, household or small group', 'Teams'],
      ['Hosting', 'Your own server', 'Outline’s cloud or your own server'],
      ['Source code', 'Open source, AGPL-3.0', 'Source available, Business Source License 1.1'],
      ['Self-hosted price', 'Free', 'Free Community Edition, with paid editions'],
      ['Sign-in', 'Built-in accounts, passkeys or OpenID Connect', 'Needs an authentication provider'],
      [
        'Working together',
        'Page sharing, comments and permissions',
        'Real-time editing, comments and groups',
      ],
      ['Structured data', 'Typed properties and eight views', 'Documents in collections'],
      ['AI agents', 'Built-in MCP server for every module', 'Built-in MCP server for documents'],
      ['Tasks, calendar and contacts', 'Built in, with phone sync', 'Not its purpose'],
    ],
    move: [
      'As an Outline administrator, open Settings → Export and choose Markdown.',
      'Import the ZIP in Lifebase from Settings → Import & export.',
      'Check nested documents, links and images, then set who can open each area.',
    ],
    questions: [
      [
        'Is Outline open source?',
        'Its source code is public under the Business Source License 1.1, which isn’t an open source license. Each version changes to Apache 2.0 on a set date.',
      ],
      [
        'Can Lifebase replace a company wiki?',
        'It can hold shared documents, but Outline is built for teams that edit together. Lifebase is designed for a person, household or small group.',
      ],
    ],
    sources: [
      ['Outline license', 'https://github.com/outline/outline/blob/main/LICENSE'],
      ['Outline plans', 'https://www.getoutline.com/pricing'],
      [
        'Outline server requirements',
        'https://docs.getoutline.com/s/hosting/doc/requirements-ULdYnwi4wG',
      ],
      ['Outline export', 'https://docs.getoutline.com/s/guide/doc/export-data-Da6C7HqL8M'],
      ['Outline MCP server', 'https://github.com/outline/outline/tree/main/server/mcp'],
    ],
  },
  {
    slug: 'trilium',
    verified: 'December 2026',
    group: 'Notes and wikis',
    name: 'Trilium',
    heading: 'A Trilium Notes alternative for more than a knowledge base',
    title: 'Self-hosted Trilium Notes alternative · Lifebase',
    description:
      'Lifebase is a self-hosted Trilium Notes alternative with a personal CRM, finance and phone sync. Compare it with TriliumNext on notes, collections, AI and offline use.',
    answer:
      'Trilium Notes, now developed as TriliumNext, is a deep personal knowledge base with a note tree, scripting and offline desktop apps. Lifebase covers notes less deeply but adds ready-made contacts, finance, travel and home records, plus a sync server for your phone’s calendar, reminders and contacts.',
    reasons: [
      [
        'Everyday records are ready to use',
        'People, tasks, trips, recipes and spending have their own properties and tools. In Trilium you build these with attributes, templates and scripts.',
        'modules',
      ],
      [
        'Customize without scripting',
        'Administrators can combine features into components and reuse them. Trilium offers more power if you want to write code.',
        'modules',
      ],
      [
        'Your phone’s calendar and contacts',
        'Exchange, CalDAV and CardDAV sync work with the apps already on your phone.',
        'iphone',
      ],
      [
        'Search by meaning, without a provider',
        'A bundled model runs on your server, so you can find a note without its exact words.',
        'ai',
      ],
    ],
    stay: [
      'You want one very large note tree where a note can live in several places.',
      'You write scripts and widgets for your notes.',
      'You want an offline desktop app or per-note encryption.',
    ],
    rows: [
      ['Made for', 'Organizing your life', 'Large personal knowledge bases'],
      ['Hosting', 'Your own server', 'Your computer, with an optional sync server'],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, AGPL-3.0'],
      ['Apps', 'Browser and installable web app', 'Windows, macOS, Linux and Android, plus mobile web'],
      [
        'Views',
        'Table, list, board, calendar, gallery, timeline, graph and canvas',
        'Calendar, table, Kanban, map and presentation',
      ],
      ['Customization', 'Reusable features and modules, no code', 'Attributes, templates and scripts'],
      ['Reminders', 'Built in, and sync with your phone', 'Built in, shown on each device'],
      ['AI agents', 'Built-in MCP server', 'Built-in MCP server, off by default'],
      ['Note encryption', 'No per-note encryption', 'Protected notes'],
    ],
    move: [
      'In Trilium, right-click the top note, choose Export, then This note & subnotes → Text as Markdown.',
      'Import the ZIP in Lifebase from Settings → Import & export.',
      'Check the folder tree, links and images. Scripts, cloned notes and protected notes need separate attention.',
    ],
    questions: [
      [
        'What is the difference between Trilium and TriliumNext?',
        'TriliumNext is the community project that continues the original Trilium Notes. The app is still called Trilium Notes.',
      ],
      [
        'Can Lifebase run Trilium scripts?',
        'No. Lifebase uses modules, automation rules and an API instead. Keep Trilium if your scripts are central to how you work.',
      ],
    ],
    sources: [
      ['Trilium overview', 'https://github.com/TriliumNext/Trilium#readme'],
      ['Trilium collections', 'https://docs.triliumnotes.org/user-guide/collections'],
      ['Trilium MCP server', 'https://docs.triliumnotes.org/user-guide/llm/mcp'],
      [
        'Trilium export',
        'https://github.com/TriliumNext/Trilium/blob/main/docs/User%20Guide/User%20Guide/Basic%20Concepts%20and%20Features/Import%20%26%20Export.md',
      ],
    ],
  },
  {
    slug: 'nextcloud',
    verified: 'December 2026',
    group: 'People, files and calendars',
    name: 'Nextcloud',
    heading: 'A Nextcloud alternative for notes, tasks and contacts',
    title: 'Nextcloud alternative for notes, calendar and contacts · Lifebase',
    description:
      'Lifebase can replace Nextcloud’s calendar, contacts, tasks and notes with one linked workspace. Keep Nextcloud for file sync, office documents, mail and calls.',
    answer:
      'Lifebase can replace the personal organizing side of Nextcloud: calendar, contacts, tasks, boards and notes. In Nextcloud these are separate apps. In Lifebase they are linked records in one database, with search by meaning across them. Lifebase doesn’t sync files or replace Nextcloud’s office, mail and call apps, and you can run both.',
    reasons: [
      [
        'Everything can link to everything',
        'Open a person to see their events, tasks and notes together. You don’t need to move between separate apps.',
        'organize',
      ],
      [
        'One Exchange account on iPhone',
        'Notes, Reminders, Calendar and Contacts sync through a single account. CalDAV and CardDAV work too.',
        'iphone',
      ],
      [
        'Search by meaning on modest hardware',
        'The bundled model runs without a graphics card. Nextcloud’s Context Chat asks for at least 12 GB of memory when it runs without one.',
        'ai',
      ],
      [
        'Add a new kind of record without another app',
        'You can build a collection from existing features instead of installing and updating a separate app for it.',
        'modules',
      ],
    ],
    stay: [
      'You mainly need file sync and sharing across computers and phones.',
      'You edit office documents, read mail or make video calls in it.',
      'You need an established platform for an organization, with paid support.',
    ],
    rows: [
      ['Made for', 'Organizing your life', 'File sync, sharing and teamwork'],
      ['Hosting', 'Your own server', 'Your own server or a hosting provider'],
      ['Source code', 'Open source, AGPL-3.0', 'Open source, AGPL-3.0'],
      ['Files', 'Attachments on records', 'Full file sync and sharing'],
      ['Calendar and contacts', 'CalDAV, CardDAV and Exchange ActiveSync', 'CalDAV and CardDAV'],
      ['Tasks and boards', 'Linked to notes, people and projects', 'Separate Tasks and Deck apps'],
      ['Search by meaning', 'Built in', 'Optional Context Chat app'],
      ['AI agents', 'Built-in MCP server', 'MCP server in the Context Agent app'],
      ['Office, mail and calls', 'No', 'Available as apps'],
    ],
    move: [
      'Export each address book from Contacts settings as vCard and each calendar as an .ics file. Copy your notes as Markdown files.',
      'In Lifebase, open Settings → Import & export and import a small calendar and a few contacts first.',
      'Connect one phone to Lifebase and check the results before you turn off Nextcloud’s calendar and contacts sync. Otherwise you may see duplicates.',
    ],
    questions: [
      [
        'Can Lifebase replace Nextcloud completely?',
        'Only if you use it for calendar, contacts, tasks and notes. Lifebase stores attachments but doesn’t sync folders between computers.',
      ],
      [
        'Can I run Lifebase and Nextcloud together?',
        'Yes. Keep files in Nextcloud and personal records in Lifebase. Choose one of them as the calendar and contacts account on your phone.',
      ],
    ],
    sources: [
      ['Nextcloud overview', 'https://github.com/nextcloud/server#readme'],
      ['Nextcloud Groupware', 'https://nextcloud.com/groupware/'],
      [
        'Nextcloud Context Chat requirements',
        'https://docs.nextcloud.com/server/latest/admin_manual/ai/app_context_chat.html',
      ],
      [
        'Nextcloud MCP server',
        'https://docs.nextcloud.com/server/latest/admin_manual/ai/app_context_agent.html',
      ],
    ],
  },
] as const satisfies readonly Alternative[]

export type AlternativeSlug = (typeof original)[number]['slug'] | (typeof comparisons)[number]['slug']
export const alternatives: readonly (Alternative & { slug: AlternativeSlug })[] = [
  ...comparisons,
  ...original,
]
