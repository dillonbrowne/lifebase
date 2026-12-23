import type { Slug } from './guides'

// Check each source before changing a claim about another product.
export const checked = 'December 2026'
type Alternative = {
  slug: string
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
export const alternatives: readonly Alternative[] = [
  {
    slug: 'notion',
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
      ['Notion offline pages', 'https://www.notion.com/help/use-pages-offline'],
      ['Notion Calendar', 'https://www.notion.com/help/manage-your-calendars-and-events'],
      ['Notion MCP', 'https://www.notion.com/help/notion-mcp'],
    ],
  },
  {
    slug: 'obsidian',
    name: 'Obsidian',
    heading: 'An open source Obsidian alternative with a real database',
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
      ['Offline', 'Encrypted copy of chosen collections, plain-text edits', 'Everything, always'],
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
        'Will I lose my Markdown?',
        'No. You can write in Markdown and export the workspace as Markdown with attachments at any time.',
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
      'In Airtable, open each table’s grid view and download it as CSV.',
      'In Lifebase, create or install a matching collection, then import the CSV.',
      'Check dates, amounts and the destination collection on a small file first. Recreate linked records and formulas after the import.',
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
      'Create or install a matching collection in Lifebase, then import the CSV.',
      'Check a few records, then recreate relations, formulas and saved views.',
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
        'It reaches your phone’s own apps',
        'One Exchange account syncs Notes, Reminders, Calendar and Contacts on an iPhone.',
        'iphone',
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
        'People and money are included',
        'Use contacts, finance, recipes and other built-in modules instead of building each database.',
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
      ['Apps', 'Browser and installable web app', 'Windows, macOS, Linux, iPhone, Android and web'],
      ['AI agents', 'Built-in MCP server', 'MCP server included with self-hosting'],
      ['Personal CRM', 'Built in', 'Build it yourself'],
    ],
    move: [
      'Export documents from AppFlowy as Markdown and databases as CSV.',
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
      ['AppFlowy pricing', 'https://appflowy.com/pricing'],
    ],
  },
  {
    slug: 'capacities',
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
]
