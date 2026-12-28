# Organize your workspace

## Start with an import

In **Settings → Import & export**, choose the format of your current files. Try a few notes in an empty workspace before moving the rest.

- **Obsidian:** ZIP the Markdown vault with its attachments. Check an internal link, an image and a nested note after importing.
- **Notion:** export pages as Markdown and CSV. Use the Notion Markdown export option and check relations separately. An export may not carry over the original database behavior.
- **Spreadsheets:** each CSV creates a new collection. Put the title first. Other columns import as text, including dates and amounts. Rebuild relations, formulas and saved views separately. [Try a sample import](https://www.lifebase.dev/use-cases/import-data/) before moving a large table.
- **Contacts and events:** use vCard or iCalendar for a one-time copy. Use [device sync](apple-sync.md) for ongoing changes.

Ordinary imports merge. **Restoring a Lifebase snapshot replaces workspace content, starts fresh revision history and removes [rollback snapshots](ROLLBACK.md).** Make an [operational backup](BACKUPS.md) first if you need to keep that history.

## Save a view

Use the task from [your first project](first-project.md#connect-a-task) or any task linked to a project.

1. Open **Tasks** in **Table** layout. Choose **Filter & sort → Filter**.
2. Change **Title** to **Project**. Leave the operator at **contains**. Open **Choose project**, type `Kyoto` and select `Weekend in Kyoto`. This includes tasks linked to the trip even if they also belong to another project.
3. Check the count above the table. You should see `Reserve train seats`. Choose **Due** under **Sort by** and uncheck any columns you don’t need.
4. Choose **Save view**, enter `Kyoto tasks` and choose **Save**. Reopen it under **Saved views** in the sidebar. Changes to the tasks appear here automatically.

To see only tasks due today, add a second filter: **Due → is → `@today`**. Every filter must match. Choose **Save view → Save a copy** with a new name to keep the original list. If the list is empty, use **Remove filter** beside the date and check the task’s **Project** link. A mention in the document doesn’t fill in the Project field.

## Put a view on Home or in a document

- On **Home**, choose **Customize home**, check `Kyoto tasks` and choose **Save home**. The widget shows up to eight matches. Open its heading to see the full view.
- In the project document, place the cursor on a new line. Choose **Insert view or page**, search for `Kyoto tasks` and select it. **Remove embed** takes it out of the document without deleting the view or its records.

Saved views are personal. To show someone else the underlying records, [share the pages](sharing.md) with them.

## Choose a layout

- **Board:** under **Filter & sort**, group by **Project** to see the trips side by side. Group by **Status** instead to drag tasks between columns or move them with the menu on each card.
- **Calendar** and **Timeline:** use **Filter & sort → Date** to choose which date field places a record on the schedule. If a task is missing, check that the chosen field has a date.
- **Table:** drag a column edge to resize it. Use **Alt + arrow keys** to move between cells. Select rows with the checkboxes to make a change to several records at once.

![Kyoto tasks in Board layout, filtered by Project and sorted by Due. The one matching card is Reserve train seats.](images/kyoto-filter.webp)

If a layout is missing, an administrator can enable it in **Customize object**.

## Tag new tasks automatically

If you have access to **Settings → Automations**, try this in a test workspace:

1. Under **New automation**, name the rule `Tag Kyoto tasks`. For **When**, choose **Tasks** and **are created**.
2. Check **Only if**. Set **Project → contains** and choose `Weekend in Kyoto`.
3. Choose **Add tag**, enter `kyoto` without a `#`, then choose **Create automation**.
4. Create one task with the project already selected and another without it. Check that only the first has `#kyoto`. An **are created** rule skips existing tasks and won’t run when you add a project later.

Uncheck **Enabled** beside the rule to pause it. Pausing a rule leaves tags it already added in place.

## Add structure only where it helps

Open the collection gear to customize fields. For a reading list, install **Books** and fill in **Author**, **Status** and **Rating**. Use **Recommended by** to connect the book to a person. In the book’s document, type `[[` to link a related note. Open **Graph** to explore the connections.

To make a collection from scratch, use **+** beside Workspace. For an equipment list, create number fields `price` and `quantity` and a formula `price * quantity`. Check it on one record before importing data. A rollup such as `sum cost repairs` reads linked records.

## Group records into folders

Under **Customize object**, enable hierarchy and save. Choose **Hierarchy → New folder**, enter `Travel/Japan` and select a first record. An empty folder disappears. To move the record out, choose **Move → Top level** and **No parent**.

Folders are labels. A parent page can pass on access, so review sharing when changing a parent.

## Undo an edit

Open the page’s **…** menu and choose **History**. Expand a version to check the fields and document, then choose **Restore version**. This adds a revision, so the intervening versions remain available.

If two people edited at once, **Save as a copy** keeps your draft on a separate page. **Discard draft** loads the latest server version instead. If your browser closed before an edit finished saving, reopen the page in the same browser and check for **Recovered draft · Save**.
