import { doc } from './product'
export const features = [
  [
    'Capture and writing',
    'workflows',
    [
      [
        'Quick capture',
        'Keyboard shortcuts, Inbox, daily journal, local drafts and send after reconnecting.',
      ],
      [
        'Rich documents',
        'Slash commands, Markdown source, attachments, covers, nested pages and embedded views.',
      ],
      [
        'Links',
        'Wiki links, aliases, heading and block links, backlinks, mentions and named relationships with date ranges.',
      ],
      [
        'Editing history',
        'Autosave, conflict comparison, save as a copy, revision restore and reversible trash.',
      ],
    ],
  ],
  [
    'Databases and views',
    'organize',
    [
      [
        'Custom collections',
        'Stable field keys, typed properties, formulas, rollups, default content, page sections and layout order.',
      ],
      [
        'Planning',
        'Group boards by status, reschedule by drag, switch between calendar ranges and save relative date filters.',
      ],
      [
        'Navigation',
        'Folder paths, hierarchy, relation pickers, graph exploration, canvas positioning and pinned views.',
      ],
      [
        'Editing at scale',
        'Resize columns, use keyboard navigation and change up to 100 table rows together.',
      ],
      [
        'Personal settings',
        'Home widgets, cover visibility, shortcuts, resizable panes, color or monochrome themes and custom accents.',
      ],
    ],
  ],
  [
    'Sharing and identity',
    'accounts',
    [
      [
        'Sign-in',
        'Passkeys, email links, optional passwords, single-use recovery codes and OpenID Connect with group mapping.',
      ],
      [
        'Collaboration',
        'Personal and shared workspaces, invitations, groups, spaces, guests, comments and assignments.',
      ],
      [
        'Page access',
        'Private by default, inherited access, cross-workspace grants and expiring read-only links.',
      ],
      [
        'Permissions',
        'Versioned profiles, field restrictions, explicit denials, service accounts, access inspector and audit history.',
      ],
    ],
  ],
  [
    'Search and automation',
    'ai',
    [
      [
        'Hybrid search',
        'Text, tags, property filters, trigram matching and local semantic search with PostgreSQL and pgvector.',
      ],
      [
        'Ask AI',
        'Retrieve excerpts locally. Connect Ollama, OpenAI, OpenRouter or a compatible provider for generated answers.',
      ],
      [
        'Agents',
        'Manual, daily or weekly runs with limited permissions. Review proposals before applying individual changes.',
      ],
      [
        'Rules',
        'Trigger on creation, edits or a schedule. Set fields, apply tags, create linked tasks or repeat on completion.',
      ],
    ],
  ],
  [
    'Devices and portability',
    'iphone',
    [
      [
        'iPhone',
        'CalDAV calendars and reminders, CardDAV contacts, scoped app passwords, QR pairing and revocation.',
      ],
      [
        'Mobile access',
        'Home Screen installation, push notifications, Shortcuts, calendar subscriptions, ICS and VCF downloads.',
      ],
      [
        'Previews',
        'One Exchange account for Notes, Reminders, Calendar and Contacts. Optional IMAP Notes. Physical iPhone validation is pending.',
      ],
      [
        'Import and export',
        'Markdown vaults, Notion exports, CSV, vCard, iCalendar and Lifebase ZIP with JSON, attachments and an HTML reading copy.',
      ],
    ],
  ],
  [
    'Developers and operators',
    'api',
    [
      [
        'Integrations',
        'Versioned REST API, OpenAPI 3.1, Scalar, TypeScript SDK, CLI, scoped keys, MCP OAuth and optional sandboxed Code Mode.',
      ],
      [
        'Extensions',
        'Declarative JSON modules, TypeScript module SDK, field mappings and versioned schema review.',
      ],
      [
        'Deployment',
        'Docker Compose, one to five API replicas, independent workers, PostgreSQL job queue and optional memory or Valkey cache.',
      ],
      [
        'Durability',
        'Local, PostgreSQL or S3 attachments, scheduled snapshots, encrypted S3 copies, verification, restore to a new database and rollback.',
      ],
      [
        'Observability',
        'Readiness and health endpoints, System health, optional OpenTelemetry signals and Grafana dashboards.',
      ],
    ],
  ],
] as const
export const alternatives = [
  {
    name: 'Notion',
    fit: 'Choose Notion if you want a managed team wiki and shared project databases without maintaining a server.',
    sources: [
      ['Database views', 'https://www.notion.com/help/views-filters-and-sorts'],
      ['Exports', 'https://www.notion.com/help/export-your-content'],
      ['Offline pages', 'https://www.notion.com/help/use-pages-offline'],
    ],
  },
  {
    name: 'Obsidian',
    fit: 'Choose Obsidian if your notes need to be ordinary files you can edit offline with other tools.',
    sources: [
      ['Local files', 'https://obsidian.md/help/Files+and+folders/How+Obsidian+stores+data'],
      ['Bases', 'https://obsidian.md/help/bases'],
      ['Sync', 'https://obsidian.md/help/sync-notes'],
    ],
  },
  {
    name: 'Baserow',
    fit: 'Choose Baserow if your starting point is a relational table and you want to build forms and applications around it.',
    sources: [
      ['Self-hosting', 'https://baserow.io/docs/installation/install-with-docker'],
      ['Views', 'https://baserow.io/user-docs/overview-of-baserow-views'],
      ['Table exports', 'https://baserow.io/user-docs/export-tables'],
    ],
  },
] as const
type Cells<T extends readonly unknown[]> = { [K in keyof T]: string }
type Row = readonly [feature: string, guide: string, lifebase: string, ...Cells<typeof alternatives>]
export const comparison = [
  [
    'Hosting',
    doc('install'),
    'Your server with Docker Compose',
    'Managed cloud workspace',
    'Local vault on your devices',
    'Cloud or self-hosted',
  ],
  [
    'Primary record',
    doc('start'),
    'A document with typed fields and relations',
    'A page with blocks and database properties',
    'A Markdown file with properties',
    'A row with typed fields',
  ],
  [
    'Organizing work',
    doc('organize'),
    'Linked tasks, boards, calendar, timeline and graph',
    'Database views including board, calendar and timeline',
    'Bases over note properties, plus graph view',
    'Grid, gallery, forms, Kanban and calendar views',
  ],
  [
    'Across devices',
    doc('iphone'),
    'Browser, CalDAV and CardDAV. Exchange in preview',
    'Web, desktop and mobile apps with offline pages',
    'Local apps with optional Obsidian Sync or file sync',
    'Browser access to the same database',
  ],
  [
    'Moving data out',
    doc('workflows'),
    'Markdown, CSV, JSON, HTML and attachments in a ZIP',
    'HTML, Markdown and CSV exports',
    'Copy the vault and its attachments',
    'Table and view exports including CSV',
  ],
  [
    'Best fit',
    doc('modules'),
    'A private system for daily life and projects',
    'A hosted workspace for a team',
    'A file-based personal knowledge base',
    'Database-driven tools and forms',
  ],
] as const satisfies readonly Row[]
