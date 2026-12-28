import type { Alternative } from './alternatives'

// The dates cover vendor claims, not the last deployment of the site.
export const comparisons = [
  {
    slug: 'fibery',
    name: 'Fibery',
    group: 'Databases and projects',
    verified: 'December 2026',
    title: 'Fibery alternatives for self-hosted projects and notes · Lifebase',
    heading: 'Which Fibery alternative fits your projects?',
    description:
      'Compare Lifebase, Plane and Baserow for linked tasks, documents and databases. See what a Fibery CSV leaves out before switching.',
    answer:
      'Choose Lifebase for personal projects, notes and contacts on your own server. Consider Plane for team issue tracking or Baserow for building database apps. Stay with Fibery if your team connects customer feedback to product roadmaps and plans together on whiteboards.',
    reasons: [
      [
        'One project, two ways to see it',
        'Link Reserve train seats to Weekend in Kyoto. Save a board filtered by that project, then embed the same view in your planning document. A change to the task appears in both places.',
        'organize',
      ],
      [
        'Use the list away from your desk',
        'Connect Tasks to Reminders on an iPhone. Check off the reservation on your phone and look for the completed task in Studio. The project page stays on the server.',
        'iphone',
      ],
    ],
    rows: [
      ['Hosting', 'Docker Compose or Kubernetes on your infrastructure', 'Managed by Fibery'],
      [
        'Connected work',
        'Documents, typed collections and relations',
        'Databases, documents, relations and collaborative views',
      ],
      [
        'Planning',
        'Personal boards, calendars and timelines',
        'Team whiteboards, roadmaps and product discovery',
      ],
      ['AI access', 'MCP with separate permissions for each agent', 'Fibery MCP server'],
    ],
    stay: [
      'Several teams triage feedback together and depend on the same roadmap.',
      'You need your existing integrations or want someone else to operate the service.',
    ],
    move: [
      'Keep a full workspace export. A table view CSV omits rich text and comments. A database export also gives you Markdown and files.',
      'Put task names first in a small CSV. Import it into a test workspace and compare row counts. Keep a copy of each original project identifier.',
      'Rebuild the Project relation and saved filters. Check one linked task against its source. Review documents and attachments separately before retiring Fibery.',
    ],
    questions: [
      [
        'Can I self-host Fibery?',
        'Fibery does not offer a self-hosted edition. Lifebase, Plane and Baserow each offer self-hosting for different kinds of work.',
      ],
      [
        'Is there a direct Fibery importer?',
        'No. CSV creates a collection and Markdown imports documents. Neither recreates Fibery automations, whiteboards or permissions.',
      ],
    ],
    sources: [
      ['Fibery FAQ', 'https://fibery.io/101-questions-about-fibery'],
      ['Fibery product management', 'https://fibery.io/product-management'],
      ['Fibery exports', 'https://the.fibery.io/@public/User_Guide/Guide/Export-your-data-63'],
      ['Plane', 'https://plane.so/'],
      ['Baserow', 'https://baserow.io/'],
    ],
  },
  {
    slug: 'ninox',
    name: 'Ninox',
    group: 'Databases and projects',
    verified: 'December 2026',
    title: 'Self-hosted Ninox alternative for personal databases · Lifebase',
    heading: 'A Ninox alternative for a personal database',
    description:
      'Build a vehicle and service database without scripts. Compare Lifebase with Ninox for relations, forms, reports and CSV migration.',
    answer:
      'Lifebase is a self-hosted alternative to Ninox for linked personal records and the documents behind them. Keep Ninox for business processes built around its scripting language, custom interfaces or generated PDFs.',
    reasons: [
      [
        'Start with one vehicle',
        'Add make, year and mileage in Vehicles. Create a Repairs collection with a vehicle relation, service date and cost. Attach a receipt to each repair.',
        'organize',
      ],
      [
        'Reuse the inspection',
        'Save a timed inspection checklist as a component. Insert separate weekly and annual versions into Vehicles without copying the repair history.',
        'modules',
      ],
    ],
    rows: [
      ['Data model', 'Collections with typed fields and documents', 'Tables, linked records and forms'],
      ['Logic', 'Formulas, rollups and rules', 'Ninox scripting, triggers and functions'],
      ['Documents', 'Write notes and attach existing invoices', 'Generate PDF documents from templates'],
      ['Moving data', 'CSV creates a new collection', 'Table exports including CSV, Excel and JSON'],
    ],
    stay: [
      'An invoice must follow a specific print layout.',
      'Scripts enforce your approval process or update other business systems.',
    ],
    move: [
      'Save an export with relationships and keep original files separately. A filename in CSV is not a copy of the file.',
      'Export a small table as comma-separated CSV. Put a readable name first and keep a unique ID in another column.',
      'Import two repairs for the same vehicle. Link both to one record and check their dates, amounts and receipts before importing further tables.',
    ],
    questions: [
      [
        'Will my Ninox scripts run?',
        'No. List what each script changes and decide whether a formula, rule or external integration can reproduce it before switching.',
      ],
      [
        'Do I need SQL?',
        'No. An administrator can create fields and relations in Studio. Running the server still requires installation, backups and updates.',
      ],
    ],
    sources: [
      [
        'Ninox export options',
        'https://docs.ninox.com/builder-hub/design-your-app/import-and-export-data/export-data',
      ],
      ['Ninox features', 'https://ninox.com/en/compare/ninox-vs-airtable'],
    ],
  },
  {
    slug: 'nocodb',
    name: 'NocoDB',
    group: 'Databases and projects',
    verified: 'December 2026',
    title: 'NocoDB alternative for a personal workspace · Lifebase',
    heading: 'A NocoDB alternative for notes and linked records',
    description:
      'Decide between connecting an existing database to NocoDB and running Lifebase with its own PostgreSQL schema, notes and phone sync.',
    answer:
      'Use NocoDB to put a spreadsheet interface or an app over an existing database. Use Lifebase if you want a self-hosted workspace where every record has a document, history and links to other pages. Both can run on your infrastructure.',
    reasons: [
      [
        'Trace a service to its host',
        'Put a server in Hosts and link two Services to it. Keep upgrade instructions on each service page and the maintenance date on the host.',
        'modules',
      ],
      [
        'Ask about an old incident',
        'Search for a symptom you remember from a past outage. Lifebase indexes page text locally and retrieves matching passages without a chat account.',
        'ai',
      ],
    ],
    rows: [
      [
        'Database',
        'Own managed schema in PostgreSQL',
        'Native tables and external database connections',
      ],
      ['Starting point', 'Ready-made modules and custom collections', 'Tables, views and app builder'],
      ['Extending it', 'Reusable fields, rules, REST and MCP', 'Scripts, workflows, APIs and MCP'],
    ],
    stay: [
      'Your current application must keep writing to the same SQL tables.',
      'Your team needs an internal dashboard or a public form over those tables.',
    ],
    move: [
      'Pick a small table and save its visible rows as CSV, keeping a stable identifier.',
      'Import the file into an empty workspace. Check blank cells, multiline values and the first column used for titles.',
      'Rebuild links between collections and reissue any API credentials. Keep the old app running until its callers have moved.',
    ],
    questions: [
      [
        'Can Lifebase edit my existing PostgreSQL tables?',
        'No. Lifebase uses its own schema. Use an import or write an integration against its API.',
      ],
      [
        'Can I customize a collection without redeploying?',
        'Yes. Change fields and layouts in Studio. Review compatibility with saved records and API clients before saving.',
      ],
    ],
    sources: [
      ['NocoDB platform', 'https://nocodb.com/'],
      ['NocoDB repository', 'https://github.com/nocodb/nocodb'],
    ],
  },
  {
    slug: 'todoist',
    name: 'Todoist',
    group: 'Databases and projects',
    verified: 'December 2026',
    title: 'Open-source Todoist alternative with phone sync · Lifebase',
    heading: 'A self-hosted Todoist alternative for linked tasks',
    description:
      'Compare task capture, repeating work and reminders. See how to keep a project brief, tasks and a filtered board together on your own server.',
    answer:
      'Lifebase is a Todoist alternative for people who want to manage tasks alongside notes and project records on their own server. Choose Todoist for quick natural-language scheduling and dedicated task apps across devices.',
    reasons: [
      [
        'Keep the brief with the work',
        'Add a filtered task view to a project document. Open a task from the view to keep the invoice or decision that explains it.',
        'organize',
      ],
      [
        'Separate personal and shared work',
        'Use a personal saved view to organize the week. Share the underlying project records with another person when they need access.',
        'sharing',
      ],
    ],
    rows: [
      ['Capture', 'Task page with properties and a document', 'Quick Add with natural-language dates'],
      ['Recurring work', 'Completion creates the next task', 'Recurring due dates in Todoist'],
      ['Phone', 'Browser, Reminders or a compatible CalDAV app', 'Todoist mobile apps'],
    ],
    stay: [
      'You rely on Todoist integrations or shared team projects.',
      'Typing a date into the task title is essential to how you capture work.',
    ],
    move: [
      'Choose one small active project. Copy its title and brief into Projects.',
      'Recreate outstanding tasks with due dates and Project links. Set Repeat only for the tasks that recur.',
      'Complete a test recurrence and check the next date before turning off old reminders.',
    ],
    questions: [
      [
        'Will a Todoist CSV recreate my task list?',
        'A CSV imports as a new table. It does not configure repeating tasks, project links or reminders.',
      ],
      [
        'Do I need an iPhone?',
        'No. Use Studio in a browser. On Android, a CalDAV sync adapter and a compatible task app can sync a task list.',
      ],
    ],
    sources: [['Todoist features', 'https://www.todoist.com/features']],
  },
  {
    slug: 'hevy',
    name: 'Hevy',
    group: 'Food, fitness and home',
    verified: 'December 2026',
    title: 'Self-hosted Hevy alternative for workout logging · Lifebase',
    heading: 'A Hevy alternative for a private training log',
    description:
      'Compare routines, rest timers, progress charts and offline workouts. Try a strength session in a browser with your data on your own server.',
    answer:
      'Lifebase lets you plan workouts and record sets in a self-hosted web app. Choose it for private logs connected to your habits and journal. Stay with Hevy for Apple Watch workouts or a social feed of other lifters.',
    reasons: [
      [
        'Compare targets with actual sets',
        'Plan three sets of eight and record eight, eight and six. The workout log keeps what you planned and what you achieved separately.',
        'training',
      ],
      [
        'Keep training in context',
        'Connect a completed workout to the daily journal and a habit. Review a week of training alongside food entries without publishing your activity.',
        'modules',
      ],
    ],
    rows: [
      ['Recording', 'Guided web player with rest timers', 'Workout apps including Apple Watch'],
      ['History', 'Exercise trends and working-set CSV export', 'Progress graphs and personal records'],
      ['Sharing', 'Permissions on workspace records', 'Follow friends and share workouts'],
    ],
    stay: ['You log sets from your watch.', 'Seeing friends’ workouts is part of your routine.'],
    move: [
      'Keep a copy of your training history. Pick one familiar routine first.',
      'Enter the plan as lines such as Bench press 3 x 8 40 kg. Review the units and per-hand convention.',
      'Run a short session and compare the result against your previous log before moving another routine.',
    ],
    questions: [
      [
        'Can I import historical Hevy workouts directly?',
        'There is no direct Hevy importer. Import a plan creates targets, not historical performances.',
      ],
      [
        'Can I train without gym reception?',
        'Prepare and encrypt one workout in the browser before leaving. Sync it with the original account when you reconnect.',
      ],
    ],
    sources: [
      [
        'Hevy on the App Store',
        'https://apps.apple.com/us/app/hevy-workout-tracker-gym-log/id1458862350',
      ],
    ],
  },
  {
    slug: 'myfitnesspal',
    name: 'MyFitnessPal',
    group: 'Food, fitness and home',
    verified: 'December 2026',
    title: 'Self-hosted MyFitnessPal alternative for macros · Lifebase',
    heading: 'A MyFitnessPal alternative for logging your own meals',
    description:
      'Track calories, protein, carbs and fat from food labels on your own server. Compare manual portions with searching a packaged food database.',
    answer:
      'Lifebase is a self-hosted food diary for logging ingredients by weight and reusing your own label values. MyFitnessPal is a better fit if you want to scan packaged foods against a large searchable food database.',
    reasons: [
      [
        'Check the serving calculation',
        'Enter 80 kcal for a 30 g serving and log 45 g. The preview shows 120 kcal. Edit the portion to recalculate the meal.',
        'modules',
      ],
      [
        'Decide when photos leave the device',
        'Manual entry needs no model. If you configure a photo provider, you choose when to send a picture and review its guesses before saving.',
        'ai',
      ],
    ],
    rows: [
      [
        'Food lookup',
        'Recent ingredients from visible entries',
        'Searchable food database and barcode lookup',
      ],
      ['Portions', 'Grams eaten relative to a label serving', 'Food entries with serving sizes'],
      ['Photos', 'Optional model you configure', 'Meal Scan, subject to plan availability'],
    ],
    stay: [
      'You depend on a large catalog of packaged or restaurant foods.',
      'You need the micronutrient breakdown for foods in that catalog.',
    ],
    move: [
      'Pick a breakfast you repeat often. Record label values for each ingredient, including the serving weight.',
      'Weigh the portion you actually ate and compare the total with the original diary.',
      'Reuse recent ingredients tomorrow. Keep the old diary for historical comparisons.',
    ],
    questions: [
      [
        'Can I scan a barcode to get calories?',
        'No. Inventory can identify an item by barcode, but Food log does not look up nutrition from a barcode.',
      ],
      [
        'Do I have to use AI?',
        'No. Use nutrition labels and a scale. If you omit calories, Lifebase estimates them from the entered macros.',
      ],
    ],
    sources: [['MyFitnessPal tracking features', 'https://www.myfitnesspal.com/']],
  },
  {
    slug: 'homebox',
    name: 'Homebox',
    group: 'Food, fitness and home',
    verified: 'December 2026',
    title: 'Homebox alternative for household inventory · Lifebase',
    heading: 'A Homebox alternative for inventory and household records',
    description:
      'Compare two self-hosted ways to find household items. Try a box with a QR label, an appliance receipt and a warranty record in Lifebase.',
    answer:
      'Homebox and Lifebase both let you self-host a home inventory. Choose Homebox for a dedicated inventory system. Choose Lifebase to keep contents, warranties and receipts beside household projects and tasks.',
    reasons: [
      [
        'Find a spare part',
        'Put the adapter inside a box on the garage shelf. Print a QR label for the box and check its contents without unpacking it.',
        'inventory',
      ],
      [
        'Record what happened after purchase',
        'Attach the receipt to the appliance and keep warranty details in the same workspace. Link a repair note to the item.',
        'workflows',
      ],
    ],
    rows: [
      ['Scope', 'Inventory alongside notes, contacts and tasks', 'Home inventory and organization'],
      ['Hosting', 'PostgreSQL and a web app', 'Self-hosted inventory server'],
      ['Bulk entry', 'Review a box photo with an optional model', 'Inventory CSV import and export'],
    ],
    stay: [
      'Only inventory belongs on this server.',
      'Your household already uses Homebox labels and bulk inventory workflows.',
    ],
    move: [
      'Export a CSV and keep original attachments separately.',
      'Recreate one room, a box and its contents in Inventory. Compare quantities and serial numbers.',
      'Print one new label and test it on a second device before replacing old labels.',
    ],
    questions: [
      [
        'Will the old QR labels open Lifebase?',
        'A QR code containing a Homebox URL will still point there. Print new Lifebase labels for direct links.',
      ],
      [
        'Does importing CSV build nested boxes?',
        'No. CSV creates a flat collection. Set up the parent locations and item relationships in Inventory.',
      ],
    ],
    sources: [
      ['Homebox features', 'https://homebox.software/'],
      ['Homebox repository', 'https://github.com/sysadminsmedia/homebox'],
    ],
  },
  {
    slug: 'mealie',
    name: 'Mealie',
    group: 'Food, fitness and home',
    verified: 'December 2026',
    title: 'Mealie alternative for recipes and food logs · Lifebase',
    heading: 'A self-hosted Mealie alternative for a household',
    description:
      'Compare Mealie and Lifebase for meal planning, scaled ingredients and shopping lists. See how recipe timers and a separate food diary work.',
    answer:
      'Choose Lifebase if you want recipes, shopping lists and a personal food log alongside the rest of your household records. Choose Mealie if importing recipes from websites and planning a kitchen calendar are your main priorities. Both are self-hosted.',
    reasons: [
      [
        'Cook for a different number',
        'Save ingredients for four servings. Change the serving count to three and create a list from the scaled amounts.',
        'modules',
      ],
      [
        'Reuse a kitchen workflow',
        'The same guided steps and timers can run another routine, such as cleaning the espresso machine, in a separate collection.',
        'workflows',
      ],
    ],
    rows: [
      [
        'Recipe capture',
        'Enter ingredients and timed steps in Studio',
        'Import recipes by URL or enter them by hand',
      ],
      [
        'Planning',
        'Meal plans and shopping lists alongside other records',
        'Meal calendar and household shopping lists',
      ],
      ['Automation', 'Rules and reusable collection features', 'Scheduled webhooks and a recipe API'],
    ],
    stay: [
      'You regularly clip recipes straight from cooking sites.',
      'Your kitchen display depends on Mealie’s API or meal plan webhooks.',
    ],
    move: [
      'Pick a familiar recipe with fractions and a timed step.',
      'Copy its base servings, ingredients and instructions into Recipes. Keep the original source link in the document.',
      'Scale down a serving, generate a shopping list and check the units against the original recipe.',
    ],
    questions: [
      [
        'Can I restore a Mealie backup in Lifebase?',
        'No. Keep the Mealie backup for recovery. Recreate a recipe with structured ingredients to use scaling and timers.',
      ],
      [
        'Does a recipe automatically count toward daily calories?',
        'No. Food log records the ingredients and portions you actually ate, independently of the recipe.',
      ],
    ],
    sources: [
      ['Mealie documentation', 'https://mealie.io/'],
      ['Mealie repository', 'https://github.com/mealie-recipes/mealie'],
    ],
  },
] as const satisfies readonly Alternative[]
