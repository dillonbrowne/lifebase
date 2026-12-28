import { tools } from './ai'
import { syncColumns, syncMethods } from './features'
import type { Slug } from './guides'
import type { AlternativeSlug } from './alternatives'
import { workflows } from './workflows'

// Each entry creates a page, its Markdown copy, structured data and a sitemap entry.
export const topics = [
  'Self-hosting and data',
  'Projects and people',
  'Home and travel',
  'Health and cooking',
  'Phone sync',
  'AI and access',
] as const
export type UseCase = {
  topic: (typeof topics)[number]
  slug: string
  name: string
  heading: string
  title: string
  description: string
  answer: string
  images: readonly (readonly [file: string, alt: string])[]
  why: string
  points: readonly (readonly [title: string, body: string, guide: Slug])[]
  table?: {
    title: string
    head: readonly string[]
    rows: readonly (readonly string[])[]
  }
  start: string
  steps: readonly string[]
  guide: readonly [label: string, slug: Slug]
  limits: readonly string[]
  questions: readonly (readonly [question: string, answer: string])[]
  // Slugs from alternatives.ts
  related: readonly AlternativeSlug[]
}
export const useCases: readonly UseCase[] = [
  {
    topic: 'Phone sync',
    slug: 'iphone-sync',
    name: 'iPhone sync',
    heading: 'Sync iPhone notes, reminders, calendar and contacts to your own server',
    title: 'Self-hosted iPhone sync with Exchange ActiveSync · Lifebase',
    description:
      'Sync iPhone Notes, Reminders, Calendar and Contacts with a server you run. Lifebase includes an Exchange ActiveSync, CalDAV and CardDAV server. No extra app needed.',
    answer:
      'Lifebase includes its own Exchange ActiveSync server, so one account on your iPhone syncs Notes, Reminders, Calendar and Contacts with a server you run. You keep using Apple’s apps. You don’t need a Microsoft account, a mailbox or another app.',
    images: [['tasks.webp', 'Tasks in Lifebase with their status, due date and priority']],
    why: 'What you get',
    points: [
      [
        'One account for four apps',
        'Exchange support is already part of iOS. Add the account once, then choose which of the four apps to turn on.',
        'iphone',
      ],
      [
        'Changes go both ways',
        'Finish a reminder on your phone and the task is done in Lifebase. If a phone edit is out of date, Lifebase reports a conflict instead of overwriting newer work.',
        'iphone',
      ],
      [
        'More detail when you need it',
        'Add CalDAV for recurring events and alarms, or CardDAV for contact photos.',
        'devices',
      ],
      [
        'You control each connection',
        'Every phone gets its own password. Set each app to read only or edit, add an expiry date, or revoke access at any time.',
        'devices',
      ],
    ],
    table: {
      title: 'What each connection syncs',
      head: ['Connection', ...syncColumns],
      rows: syncMethods.map((cells) => cells.map((text) => text || 'Not included')),
    },
    start: 'Set up your iPhone',
    steps: [
      'Run Lifebase at an HTTPS address your phone can reach on port 443.',
      'In Lifebase, open Settings → Device sync → Service → One iPhone account, then choose the access for each app.',
      'Choose Create iPhone account and save the address and password it shows.',
      'On your iPhone, add a Microsoft Exchange account with that address. You can also scan the QR code in Lifebase to install a profile.',
      'Create new items in the Lifebase account. Items already in iCloud stay in iCloud.',
    ],
    guide: ['iPhone setup guide', 'iphone'],
    limits: [
      'Exchange carries plain-text notes, basic contact details and single events.',
      'Your iPhone checks for changes on its own schedule, so updates are not instant.',
      'Lifebase doesn’t send or receive email. Leave Mail off for this account.',
      'Android over Exchange is a preview. CalDAV and CardDAV with a sync app such as DAVx⁵ is the main route.',
    ],
    questions: [
      [
        'Can I sync Apple Notes with my own server?',
        'Yes, as plain text. Create the note in the Lifebase account in Notes and it syncs both ways. Drawings, attachments and formatting are not carried over.',
      ],
      [
        'Do I need Microsoft Exchange?',
        'No. Lifebase runs its own server that uses the same protocol. Your iPhone treats it as an Exchange account.',
      ],
      [
        'Does this replace iCloud?',
        'Only for the notes, reminders, events and contacts you keep in the Lifebase account. It doesn’t sync photos, files, passwords or device backups.',
      ],
      [
        'Can my phone sync away from home?',
        'Yes, if it can reach your server over HTTPS, either at a public address or through your own VPN.',
      ],
    ],
    related: ['nextcloud', 'joplin', 'todoist'],
  },
  {
    topic: 'AI and access',
    slug: 'ai-memory',
    name: 'AI memory',
    heading: 'Self-hosted memory for your AI agents',
    title: 'Self-hosted AI memory with MCP and pgvector · Lifebase',
    description:
      'Give AI assistants long-term memory on your own server. Lifebase has a built-in MCP server, local search by meaning with pgvector, and access limits for each agent.',
    answer:
      'Lifebase is a self-hosted memory your AI assistants can search, read and write over MCP. Memories are ordinary notes, tasks, people and other records that you can open and correct yourself. Search by meaning runs on your server with pgvector and a bundled model, with no API key.',
    images: [
      [
        'ai-search.webp',
        'AI and search settings, with the built-in offline search model on and chat turned off',
      ],
    ],
    why: 'Why use Lifebase for AI memory',
    points: [
      [
        'More than past conversations',
        'An assistant can use your projects, plans, contacts and trips, and the links between them.',
        'api',
      ],
      [
        'You can read and fix it',
        'Open anything an agent saved. Correct it, link it or restore an earlier version.',
        'start',
      ],
      [
        'Search stays on your server',
        'The bundled model works offline. Vectors sit beside your records in PostgreSQL, so there is no separate vector database.',
        'ai',
      ],
      [
        'Limits for each agent',
        'Choose the collections, fields and actions each one gets. Check the audit log or revoke access at any time.',
        'permissions',
      ],
    ],
    table: { title: 'What an assistant can do', head: ['MCP tool', 'What it does'], rows: tools },
    start: 'Connect an assistant',
    steps: [
      'Install Lifebase at an HTTPS address your assistant can reach.',
      'Open Settings → Connected apps and copy the MCP address.',
      'Add it to your assistant as a remote MCP server and sign in.',
      'Choose which collections it can use. Start with read-only access.',
      'Tell the assistant what to remember and which collection to save it in.',
    ],
    guide: ['MCP setup guide', 'api'],
    limits: [
      'Agents save a memory when they call a tool. Lifebase doesn’t extract facts from conversations by itself.',
      'What an assistant reads goes to the company that runs it. Local search doesn’t change that.',
      'An assistant with write access saves changes directly.',
      'Developers who need separate memory for each user of an app should look at Mem0.',
    ],
    questions: [
      [
        'Which assistants can use Lifebase as memory?',
        'Any assistant or coding tool that supports remote MCP servers over HTTP. It can sign in with OAuth or use an API key. Check your assistant’s documentation, since support can depend on your plan.',
      ],
      [
        'Can several agents share one memory?',
        'Yes. Connect each with its own access. They can share the same collections or be kept apart.',
      ],
      [
        'Do I need a GPU or an API key?',
        'No. The bundled search model needs neither. You only need a chat model if you want written answers inside Lifebase.',
      ],
      [
        'Can I use it only for agents?',
        'Yes. Agents can work through MCP or the API without you opening Studio day to day.',
      ],
    ],
    related: ['mem0', 'khoj', 'obsidian'],
  },
  {
    topic: 'Projects and people',
    slug: 'personal-crm',
    name: 'Personal CRM',
    heading: 'A self-hosted personal CRM for the people in your life',
    title: 'Self-hosted personal CRM, open source · Lifebase',
    description:
      'Remember birthdays, conversations and follow-ups with an open source personal CRM on your own server. Sync contacts with your phone and link people to plans and notes.',
    answer:
      'Lifebase is an open source personal CRM you host yourself. Record how you know someone, when you last spoke and when to follow up. Each person links to your meetings, trips, tasks and notes, and contacts sync with your phone.',
    images: [
      ['graph.webp', 'Graph view linking a person to a project, a reading list and yearly goals'],
    ],
    why: 'Keep up with people',
    points: [
      [
        'Remember to follow up',
        'Set a follow-up date or a repeating reminder. Home lists the follow-ups due in the next 30 days.',
        'start',
      ],
      [
        'See the whole story',
        'Link people to organizations, meetings, trips, projects and the books they recommended.',
        'organize',
      ],
      [
        'Keep contacts on your phone',
        'Sync names, numbers and birthdays with your phone’s contacts app. CardDAV adds photos and more details.',
        'devices',
      ],
      [
        'Track what matters to you',
        'Add your own properties and named relationships, such as “introduced by”, with start and end dates.',
        'modules',
      ],
    ],
    start: 'Start your personal CRM',
    steps: [
      'Export your contacts as a vCard (.vcf) file.',
      'In Lifebase, open Settings → Import & export and import a few people first.',
      'Open someone you want to stay in touch with. Add how you met and a follow-up date.',
      'Link them to a recent meeting, trip or project.',
      'Connect your phone so new contacts stay in sync.',
    ],
    guide: ['Your first project', 'start'],
    limits: [
      'Lifebase doesn’t read your email, calls or social networks to log conversations.',
      'It is made for personal relationships. There is no sales pipeline, quoting or email campaigns.',
      'Exchange syncs basic contact details. Use CardDAV for photos and several addresses.',
    ],
    questions: [
      [
        'What is a personal CRM?',
        'It’s an address book that also remembers context: how you know someone, what you talked about and when to get in touch again.',
      ],
      [
        'Can I import contacts from my phone or Google?',
        'Yes. Export them as a vCard file and import it. Lifebase can also read an outside vCard feed every 30 minutes.',
      ],
      [
        'Can my household share contacts?',
        'Yes. Use a shared workspace, or share individual people with view or edit access.',
      ],
    ],
    related: ['monica', 'dex', 'airtable'],
  },
  {
    topic: 'Home and travel',
    slug: 'home-inventory',
    name: 'Home inventory',
    heading: 'A self-hosted home inventory with barcode scanning',
    title: 'Self-hosted home inventory with barcode scanner · Lifebase',
    description:
      'Know what’s in every box. Scan barcodes with your phone or a USB reader, turn a photo into a list, and print QR labels. Open source and on your own server.',
    answer:
      'Lifebase keeps a home inventory on your own server. Scan a barcode with your phone or a USB reader, photograph an open box to list what’s inside, and print QR labels for your boxes. Nest items inside boxes, shelves and rooms, or keep one simple list.',
    images: [
      ['inventory-scan.webp', 'Scanning the barcode on a box of wood screws on a phone'],
      ['inventory-photo.webp', 'Reviewing a list of four items found in a photo, with a count for each'],
      ['inventory-label.webp', 'Printing a QR label for a box named Paint and tools'],
    ],
    why: 'Find things without opening every box',
    points: [
      [
        'Scan with what you have',
        'Use a phone camera, a USB reader or a photo of the barcode. Codes are read on your device.',
        'inventory',
      ],
      [
        'List a box from one photo',
        'An AI model you choose lists what it sees. You fix names and counts before anything is saved.',
        'inventory',
      ],
      [
        'Labels that open the box',
        'Print a QR label and scan it later with your phone’s camera to see the contents.',
        'inventory',
      ],
      [
        'Your layout, simple or deep',
        'Track equipment in one list, or build a path such as Garage / Shelf 2 / Holiday box.',
        'inventory',
      ],
    ],
    start: 'Catalog your first box',
    steps: [
      'Open Inventory and choose Scan. Allow the camera, or connect a USB reader.',
      'Create a box, such as “Paint and tools”, and choose it under Put things in.',
      'Scan each item. Name the ones Lifebase hasn’t seen before.',
      'Choose Print label, then stick the label on the box.',
      'Scan the label with your phone to check that it opens the right box.',
    ],
    guide: ['Home inventory guide', 'inventory'],
    limits: [
      'Live camera scanning needs an HTTPS address and camera permission.',
      'Photo lists need an AI model that accepts images. None is bundled, and it can miss or misname things.',
      'Looking up products online is off by default. If you turn it on, only the barcode is sent.',
      'Creating items needs a connection to your server.',
    ],
    questions: [
      [
        'Can I use a USB barcode scanner?',
        'Yes, if it works as a keyboard and presses Enter after each code. That is the usual default. Readers in serial mode are not supported.',
      ],
      [
        'Does scanning work on iPhone and Android?',
        'Yes, in the browser or the installed web app. There is nothing to download from an app store.',
      ],
      [
        'Can I use it for equipment or a small workshop?',
        'Yes. Record serial numbers, receipts and warranties, and nest items by location. It is not a stock or ordering system.',
      ],
    ],
    related: ['homebox', 'airtable', 'baserow'],
  },
  {
    topic: 'Self-hosting and data',
    slug: 'all-in-one',
    name: 'All-in-one app',
    heading: 'One self-hosted app for notes, tasks, calendar and contacts',
    title: 'Self-hosted all-in-one app for notes, tasks and calendar · Lifebase',
    description:
      'Replace a stack of self-hosted apps with one. Lifebase links notes, tasks, calendar, contacts, money and home records in one database, and syncs with your phone.',
    answer:
      'Lifebase puts notes, tasks, calendar and contacts in one self-hosted app, along with money, recipes, trips and home inventory. They share one database, one search and one sign-in, and sync with the apps on your phone. A focused tool will go deeper in its own area. Lifebase makes sense when you want everything connected and one app to maintain.',
    images: [
      ['studio.webp', 'Lifebase Studio showing recent notes, the Japan trip project and upcoming tasks'],
    ],
    why: 'Why use one app',
    points: [
      [
        'Records link across your life',
        'A trip can connect to its bookings, tasks, travelers and costs. You don’t copy the same details between apps.',
        'organize',
      ],
      [
        'One thing to update and back up',
        'Run one app and one PostgreSQL database, with scheduled backups and restore checks built in.',
        'backups',
      ],
      [
        'Your phone keeps working',
        'Use the calendar, reminders and contacts apps you already have.',
        'iphone',
      ],
      [
        'Turn off what you don’t need',
        'Everything comes in 15 modules. Disable one and its records are kept in case you want it back.',
        'modules',
      ],
    ],
    table: {
      title: 'What one app can cover',
      head: ['You need', 'In Lifebase', 'Keep a focused tool if'],
      rows: [
        [
          'Notes and wiki',
          'Linked documents, daily journal and search by meaning',
          'You need offline-first native apps',
        ],
        [
          'Tasks and projects',
          'Boards, timelines, repeating tasks and goals',
          'A team plans in sprints',
        ],
        [
          'Calendar and contacts',
          'CalDAV, CardDAV and Exchange servers',
          'You also need email on the same server',
        ],
        [
          'Recipes',
          'Scaled ingredients, timers, meal plans and shopping lists',
          'You want recipes imported from websites',
        ],
        [
          'Personal finance',
          'Accounts, transactions, transfers and budgets',
          'You need automatic bank connections',
        ],
        ['Belongings', 'Barcode scanning, box contents and QR labels', 'You manage stock and orders'],
        ['Files', 'Attachments on any record', 'You sync folders between computers'],
      ],
    },
    start: 'Move over one app at a time',
    steps: [
      'Install Lifebase with Docker Compose, next to what you run now.',
      'Import a small part of one app first, such as a folder of notes or one calendar.',
      'Connect your phone and use it for a week.',
      'Move the rest once you trust it, then set up a backup.',
      'Turn off the old app only after you have checked your data and a restore.',
    ],
    guide: ['Install guide', 'install'],
    limits: [
      'Lifebase is a release candidate. Keep backups and read the known limitations first.',
      'It has no native mobile or desktop app. Studio runs in a browser and can be installed as a web app.',
      'It doesn’t include file sync, email, an office suite or video calls.',
    ],
    questions: [
      [
        'What is the best self-hosted app for notes, tasks and calendar together?',
        'It depends on what matters most. Lifebase suits people who want linked records and phone sync in one app. Nextcloud suits people who mainly need file sync, and Joplin suits people who want encrypted offline notes.',
      ],
      [
        'Is it hard to run?',
        'You need a server that runs Docker Compose, an HTTPS address and time for updates and backups. PostgreSQL is included.',
      ],
      [
        'Can my family use it too?',
        'Yes. Everyone gets their own account and workspace, and you can add shared workspaces. There is no seat limit.',
      ],
    ],
    related: ['nextcloud', 'notion', 'appflowy', 'affine'],
  },
  {
    topic: 'Self-hosting and data',
    slug: 'build-your-own',
    name: 'Build your own modules',
    heading: 'Build your own database app from reusable parts',
    title: 'Self-hosted no-code database with reusable components · Lifebase',
    description:
      'Create your own collections without code. Reuse timers, checklists and other features, save them as versioned components, and share whole modules as files.',
    answer:
      'Lifebase lets you build your own collections in the browser, without code. Start from any built-in collection, add features such as step timers or checklist runs, and save a group of them as a component you can use elsewhere. Your collections get the same search, views and AI access as the built-in ones.',
    images: [
      ['modules.webp', 'The module library in Settings, where each built-in module can be turned off'],
    ],
    why: 'How reuse works',
    points: [
      [
        'Borrow a feature from another module',
        'Put the cooking timer from Recipes into a vehicle inspection, or add checklist runs to a trip.',
        'modules',
      ],
      [
        'Update on your terms',
        'Components have versions. Collections keep the version they use until you review and apply a newer one.',
        'modules',
      ],
      [
        'Copy a module without its records',
        'Duplicate the kitchen module to get separate recipes, meal plans and shopping lists that start empty.',
        'modules',
      ],
      [
        'Go further with code',
        'Define modules in JSON or TypeScript, and use the API, SDK and webhooks.',
        'develop',
      ],
    ],
    table: {
      title: 'The four building blocks',
      head: ['Part', 'What it is', 'Example'],
      rows: [
        ['Property', 'Holds one value', 'A list of steps'],
        ['Feature', 'Uses one or more properties', 'Guided steps with timers'],
        ['Component', 'Groups properties and features to reuse', 'Inspection'],
        ['Module', 'Packages related collections', 'Vehicles'],
      ],
    },
    start: 'Make an inspection checklist',
    steps: [
      'As an administrator, open Settings → Modules → Custom object and name it Inspections.',
      'Under Features & components, add Guided steps with timers and label it Run inspection.',
      'Under Save a component, name it Inspection, include that feature and save the object.',
      'Open Vehicles → Customize object → Features & components → Reuse a component and insert Inspection.',
      'Open a vehicle, add a timed step and choose Run inspection.',
    ],
    guide: ['Module guide', 'modules'],
    limits: [
      'Only a workspace administrator can change modules and collections.',
      'Features come from Lifebase’s built-in set. A completely new behavior needs code.',
      'Copied modules start without records, files, permissions or automation rules.',
      'It isn’t a public app builder. There are no public forms or custom page designs for visitors.',
    ],
    questions: [
      [
        'Can I share a module with someone else?',
        'Yes. Export it as a JSON file. They can preview its collections and properties before installing it.',
      ],
      [
        'Will an update change my customized collections?',
        'No. Component versions stay fixed until you choose to update, and you can review and revert changes to a collection’s structure.',
      ],
      [
        'Do custom collections work with AI agents?',
        'Yes. An agent with permission can list, search, read and write them over MCP like any other collection.',
      ],
    ],
    related: ['airtable', 'baserow', 'ninox', 'nocodb'],
  },
  ...workflows,
]
