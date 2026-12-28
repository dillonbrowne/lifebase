import type { UseCase } from './useCases'

export const workflows: readonly UseCase[] = [
  {
    topic: 'Self-hosting and data',
    slug: 'self-hosting',
    name: 'Self-hosting',
    title: 'Self-host Lifebase with Docker Compose or Kubernetes',
    heading: 'How should you host your personal workspace?',
    description:
      'Choose a home server or VPS, compare Docker Compose with Helm and check what needs a backup before you add real records.',
    answer:
      'For one household, start with Docker Compose on Linux amd64 or arm64. The signed bundle includes PostgreSQL 17, pgvector, Studio and the search model. Choose Helm if you already operate Kubernetes and can provide PostgreSQL. Neither route requires Valkey or an external AI service.',
    images: [
      [
        'recovery.webp',
        'Grafana recovery dashboard showing a verified local restore, a failed S3 drill and a rollback',
      ],
    ],
    why: 'Three decisions before installation',
    points: [
      [
        'Home server or VPS?',
        'A home machine works if it stays on while your devices need it. A VPS avoids dependence on your home connection, but you pay for storage and manage another internet-facing host.',
        'install',
      ],
      [
        'Private network or public address?',
        'For a browser on your private network, keep the service private. For phone sync away from home, provide an HTTPS address that the phone can reach, for example through a VPN.',
        'iphone',
      ],
      [
        'Database or object storage?',
        'Start with attachments in PostgreSQL. If you move them to S3, include the external objects in recovery drills. A database dump alone cannot restore them.',
        'backups',
      ],
    ],
    table: {
      title: 'Deployment options',
      head: ['Setup', 'Choose it for', 'You operate'],
      rows: [
        [
          'Compose',
          'One server and one update procedure',
          'The Compose project, persistent volumes and secrets',
        ],
        [
          'Split Compose',
          'Separate API and background workers',
          'Shared storage, proxy and worker rollout',
        ],
        [
          'Kubernetes',
          'An existing cluster and one to five APIs',
          'Helm, PostgreSQL with vector support, ingress and secrets',
        ],
      ],
    },
    start: 'Check a fresh installation',
    steps: [
      'Download the assets for one exact release. Verify checksums and the signed image before starting it.',
      'Set distinct passwords and the final public URL. Keep the digest selected by the bundle.',
      'Start the stack and check /ready. Claim the owner account, create a note and attach a file.',
      'Create and verify a backup in Settings → Backups. Keep a copy and the required secrets off the host.',
    ],
    guide: ['Install with Docker', 'install'],
    limits: [
      'The software is free. Hardware, hosting, domain names and off-site storage may cost money.',
      'Lifebase is a release candidate. Read migration and rollback notes before upgrading.',
    ],
    questions: [
      [
        'Does Lifebase run without Redis?',
        'Yes. PostgreSQL holds the durable state. Valkey is an optional cache and is unnecessary for a basic install.',
      ],
      [
        'Do I need a GPU?',
        'No. The bundled search model runs on the CPU. A separate chat or vision model may have different requirements.',
      ],
      [
        'Can I move to Kubernetes later?',
        'Yes. Plan a maintenance window, verify a recovery point and move the database, attachments and secrets together. Preserve the public URL.',
      ],
    ],
    related: ['nextcloud', 'appflowy', 'affine'],
  },
  {
    topic: 'Self-hosting and data',
    slug: 'import-data',
    name: 'CSV and Markdown import',
    title: 'Import CSV and Markdown into Lifebase · Download a test workspace',
    heading: 'What survives a CSV and Markdown import?',
    description:
      'Try a small ZIP before moving real notes or tables. Check ten tasks, two project notes, nested pages, a file and the links you need to rebuild.',
    answer:
      'Lifebase turns each CSV into a new collection and each Markdown file into a page. A CSV column called Project is text, not a working relation. Try the sample below to see which links work before moving a vault or database.',
    images: [
      [
        'trip-import.webp',
        'Trip tasks after importing the sample: ten rows with Project, Due and Status text columns',
      ],
    ],
    why: 'What to inspect after importing',
    points: [
      [
        'A table with ten rows',
        'Open Trip tasks. Reserve train seats should be a title. Project, Due and Status are text fields, even where the values look like dates or select options.',
        'organize',
      ],
      [
        'Two projects and five notes',
        'Open Kyoto and follow the link to Osaka. Open the nested Platform note and check its parent. The two project pages are notes, not new records in Projects.',
        'workflows',
      ],
      [
        'A file with a relative path',
        'Find the board image in Kyoto. Lifebase copies the attachment and rewrites the local image link to point to the stored file.',
        'backups',
      ],
      [
        'A relationship to rebuild',
        'Filter Trip tasks by the text Kyoto. To navigate from a task to a project, add a relation and select the target record. A name match alone does not create a relationship.',
        'modules',
      ],
    ],
    table: {
      title: 'Results from a test import on Lifebase RC5',
      head: ['Source', 'In Lifebase', 'Check'],
      rows: [
        [
          'Trip tasks.csv',
          '10 records in a new table',
          'Two rows can have the same project without sharing a relation',
        ],
        [
          '7 Markdown files',
          '7 pages in the default capture collection',
          'Check the nested notes and links between pages',
        ],
        ['board.webp', '1 attachment', 'Open the image from Kyoto'],
        ['App settings', 'No saved views, roles or rules', 'Recreate access and filters explicitly'],
      ],
    },
    start: 'Run the import trial',
    steps: [
      'Use a disposable workspace with the default Notes collection enabled. Download the synthetic sample ZIP.',
      'As an administrator, open Settings → Import & export and select the ZIP. Review the preview before merging.',
      'Expect 17 records and one attachment. Compare the results with the table before trying a small export from your own tool.',
      'Check your own export for comments, rich text and files. Keep the original until you have tested an export back out.',
    ],
    guide: ['Import guide', 'organize'],
    limits: [
      'This is a format test, not a backup from a particular vendor. It does not test vendor APIs or bring over account permissions.',
      'Import the sample once. Merging again can create additional records. Restoring a Lifebase snapshot is a separate operation that replaces workspace contents.',
    ],
    questions: [
      [
        'Can I match rows to existing tasks by title?',
        'No. A CSV creates its own collection. A row with the same title as an existing task does not update that task.',
      ],
      [
        'Should I migrate a whole workspace at once?',
        'Start with a representative subset. Include a blank field, a file, a nested note and two rows linked to one project. Count records and compare the original and imported views.',
      ],
    ],
    related: ['fibery', 'ninox', 'notion', 'obsidian', 'baserow', 'airtable', 'nocodb'],
  },
  {
    topic: 'Self-hosting and data',
    slug: 'personal-database',
    name: 'Personal database',
    title: 'Self-hosted personal database with relations and formulas · Lifebase',
    heading: 'Turn a spreadsheet into a personal database',
    description:
      'Build a parts list with typed fields, linked suppliers and a formula for stock value. See when to use a relation instead of copying a name into each row.',
    answer:
      'Lifebase is a self-hosted personal database where each row opens as a document. Use fields for values you want to calculate or filter, relations for shared records and the document for details such as assembly instructions. PostgreSQL stores the data on your server.',
    images: [],
    why: 'How to model a parts drawer',
    points: [
      [
        'One record for each part',
        'Keep interchangeable parts in one row with a quantity. Give an individually tracked tool its own record if it needs a serial number or a separate receipt.',
        'organize',
      ],
      [
        'One supplier for several parts',
        'Create a Suppliers collection. Link both kinds of screw to the same supplier. When its phone number changes, edit the supplier once.',
        'workflows',
      ],
      [
        'One calculation for every row',
        'Make price and quantity number fields. Set the formula to price * quantity. Store the price per individual screw, not the cost of the box.',
        'organize',
      ],
    ],
    table: {
      title: 'Example stock values in one currency',
      head: ['Part', 'Unit price × quantity', 'Stock value'],
      rows: [
        ['Brass screw', '0.25 × 12', '3.00'],
        ['Steel screw', '0.10 × 20', '2.00'],
        ['Hinge', '2.50 × 4', '10.00'],
      ],
    },
    start: 'Check the formula and the relation',
    steps: [
      'Choose + beside Workspace. Create Suppliers first, then Parts. Add the two number fields, a formula and a Supplier relation on Parts.',
      'Enter the brass screws at 0.25 each. Change the quantity from 12 to 8. The calculated value should fall from 3 to 2.',
      'Add the steel screws with the same supplier. Save a view filtered by that supplier. Both rows should appear, even if the document text never mentions the supplier.',
    ],
    guide: ['Create fields and views', 'organize'],
    limits: [
      'CSV creates a separate collection with text columns. It will not fill these number fields or recreate the formula.',
      'A saved view filters the display. Use permissions to restrict access to prices or supplier records.',
    ],
    questions: [
      [
        'When is a spreadsheet simpler?',
        'Keep a spreadsheet for a one-off calculation or a table you send as a file. Use linked collections when several rows refer to the same supplier or you need a page of notes per item.',
      ],
      [
        'Do I need to design every table?',
        'No. New workspaces include the built-in modules. For physical storage with nested boxes and barcode labels, start with Home inventory.',
      ],
    ],
    related: ['airtable', 'ninox', 'nocodb', 'baserow', 'anytype'],
  },
  {
    topic: 'Projects and people',
    slug: 'personal-wiki',
    name: 'Personal wiki',
    title: 'Self-hosted personal wiki with backlinks and a graph · Lifebase',
    heading: 'Build a personal wiki from linked notes',
    description:
      'Link notes to projects, people and decisions. Use a graph to follow connections, a parent page to group reference notes and local search to find a forgotten title.',
    answer:
      'Lifebase turns notes into a private wiki on your server. Type [[ to link another page. Follow backlinks to see where a decision came up, or open Graph to explore connected notes, people and projects. You can export the pages as Markdown.',
    images: [
      ['graph.webp', 'Graph view linking a person to a project, a reading list and yearly goals'],
    ],
    why: 'Three ways to connect a note',
    points: [
      [
        'A link in a sentence',
        'On a Kitchen renovation page, write why you chose oak and link the Supplier visit note. Follow that link for the original conversation.',
        'workflows',
      ],
      [
        'A place in the hierarchy',
        'Make Paint samples a child of Kitchen renovation. Use the hierarchy when you know which project a note belongs to but not its title.',
        'workflows',
      ],
      [
        'A field for filtering',
        'Set the Project relation on the task Order handles. A link in a sentence explains the decision, but only the field puts the task in a view filtered by project.',
        'organize',
      ],
    ],
    start: 'Find the source of a decision',
    steps: [
      'Create Kitchen renovation and Supplier visit in Notes. Put the quote and date in Supplier visit.',
      'Open Kitchen renovation and type [[ to select Supplier visit. Follow the link and look for the return path in backlinks.',
      'Open Graph and select a connected page. Try searching for part of the quote with Ctrl+K or Command+K.',
    ],
    guide: ['Link pages in Studio', 'workflows'],
    limits: [
      'The live wiki uses PostgreSQL. Markdown exports are copies, not a folder watched by the server.',
      'Review inherited access before putting private notes under a shared parent. A link can also reveal a title in its surrounding text.',
    ],
    questions: [
      [
        'Can I start with a folder of Markdown files?',
        'Yes. ZIP a small folder with its images. Check a nested note, a link and a file after importing. Keep the originals until you confirm the result.',
      ],
      [
        'Can I search without a chat provider?',
        'Yes. Text and semantic search run on your server by default. A generated summary requires a configured chat model.',
      ],
    ],
    related: ['obsidian', 'logseq', 'trilium', 'siyuan', 'outline', 'joplin'],
  },
  {
    topic: 'Self-hosting and data',
    slug: 'homelab',
    name: 'Homelab inventory',
    title: 'Self-hosted homelab inventory for servers and domains · Lifebase',
    heading: 'Which services will stop if you reboot that host?',
    description:
      'Map hosts to services and domains. Keep maintenance notes, last backup dates and renewal details in a searchable homelab inventory.',
    answer:
      'Lifebase’s Homelab module connects Hosts, Services and Domains. Record where a service runs, when you last backed it up and which domains depend on it. Before a reboot, filter Services by Host to see what needs a check afterward.',
    images: [],
    why: 'A small service map',
    points: [
      [
        'Keep one page per host',
        'Give the machine a hostname, location and operating system. Put the upgrade procedure in the document and record the last maintenance date.',
        'modules',
      ],
      [
        'Map services to domains',
        'Set the Host on each service, then connect a domain to the services it fronts. Keep the registrar and renewal date on the domain instead of repeating them on every service.',
        'organize',
      ],
    ],
    table: {
      title: 'Example: one server behind two names',
      head: ['Record', 'Fields to fill', 'Link'],
      rows: [
        ['nas-01', 'Location and last maintenance', 'Host for Photos and Wiki'],
        ['Photos', 'Version, URL and last backup', 'Host: nas-01'],
        ['Wiki', 'Version, URL and last backup', 'Host: nas-01'],
        ['photos.example.org', 'Registrar and renewal', 'Services: Photos'],
        ['wiki.example.org', 'Registrar and renewal', 'Services: Wiki'],
      ],
    },
    start: 'Build a maintenance view',
    steps: [
      'Add the host and two services. Confirm each service links to the same host.',
      'Save a Services view filtered by that host and sorted by Last backup.',
      'Open Domains in Calendar layout with Renewal as the date. Check a known renewal against the registrar.',
    ],
    guide: ['Save a filtered view', 'organize'],
    limits: [
      'This is a manual inventory. A date in Last backup does not run or verify a backup.',
      'Keep passwords in a secret manager. Store a reference in the service page.',
    ],
    questions: [
      [
        'Can a script update a service version?',
        'Yes. Use the REST API with a credential limited to the records and properties it needs. Check the current record version before updating.',
      ],
      [
        'Is this a network monitor?',
        'No. Use a monitor for uptime and alerts. Use Lifebase for the dependencies, maintenance history and recovery instructions.',
      ],
    ],
    related: ['nocodb', 'baserow', 'homebox'],
  },
  {
    topic: 'Projects and people',
    slug: 'task-manager',
    name: 'Task management',
    title: 'Self-hosted task manager with projects and reminders · Lifebase',
    heading: 'Keep tasks beside the project brief',
    description:
      'Build a project board, embed a filtered list in a note and check recurring tasks from your phone with a self-hosted task manager.',
    answer:
      'Lifebase stores tasks as pages with due dates, status and links to projects. One task can appear on a project board, in a saved view on Home and in your phone’s reminder list. Edit the task once instead of maintaining separate checklists.',
    images: [
      [
        'kyoto-filter.webp',
        'A board filtered by the Kyoto project with Reserve train seats as its only matching task',
      ],
    ],
    why: 'How to keep a project list current',
    points: [
      [
        'Link rather than mention',
        'Set Project on the task. Typing the project name into a paragraph helps a reader, but it does not populate the field used by filters.',
        'start',
      ],
      [
        'Reuse the view',
        'Embed your saved list in the project brief and add it to Home. A new matching task appears without copying the text.',
        'organize',
      ],
      [
        'Choose the right recurrence',
        'For a repeating job, set Repeat before completing it. For a private nudge about a shared page, create a personal reminder instead.',
        'modules',
      ],
    ],
    start: 'Plan a weekend in Kyoto',
    steps: [
      'Create Weekend in Kyoto in Projects. In Tasks, add Reserve train seats and select that project.',
      'Filter Tasks by Project contains Weekend in Kyoto. Sort by Due and save the view as Kyoto tasks.',
      'Switch to Board and group by Status. Move the reservation to its next status, then open the task to check the change.',
    ],
    guide: ['Create a project', 'start'],
    limits: [
      'Saved views are personal. Share the underlying records separately.',
      'Phone clients do not reproduce every property, relationship or board layout.',
    ],
    questions: [
      [
        'Can I show only tasks due today?',
        'Add a second filter, Due is @today. Save a copy to keep the original all-dates view.',
      ],
      [
        'Can I sync tasks to Apple Reminders?',
        'Yes. Set up the Lifebase account on the iPhone and enable Reminders. Create a test reminder in that account, not in iCloud.',
      ],
    ],
    related: ['todoist', 'fibery', 'plane', 'notion'],
  },
  {
    topic: 'Projects and people',
    slug: 'reading-tracker',
    name: 'Reading tracker',
    title: 'Self-hosted reading tracker for books and notes · Lifebase',
    heading: 'Remember who recommended each book',
    description:
      'Build a private reading list with ratings, linked notes and the person behind each recommendation. Find books again by topic or conversation.',
    answer:
      'Use Books in Lifebase to track what you want to read, what you’re reading and what you finished. Each book has a document for notes and a Recommended by field that links to People. Your reading history stays in your workspace.',
    images: [],
    why: 'Find a title two ways',
    points: [
      [
        'Follow the recommendation',
        'If a friend suggests three novels, link all three to the same person. Filter by Recommended by before your next conversation.',
        'organize',
      ],
      [
        'Search for the idea',
        'Write a short note about a chapter. Search by its subject when you forget the title. Semantic search uses the included local model.',
        'ai',
      ],
    ],
    start: 'Make a library queue',
    steps: [
      'Create a Books record with title, author and Want to read status. Link the person who suggested it.',
      'Save a Want to read view. Change one title to Reading and confirm it leaves the queue.',
      'On finishing, add a rating and link a journal entry with your notes.',
    ],
    guide: ['Organize linked pages', 'workflows'],
    limits: [
      'Enter book details yourself. The list tracks records, not a store account or an e-reader’s progress.',
      'A note mentioning a person can reveal their name even when the contact page is private. Review the text before sharing.',
    ],
    questions: [
      [
        'Can I track a book club?',
        'Add a meeting date field and save a view sorted by it. Keep discussion questions in the book document.',
      ],
      [
        'Can I take my reading notes with me?',
        'Download a workspace archive for Markdown pages and CSV tables. Keep a backup as well if you need revision history.',
      ],
    ],
    related: ['obsidian', 'capacities', 'notion'],
  },
  {
    topic: 'Health and cooking',
    slug: 'workout-tracker',
    name: 'Workout tracker',
    title: 'Self-hosted workout tracker with offline set logging · Lifebase',
    heading: 'Plan a workout and log sets offline',
    description:
      'Build a strength program, log sets and rest intervals and compare training volume on your own server. Take one encrypted workout to the gym.',
    answer:
      'Lifebase Training is an open-source workout tracker you run yourself. Build a routine, schedule a program or start a quick session in the browser. For a gym with no signal, save one encrypted workout before leaving and sync the results when you return.',
    images: [
      [
        'training-schedule.webp',
        'Training schedule with a 12-set Strength foundations workout ready to start',
      ],
    ],
    why: 'What the training log keeps',
    points: [
      [
        'The plan you started with',
        'Scheduling copies the targets. Changing next month’s template does not rewrite an earlier workout. Set ranges, rest periods and supersets before you start.',
        'training',
      ],
      [
        'The work you completed',
        'Record actual reps and load. The log separates warm-ups from working sets and compares like movements and counting conventions.',
        'training',
      ],
      [
        'The rest of your week',
        'Connect a finished workout to a habit, goal or journal. Show daily macros in exercise history if you also use Food log.',
        'modules',
      ],
    ],
    table: {
      title: 'How external volume is calculated',
      head: ['Working set', 'Calculation', 'Volume'],
      rows: [
        ['8 reps at 40 kg', '8 × 40', '320 kg'],
        ['6 reps at 40 kg', '6 × 40', '240 kg'],
        ['Session total', '320 + 240', '560 kg'],
      ],
    },
    start: 'Try one offline session',
    steps: [
      'Open Workouts and add a familiar exercise to a new workout. Review units and save it.',
      'While connected, choose Prepare offline. In the player, use Save for offline training and a separate passphrase of at least 12 characters.',
      'Log a set. Wait for Saved on device before closing. Finish the workout, reconnect and choose Sync workout in Offline collections.',
      'Open Workout log. Compare the completed sets and export working sets as CSV.',
    ],
    guide: ['Training guide', 'training'],
    limits: [
      'Offline storage holds one session in that browser. Clearing site data or losing the passphrase can lose unsynced sets.',
      'Offline restart and sync have been tested in Chrome. Try a short practice session on your phone before relying on it at the gym.',
      'An upgraded workspace needs every API and worker on RC5 or later before installing Training.',
    ],
    questions: [
      [
        'Can I import a written plan?',
        'Yes. Import a plan accepts one line per exercise, such as Bench press 3 x 8 40 kg. Check the preview before saving.',
      ],
      [
        'Do I need a model or a fitness subscription?',
        'No. The movement catalog, ten starter programs, rest timers and training log work without a model. You provide the server.',
      ],
    ],
    related: ['hevy', 'myfitnesspal'],
  },
  {
    topic: 'Health and cooking',
    slug: 'calorie-tracker',
    name: 'Calorie and macro tracker',
    title: 'Self-hosted calorie and macro tracker for food labels · Lifebase',
    heading: 'Track calories and macros from a food label',
    description:
      'Log the grams you ate and calculate calories, protein, carbs and fat for the day. Reuse ingredients in a self-hosted food diary without an AI account.',
    answer:
      'Lifebase calculates each ingredient from the amount eaten divided by the label serving. If a 30 g serving contains 80 kcal and you eat 45 g, the entry contributes 120 kcal. Daily totals include only the dated meals in your current view.',
    images: [
      ['food-log.webp', 'Daily calories, protein, carbs and fat for a breakfast bowl in Food log'],
    ],
    why: 'How to check a daily total',
    points: [
      [
        'Check the units',
        'Use the serving weight in grams. If a label lists values per 100 g, keep the default serving instead of typing the weight of the whole package.',
        'modules',
      ],
      [
        'Check the selection',
        'Expand the entry count to see the contributing meals. Remove filters and check dates before assuming an entry was lost.',
        'modules',
      ],
      [
        'Check a photo estimate',
        'An optional photo model can suggest portions. Review quantities and add ingredients the camera could not see, such as cooking oil.',
        'ai',
      ],
    ],
    start: 'Log yesterday’s breakfast',
    steps: [
      'Select yesterday under Daily macros, then choose New food entry.',
      'Add an ingredient. Enter 45 g eaten, a 30 g label serving and 80 calories per serving, plus the label macros.',
      'Check the 120 kcal preview. Save the ingredient and create the entry. Look for it under yesterday’s totals.',
    ],
    guide: ['Food log setup', 'modules'],
    limits: [
      'Food log does not provide a packaged-food barcode database.',
      'Photo estimates require a configured provider and manual review. The resized photo goes to that provider only when you request an estimate.',
    ],
    questions: [
      [
        'What if calories are missing?',
        'Lifebase estimates 4 kcal per gram of protein or carbohydrate and 9 per gram of fat. Enter the printed calories to use the label instead.',
      ],
      [
        'Can I repeat a meal without changing yesterday?',
        'Recent ingredients copies an ingredient into the new entry. Adjust the grams for today without changing the earlier portion.',
      ],
    ],
    related: ['myfitnesspal', 'mealie'],
  },
  {
    topic: 'Health and cooking',
    slug: 'recipe-manager',
    name: 'Recipe manager',
    title: 'Self-hosted recipe manager with timers and shopping lists · Lifebase',
    heading: 'Scale a recipe and make a shopping list',
    description:
      'Keep recipes, meal plans and shopping lists on your own server. Scale fractions for a different serving count and follow timed cooking steps.',
    answer:
      'Lifebase stores ingredients and cooking steps in a recipe page. Change the serving count to recalculate ingredient amounts, create a shopping list and start timers from the instructions. Meal plans and shopping lists live in the same workspace.',
    images: [['recipe-timer.webp', 'A 20-minute timer running on the Bake step of a bread recipe']],
    why: 'From the kitchen table to the store',
    points: [
      [
        'Keep the original quantities',
        'Enter the base serving count with the recipe. Scaling four portions to three changes two cups of flour to one and a half.',
        'modules',
      ],
      [
        'Keep instructions beside the timer',
        'Give a step its own duration. Open the recipe while cooking and start the timer when that step begins.',
        'workflows',
      ],
    ],
    start: 'Test a recipe for three',
    steps: [
      'Create a recipe for four. Save an ingredient with an amount of two cups and a step with a duration.',
      'Reopen the recipe and set Servings to three. Check the scaled amount before choosing Create shopping list.',
      'Open the list, check off the flour and return to the recipe to start the step timer.',
    ],
    guide: ['Set up Recipes', 'modules'],
    limits: [
      'A paragraph copied into the document does not become structured ingredients. Enter amounts in the ingredient fields for scaling.',
      'Recipes and nutrition entries are separate. A meal plan does not add calories to Food log.',
    ],
    questions: [
      [
        'Can I keep a second set of recipes?',
        'Duplicate the Recipes module with its related collections. The copy starts without records and keeps the links between the copied collections.',
      ],
      [
        'Can I use timers outside the kitchen?',
        'Yes. Add Guided steps with timers to a custom collection and map a steps property.',
      ],
    ],
    related: ['mealie', 'notion'],
  },
  {
    topic: 'Health and cooking',
    slug: 'habit-tracker',
    name: 'Habit tracker',
    title: 'Self-hosted habit tracker with a weekly target · Lifebase',
    heading: 'Record a habit without a daily streak',
    description:
      'Set weekly targets, record dated check-ins and review measurements. Connect a finished workout to a habit on your own server.',
    answer:
      'Lifebase separates a habit from its dated check-ins. Set a target such as three walks per week, then use Habit log to record the days you walked. A calendar of separate entries lets you inspect what happened on a particular day.',
    images: [],
    why: 'Two records with different jobs',
    points: [
      [
        'The habit holds the goal',
        'Keep the weekly target and a description of what counts as a walk in one place. Update the description as the routine changes.',
        'modules',
      ],
      [
        'A check-in holds the evidence',
        'Link a date, completion and measurements to the habit. For a gym routine, a finished workout can also trigger a check-in when you choose Connect this workout.',
        'training',
      ],
    ],
    start: 'Review a week of walks',
    steps: [
      'Add Walk to Habits with a weekly target of three.',
      'In Habit log, select Walk, set the date and mark the check-in completed. Add a measurement if useful.',
      'Filter the calendar to that habit. Compare the completed entries with your target.',
    ],
    guide: ['Habit and module guide', 'modules'],
    limits: [
      'A target does not create calendar appointments.',
      'A completed task and a habit check-in are different records. Choose one place to count each activity.',
    ],
    questions: [
      [
        'When should I use a repeating task instead?',
        'Use a repeating task when completing a job should create its next due date. Use a habit when you care about how often you did something.',
      ],
      [
        'Can I log a workout as a habit?',
        'Yes. Open a completed workout, choose Connect this workout and select the habit to check in.',
      ],
    ],
    related: ['hevy', 'todoist'],
  },
  {
    topic: 'Home and travel',
    slug: 'travel-planner',
    name: 'Travel planner',
    title: 'Self-hosted travel planner with time zones and packing lists · Lifebase',
    heading: 'Plan an itinerary across time zones',
    description:
      'Keep flight times, reservations, travelers and packing lists together. Check an overnight trip using local departure and arrival times.',
    answer:
      'Lifebase keeps trips and itinerary stops in linked collections. Each leg has a departure and arrival time zone. Use the itinerary to check the order of stops, and keep tickets and notes on the pages they belong to.',
    images: [
      [
        'trip-zones.webp',
        'An overnight flight from New York at 20:00 to London at 08:00 the next day, with seven hours in transit',
      ],
    ],
    why: 'Two checks before departure',
    points: [
      [
        'Check the arrival date',
        'On an overnight flight the arrival may be a different local day. Enter the date shown on each ticket and check the connecting train against the arrival time.',
        'modules',
      ],
      [
        'Start a clean packing list',
        'Keep one checklist template for essentials. Start a separate run for each trip so last month’s checked items do not hide what you still need.',
        'workflows',
      ],
    ],
    start: 'Plan a train connection',
    steps: [
      'Add the trip with start and end dates, destination and travelers.',
      'Create a flight stop linked to the trip. Set the actual departure and arrival zones. Add the train as a separate stop.',
      'Review the order in the itinerary. Link a task to the planning project to reserve seats.',
    ],
    guide: ['Trip and packing guide', 'modules'],
    limits: [
      'Times are entered by you. Check schedule changes with the carrier.',
      'Keep a separate copy of essential tickets for times when your server is unreachable.',
    ],
    questions: [
      [
        'Can I reuse a packing list?',
        'Yes. Create a checklist template and start an independent run each time you travel.',
      ],
      [
        'Can my travel partner see every trip?',
        'Only give them access to the records they need. Adding someone to the Travelers field is not a sharing invitation.',
      ],
    ],
    related: ['notion', 'todoist'],
  },
  {
    topic: 'Home and travel',
    slug: 'vehicle-maintenance',
    name: 'Vehicle maintenance',
    title: 'Build a self-hosted vehicle maintenance log · Lifebase',
    heading: 'Build a service history for each vehicle',
    description:
      'Start with Vehicles and add a Repairs table. Connect mileage, receipts, costs and reusable inspection steps without writing code.',
    answer:
      'Lifebase includes Vehicles for make, year and mileage. Add a custom Repairs collection for a service log. Each repair gets its own page for a receipt and work notes, linked back to the vehicle.',
    images: [],
    why: 'Separate current readings from history',
    points: [
      [
        'Mileage at the time of service',
        'Keep the latest mileage on the vehicle. Store the odometer reading on each repair too, so a new reading does not erase the context of a past repair.',
        'organize',
      ],
      [
        'Repeat an inspection',
        'Add a component with guided steps to Vehicles. Insert it twice with different names to keep weekly checks and annual inspections separate.',
        'modules',
      ],
    ],
    start: 'Record an oil change',
    steps: [
      'Add the vehicle. As an administrator, create Repairs with a Vehicle relation, a service date, a mileage number and a cost field.',
      'Create Oil change, choose the vehicle and attach the receipt to the document.',
      'Save a view filtered by that vehicle and sorted by service date. Check that a repair for a different car stays out of the view.',
    ],
    guide: ['Build a reusable inspection', 'modules'],
    limits: [
      'Repairs is a collection you create, not a preloaded maintenance schedule.',
      'Use consistent distance units and follow the manufacturer’s service intervals.',
    ],
    questions: [
      [
        'Can I set a reminder for the next service?',
        'Yes. Add a personal reminder on the vehicle page for the next date and update it if your mileage changes sooner.',
      ],
      [
        'Can I share just the invoice?',
        'Create a separate page containing only the invoice and share that page. Review the text and attachments before granting access.',
      ],
    ],
    related: ['ninox', 'airtable', 'homebox'],
  },
  {
    topic: 'Home and travel',
    slug: 'subscription-tracker',
    name: 'Subscription tracker',
    title: 'Self-hosted subscription tracker for recurring bills · Lifebase',
    heading: 'See which subscriptions renew next',
    description:
      'Track renewal dates, prices and account links without connecting a bank. Keep cancellation details and the latest price change beside each bill.',
    answer:
      'Subscriptions in Lifebase is a manual renewal tracker. Record the price, next renewal and website for each service. Enable Renewals on Home to see upcoming dates. No bank login or access to your email is required.',
    images: [],
    why: 'What to check before a renewal',
    points: [
      [
        'Find the cancellation deadline',
        'An annual plan may require notice weeks before billing. Keep the charge date in Renewal and set a separate personal reminder before the notice deadline.',
        'workflows',
      ],
      [
        'Compare prices fairly',
        'A monthly fee and an annual fee are not directly comparable. Add a billing period field or group plans into separate views before totaling prices.',
        'organize',
      ],
    ],
    start: 'Review a free trial',
    steps: [
      'Create the subscription with its post-trial price, renewal date and account URL. Leave passwords out of the record.',
      'Set a reminder before the trial expires. Turn on Renewals under Customize home.',
      'After the decision, record the cancellation confirmation or update the next renewal date.',
    ],
    guide: ['Configure Home', 'modules'],
    limits: [
      'The tracker cannot cancel a service or detect a price increase for you.',
      'Recording a renewal is separate from posting an expense in Personal finance.',
    ],
    questions: [
      [
        'How do I track several family plans?',
        'Add a relation to People for the account holder. Filter by that field to prepare a review for each person.',
      ],
      [
        'Can I track domain renewals too?',
        'Use Domains in Homelab for the registrar, date and affected services. Keep one authoritative renewal date to avoid maintaining duplicate entries.',
      ],
    ],
    related: ['airtable', 'notion'],
  },
  {
    topic: 'Home and travel',
    slug: 'personal-finance',
    name: 'Personal finance',
    title: 'Self-hosted personal finance ledger and budgets · Lifebase',
    heading: 'Track a household budget with a manual ledger',
    description:
      'Record expenses and transfers in your own PostgreSQL database. Learn how currencies, posted entries and corrections affect your account history.',
    answer:
      'Lifebase includes accounts, transactions, credit cards and budgets for manual household bookkeeping. Enter the currency explicitly. Once posted, an entry stays in the ledger. Correct a mistake with a reversal so both sides of the correction remain visible.',
    images: [
      [
        'ledger.webp',
        'A cash account showing its opening balance, offsetting entries and current balance',
      ],
    ],
    why: 'Follow the money between accounts',
    points: [
      [
        'Expense or transfer?',
        'Buying groceries is spending. Moving money from checking to savings is a transfer between two accounts you can edit in the same currency.',
        'modules',
      ],
      [
        'Choose who can see the ledger',
        'Review record and field permissions before sharing. Financial records are excluded from external chat and embedding providers by default.',
        'permissions',
      ],
    ],
    start: 'Check your first expense',
    steps: [
      'Set a test account currency and opening balance. Create a budget for the category you want to follow.',
      'Record an expense with an explicit amount such as USD 25.00. Check the balance and the budget after posting.',
      'If the receipt actually says USD 20.00, reverse the incorrect posting and record the correct amount. Review the history.',
    ],
    guide: ['Track spending', 'modules'],
    limits: [
      'Use only the last four digits for cards. Never store payment credentials in a note.',
      'Finance capture needs a connection. Device sync and offline capture exclude financial collections.',
    ],
    questions: [
      [
        'Is this a bank feed?',
        'No. This workflow uses transactions you enter. Compare your entries with the bank statement to find omissions.',
      ],
      [
        'Can I edit a posted transaction?',
        'No. Use a reversal. Duplicating a financial collection does not remove posting restrictions.',
      ],
    ],
    related: ['ninox', 'baserow'],
  },
  {
    topic: 'Phone sync',
    slug: 'caldav-carddav',
    name: 'CalDAV and CardDAV',
    title: 'Self-hosted CalDAV and CardDAV server for Android and iPhone · Lifebase',
    heading: 'Sync calendars and contacts with your own server',
    description:
      'Choose CalDAV for events and tasks, CardDAV for contacts or a read-only calendar link. Connect DAVx⁵ on Android or add accounts on iPhone.',
    answer:
      'Lifebase includes CalDAV and CardDAV servers. Create a separate app password for each collection and device. On Android use a sync adapter such as DAVx⁵. On iPhone add CalDAV and CardDAV accounts in Settings. Use an HTTPS address the device can reach.',
    images: [],
    why: 'Pick the connection that matches the data',
    points: [
      [
        'Calendar and reminder lists',
        'Use CalDAV for recurring events and alarms. For a task list, use a client that supports VTODO, such as Tasks.org with an Android sync adapter.',
        'devices',
      ],
      [
        'Address books',
        'Use CardDAV for contact photos. The account also needs permission to access files. Try one test contact before making this the default address book.',
        'iphone',
      ],
    ],
    table: {
      title: 'Which protocol do I need?',
      head: ['Goal', 'Connection', 'Important distinction'],
      rows: [
        ['Edit events', 'CalDAV', 'Requires write access'],
        ['Sync contacts', 'CardDAV', 'Separate from the calendar account'],
        [
          'Publish a schedule',
          'Subscription link',
          'Anyone with the link can read the published details',
        ],
        ['Copy data once', 'ICS or VCF', 'No ongoing sync'],
      ],
    },
    start: 'Test one address book',
    steps: [
      'In Settings → Device sync choose CardDAV and a contacts collection. Issue a read-only password for one device.',
      'Enter the generated username and password in the client. If it needs a path, use /dav/. Sync a test contact from Studio.',
      'Grant edits if needed. Change a disposable phone number on the device, sync and verify the result in Studio.',
    ],
    guide: ['DAV setup', 'devices'],
    limits: [
      'Avoid connecting the same collection through both Exchange and DAV on a device. It can appear twice.',
      'Custom mapped DAV folders are read-only previews. Check the fields included before connecting a client.',
    ],
    questions: [
      [
        'Can I use this without iCloud?',
        'Yes, for records in the Lifebase account. Existing iCloud entries do not move automatically.',
      ],
      [
        'Why is my calendar read-only?',
        'A calendar subscription only publishes events. For edits, use a writable CalDAV account for the original collection and check its permissions.',
      ],
    ],
    related: ['nextcloud', 'monica', 'todoist'],
  },
  {
    topic: 'Phone sync',
    slug: 'apple-notes',
    name: 'Apple Notes sync',
    title: 'Sync Apple Notes to a self-hosted server without a Mac · Lifebase',
    heading: 'Use Apple Notes with a server you run',
    description:
      'Set up plain-text iPhone notes over Exchange ActiveSync without a Mac bridge. Check which notes sync, where to create them and what stays in iCloud.',
    answer:
      'Create a Lifebase Exchange account on your iPhone and enable Notes. Plain-text notes in that account can sync both ways with Lifebase. No Mac bridge, Microsoft mailbox or iCloud account is needed for those notes. Existing iCloud folders stay separate.',
    images: [],
    why: 'Where the note lives matters',
    points: [
      [
        'Check the account first',
        'In Apple Notes, start in the Lifebase account rather than On My iPhone or iCloud. A new note in the wrong folder will never reach this server.',
        'iphone',
      ],
      [
        'Use Studio for rich documents',
        'Keep images, drawings and formatting in the original app or use Studio for documents with attachments. The Exchange route here carries plain text.',
        'workflows',
      ],
    ],
    start: 'Check a round trip',
    steps: [
      'Prepare the HTTPS server on port 443. In Device sync create One iPhone account and enable editing for Notes.',
      'Add the displayed Microsoft Exchange account on the phone with the generated credentials. Enable Notes and leave Mail off.',
      'Create a short note under that account. After it appears in Studio, append one line there and check the phone after its next sync.',
    ],
    guide: ['iPhone instructions', 'iphone'],
    limits: [
      'Sync follows the phone’s schedule. It is not instant push.',
      'Extra native folders and the separate IMAP route are previews. Test with disposable notes first.',
    ],
    questions: [
      [
        'Do I need to run Microsoft Exchange?',
        'No. Lifebase implements the ActiveSync connection. Select Microsoft Exchange as the account type in iOS.',
      ],
      [
        'Does this back up my entire Apple Notes library?',
        'No. Only notes in the Lifebase account participate. Keep a separate backup of your original library.',
      ],
    ],
    related: ['joplin', 'memos', 'nextcloud'],
  },
  {
    topic: 'AI and access',
    slug: 'local-ai',
    name: 'Local AI search',
    title: 'Self-hosted semantic search with pgvector and optional Ollama · Lifebase',
    heading: 'Search your notes with a local model',
    description:
      'Find related notes without a cloud API key. See which work runs in PostgreSQL, what adding Ollama changes and how to check provider settings.',
    answer:
      'Lifebase includes a local embedding model and pgvector. You can search notes by meaning without an API key, GPU or chat service. Connect a local Ollama endpoint if you also want generated answers. Search and chat are separate settings.',
    images: [['ai-search.webp', 'AI settings with built-in offline embeddings and chat turned off']],
    why: 'What happens to a question?',
    points: [
      [
        'Retrieval',
        'The server indexes passages as 384-dimensional vectors. Search combines semantic matches with full text, substrings and similar spellings, subject to access controls.',
        'ai',
      ],
      [
        'Generated answers',
        'A configured chat provider receives the question and relevant context. Choose a local endpoint if those passages should remain on your network.',
        'permissions',
      ],
    ],
    start: 'Check search before adding chat',
    steps: [
      'In Settings → AI & search choose Built-in · offline for embeddings and Off for chat. Check the photo setting independently.',
      'Write a note about replacing a leaking kitchen tap. Once indexed, compare an exact search for tap with a related phrase such as plumbing repair.',
      'For Docker Desktop with Ollama on the host, use http://host.docker.internal:11434/v1 for chat. Load an installed model, test the connection and save.',
    ],
    guide: ['Configure AI providers', 'ai'],
    limits: [
      'Local means the server, not the browser. A remote phone still needs a route to that server.',
      'An external embedding provider receives text for indexing, including private pages. Changing embedding models queues a rebuild.',
    ],
    questions: [
      [
        'Does Ask AI work without a chat model?',
        'It can retrieve excerpts and extract checklist or Todo: lines. Generating a written answer requires chat.',
      ],
      [
        'Does connecting Ollama change my search index?',
        'Not when you change only chat. Embedding model, provider, endpoint or dimension changes affect the index.',
      ],
    ],
    related: ['khoj', 'mem0', 'obsidian'],
  },
  {
    topic: 'AI and access',
    slug: 'mcp-permissions',
    name: 'MCP permissions',
    title: 'Self-hosted MCP server with scoped access and rollback · Lifebase',
    heading: 'Give an AI agent access to one collection',
    description:
      'Limit an MCP client to selected records and fields. Test a denied read, review proposals and undo a credential’s changes without rewinding the whole workspace.',
    answer:
      'Lifebase exposes a built-in MCP server at /api/v1/mcp. Assign separate credentials and start with read access to only the collection and fields the assistant needs. Use Inspector to check both an allowed read and a denied one before enabling writes.',
    images: [['rollback.webp', 'Rollback review showing which records a research assistant changed']],
    why: 'Keep a research assistant out of private notes',
    points: [
      [
        'Scope the input',
        'Use Books for a reading assistant. Allow title and author, leaving private notes and contact data out. Do not grant future collections by default.',
        'permissions',
      ],
      [
        'Check the output',
        'Inspect a permitted book and a denied field. Test search with a phrase that occurs only in the hidden text. Review any proposed changes before applying them.',
        'api',
      ],
      [
        'Keep changes attributable',
        'Use one credential per integration. A shared key makes it harder to undo the work of just one client.',
        'rollback',
      ],
    ],
    start: 'Rehearse a correction',
    steps: [
      'Connect an MCP client to the HTTPS endpoint with a restricted credential. Test on disposable records.',
      'If edits are necessary, permit only the required operation and fields. Make one test edit and then edit another page yourself.',
      'In Settings → Rollback, review the earlier snapshot. Pause the agent and select it under What to undo. Check that your independent edit is outside the selection.',
    ],
    guide: ['Agent permissions', 'permissions'],
    limits: [
      'Rollback records changes from RC5 onward. It cannot recall information already sent to another service.',
      'Snapshots are retained for seven days by default. Keep separate operational backups for full recovery.',
    ],
    questions: [
      [
        'Does MCP require a hosted chat provider in Lifebase?',
        'No. The MCP client can use its own model. Review where that client sends content it reads.',
      ],
      [
        'What if I edited the same record after the agent?',
        'Later edits by others are excluded from an agent rollback by default. Review the affected pages before including any of them.',
      ],
    ],
    related: ['mem0', 'khoj', 'fibery'],
  },
]
