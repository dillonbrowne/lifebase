# Organize your workspace

## Start with an import

In **Settings → Import & export**, choose the format of your current files. Try a few notes in an empty workspace before moving the rest.

- **Obsidian:** ZIP the Markdown vault with its attachments. Check an internal link, an image and a nested note after importing.
- **Notion:** export pages as Markdown and CSV. Use the Notion Markdown export option and check relations separately. An export may not carry over the original database behavior.
- **Spreadsheets:** use CSV. Check dates, money and the destination collection before importing a large table.
- **Contacts and events:** use vCard or iCalendar for a one-time copy. Use [device sync](apple-sync.md) for ongoing changes.

Ordinary imports merge. **Restoring a Lifebase snapshot replaces workspace content and starts fresh revision history.** Make an [operational backup](../README.md#storage-and-recovery) first if you need to keep that history.

## Save a view

1. Open **Tasks** and choose **Table**. Filter the Project field to your trip. Add a due date filter using `@today` if you want the date to advance automatically.
2. Select **Save view**, give it a recognizable name and save. The filter changes what you see, not which tasks exist.
3. In **Customize home**, add the saved view. In a project document, use **Insert view or page** to find the same view.

Choose **Calendar** for a day’s schedule, **Timeline** for a range of dates or **Board** to move items between statuses. If a layout is missing, an administrator can enable it in **Customize object**.

## Add structure only where it helps

Open the collection gear to customize fields. For a reading list, install **Books** and fill in **Author**, **Status** and **Rating**. Use **Recommended by** to connect the book to a person. In the book’s document, type `[[` to link a related note. Open **Graph** to explore the connections.

To make a collection from scratch, use **+** beside Workspace. For an equipment list, create number fields `price` and `quantity` and a formula `price * quantity`. Check it on one record before importing data. A rollup such as `sum cost repairs` reads linked records.

## Group records into folders

Under **Customize object**, enable hierarchy and save. Choose **Hierarchy → New folder**, enter `Travel/Japan` and select a first record. An empty folder disappears. To move the record out, choose **Move → Top level** and **No parent**.

Folders are labels. A parent page can pass on access, so review sharing when changing a parent.

## Undo an edit

Open the page menu and choose **History**. Restore the version you want. This adds a revision, so the intervening versions remain available. If two people edited at once, use **Save as a copy** to keep both drafts before reconciling them.
