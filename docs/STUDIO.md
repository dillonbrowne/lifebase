# Using Studio

Capture, write, organize and customize a workspace. See also [sharing](ACCOUNTS.md#share-pages), [AI and search](AI.md) and [iPhone sync](apple-sync.md).

## User mode and Studio mode

Open **Settings → General** and choose **Switch to User mode** or **Switch to Studio mode**. On a phone, open the menu and tap your profile to reach Settings.

- **User mode** puts everyday tasks first. Open **All collections** to see the full list. Capture a thought, edit a record, share a page, sync a device or [connect ChatGPT or Claude](PERMISSIONS.md#what-am-i-sharing). Need a collection you don’t have? In **Settings → General → Need a new collection?**, describe it and choose **Request a collection**. Alternatively, **Copy request** to paste it into a message.
- **Studio mode** adds the full navigation and the design, automation, backup and administration tools your permissions allow. Switching modes never changes those permissions.

Desktop remembers your last choice separately for each workspace. Administrators start in Studio mode and other members in User mode. Phones and tablets always open in User mode. Switching to Studio there lasts until you reload or leave the app and doesn’t change your desktop choice.

If everyone in your household should open the same workspace, see [Use shared workspaces only](ACCOUNTS.md#use-shared-workspaces-only).

## Capture

⌘/Ctrl+J sends a thought or task to Inbox. ⌘/Ctrl+K finds pages by text, properties, tags and meaning. Start with `>` to run commands. ⌘/Ctrl+\\ toggles navigation. Shortcuts, appearance and owner name are in Settings.

### Capture offline

While Studio is open, **Quick capture → Save on device** stores a personal draft in this browser. In **Inbox**, send or discard it after reconnecting. Sending rechecks permissions. Finance captures require a connection. This does not cache a complete workspace for offline use.

## Write

Every record has a document. Start a paragraph with `/` for insertions, `[[` to link pages, or open Markdown source. Use `[[Page#Heading]]`, `[[Page|alias]]`, or Copy block link. `{{view:tasks}}` embeds a collection. Search for saved views and pages under **Insert view or page**. Parent and relation pickers support typing, arrows and Enter.

## Recover edits

Studio autosaves after a short pause and keeps pending edits in this browser’s IndexedDB. Reopen the page in the same browser to recover a draft. On a conflicting edit, compare the saved page, then use **Save as a copy** to preserve both versions or **Discard draft** to load the latest server version. History is in the page menu; restoring adds a new revision.

## Organize

Make a child page or a named relation with optional start and end dates. Convert a note using its type menu. Trash is reversible. The global graph includes links, field relationships and hierarchy. Click nodes to open them or drag to rearrange.

### Folders and hierarchy

**Customize object → Enable hierarchy** controls folders and nesting independently for each collection. Books, Recipes, People (Contacts), Notes, Tasks and Projects are among those enabled by default. Select **Hierarchy** to browse, expand branches or save a filtered tree as a view. **New folder** takes a path such as `Dinner/Weeknight` and a first record. Folders exist while they contain visible records. To return a record to the root, choose **Move → Top level** and **No parent**. Turning hierarchy off preserves paths, parent links and saved views.

Folders are labels within one object, so moving a record between folders does not change its sharing or move other records. Parent pages can affect inherited access. The tree nests a record beneath its parent when both are visible in the same folder and collection. The API uses optional `hierarchy` booleans on definitions and views, `folderPath` on records (`""` for the root) and `parent` for page IDs. Paths follow the `$parent` field permission. Changing a record's location requires Manage access, full field visibility, `records.update`, `records.move` and write access to `$parent`.

## Customize

Use the Workspace `+` to create an object, or the collection gear to change the schema, default content, page sections and layout. Keys remain stable across renames. Changes invalidating existing records are rejected. Formula examples: `price * quantity`, `(revenue - cost) / revenue * 100`. Rollups use `count`, `sum price`, `average rating`, or `lookup email`; append a target slug to narrow a rollup, e.g. `sum cost repairs`. They read directly linked records.

## Views

Choose Table, List, Board, Calendar, Gallery, Timeline, Graph or Canvas. Resize table columns, move between cells with Alt + arrows, and select up to 100 rows for atomic changes. Group boards by a select or status field. Drag cards or use their menus to move them. Calendar offers month, week, day and agenda modes. Timeline supports one-, two- and four-week ranges and rescheduling by drag or date picker. Filter with `@today` for a rolling date. Save a view to pin it in navigation, embed it or add it to Home. Graph and Canvas lay out up to 350 matching records.

## Phones and tablets

Studio adapts to phones held upright or sideways, and to tablets. For a full-screen app, open Lifebase over HTTPS and add it to your Home Screen from the browser's share or install menu.

- **Getting around:** Home, Search, Capture and Inbox are at the bottom of the screen. **Menu** opens the sidebar. Tap the current tab again to return to the top.
- **Closing things:** go back, swipe a dialog down or swipe the menu left. This closes only what is open and leaves you on the same page.
- **Unfinished forms:** a new record or quick capture you close by accident is there when you open the form again, until you save it, choose **Cancel** or reload. Other dialogs ask before discarding changes.
- **Weak signal:** **Saved on this device** means this browser has stored your draft. Lifebase retries when it can reconnect. If the tab closes first, reopen the page in the same browser to recover the draft. If you see **Not saved · Retry**, keep the tab open. Check your connection and available browser storage, then select **Retry**. **Saved** means Lifebase has received the edit.
- **Tables:** tap **Select** above the names to choose several rows. Swipe sideways for more columns.
- **Calendar:** in the month view, a dot marks each day with records. Tap a day to list them.
- **Settings:** choose a section, then **All settings** to go back.
- **Editor:** on a phone, the toolbar appears above the keyboard while you type. Swipe it sideways for more tools. It hides when a phone on its side has too little room.
- **Graph:** drag with one finger to move around, pinch to zoom, and tap a record to open it.

Diagrams, non-Latin fonts and the barcode decoder download the first time you use them, so open each one online once before relying on it offline.

## Home

In User mode, choose **Pin collections** to put up to twelve shortcuts on Home. Choose **Edit shortcuts** to move or unpin them. These choices are yours in this workspace. Tap a shortcut to open the collection or **+** to add a record. **New** lets you search collections and puts pinned and frequently used ones first. **My tasks** includes tasks you own or that were assigned to you.

To hide your shortcuts without losing the list, turn off **Show my collection shortcuts on Home** in **Settings → General**.

**Collection requests** appear on Home and in notifications. In Studio mode an administrator can create a collection, browse modules or choose an existing collection with **Notify with collection**. The requester gets a link to open it. Sharing and role permissions still apply.

Choose **Customize home** to arrange widgets, change widths and show or hide the cover. Resize the sidebar and split pane by dragging their separators or using the arrow keys.

## Appearance

In **Settings → Appearance**, choose Color (Forest green by default) or Monochrome. Both support Light, Dark and System. Pick one of seven accents, use the color picker or enter a six-digit HEX value. Studio adjusts shades for contrast, and Monochrome remembers your accent and icon preference. **Reset** returns to Forest. **Save appearance** applies your personal preferences across devices; leaving the panel discards unsaved previews.

## Modules

New workspaces start with all [built-in modules](modules.md) enabled. **Settings → Modules** lets administrators disable or re-enable a whole module, change sidebar visibility and order, and install JSON manifests such as [the reading club example](../examples/reading-club.json). TypeScript modules use `defineModule`, `object` and `property` from `@lifebase/module-sdk`. Installation validates the complete manifest in one transaction. Modules are declarative data, not downloaded code.

### Install and update

Existing workspaces keep their selections. When installing a missing module, administrators can attach Contacts to People, Calendar to Meetings and Trips to an existing travel collection. Map compatible properties in the preview. Updates are additive and version checked. **Customize object** controls the ordered set of enabled layouts and the default separately for each object. Hiding a layout preserves saved views for later. Definitions predating layout selection keep all eight layouts.

### Checklists, trips, recipes and habits

Open **Customize object → Features & components** to reuse a tool independently. Follow the [inspection timer walkthrough](modules.md#build-a-collection-from-reusable-features) to create a component, insert it twice and preview an update.

**Checklists** starts independent runs from versioned templates, including conditional packing items. **Trips** shows stops in chronological order with local departure and arrival zones. **Recipes** scales ingredient fractions without rounding, creates shopping lists and provides step timers. **Habits** records daily check-ins. Enable Timeline, Renewals or Checklists in **Customize home**. In **Share and discuss**, set personal one-time or recurring reminders; snooze or dismiss them in **Shared with me**.

### Codex

Codex resolves approved standards by repository, language, framework, directory and file glob. Use **Resolve coding standards**, `POST /api/v1/codex/resolve`, MCP `resolve_codex` or Code Mode `codex.resolve`. `codex.approve` governs approved records. `POST /api/v1/modules/run` creates a checklist or scaled shopping list from a source ID and version.

### Personal finance

Personal finance uses explicit amounts such as `USD 25.00` and only the last four card digits. Set an opening balance before posting. Transfers require two different, editable accounts with the same currency. Posted records are immutable; use a reversal to correct a posting. Balances and budgets use visible postings. Delegated posting needs `finance.post`. External chat context and remote embeddings exclude finance records by default; `LIFEBASE_FINANCE_EXTERNAL_AI=true` opts in.

## Automations

Configure create, update or daily triggers and a condition. Actions can set a property, tag a record or create a linked task. `{{title}}` interpolates the record title. Automated tasks do not recursively trigger rules. Recurrence creates the next task on completion.

## Portable data

Settings → Import & export handles Markdown, ZIP vaults, CSV, vCard, iCalendar and Notion Markdown exports. A Lifebase ZIP includes typed JSON, attachments, Markdown with frontmatter, CSV and an HTML reading copy. Restoring a Lifebase snapshot replaces objects, records, settings, rules and views and starts fresh revision history. API keys remain server-local. Other imports merge into the workspace. Uploads allow 20 MiB per attachment and 60 MiB per request. ZIP expansion is limited to 128 MiB and 10,000 entries. Use operational backups for large workspaces and revision history.
