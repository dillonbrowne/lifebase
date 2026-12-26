# Roll back changes

If an agent makes a mess, undo what it changed without touching your own work. An administrator can also take the whole workspace back to an earlier point. Open **Settings → Rollback**.

Rollback requires RC5 or later. It covers changes made after you upgrade.

## When snapshots are taken

| Snapshot | When |
| --- | --- |
| **Before an agent** | Before the first change by an API key, connected app or agent, then every hour while it keeps working |
| **Daily** | Once a day, if anything changed since the last snapshot |
| **Manual** | When you choose **Take a snapshot** |
| **Before a rollback** | Every time, so you can undo it |

Changes made by a [synced device](DEVICE-SYNC.md) can be undone too, but a device does not trigger its own snapshot.

A snapshot lists which saved version of every page and collection was current. It does not copy their contents, so 10,000 pages need about 200 KB. Lifebase keeps snapshots for 7 days. Set `LIFEBASE_SNAPSHOT_DAYS` to keep them for 1 to 90 days.

## Undo an agent’s changes

1. Choose **Review** beside the snapshot from before the problem.
2. **Pause** the agent, so it cannot change anything else while you look.
3. Under **What to undo**, choose the agent. Choose **Everything since this snapshot** to undo everyone’s changes.
4. Check the list. Pages someone else edited after the agent stay as they are unless you include them.
5. Choose **Roll back**.

![Rollback review for a research assistant: three pages go back to an earlier version and one new page moves to Trash.](images/rollback.webp)

Pages go back to the version from before the agent. Pages it deleted come back, and pages it created move to Trash. Nothing is erased: the rollback is saved as a new version in each page’s history.

The rollback applies completely or not at all. If anything changed since you opened the review, Lifebase asks you to look again. Other saves wait while it runs. In our test, 10,000 changed pages took about 7 seconds.

To change your mind, choose **Undo this rollback**, or review the **Before a rollback** snapshot.

## What it restores

- Pages: text, properties, tags, links, folder, parent and attachments
- Collections: properties and setup. New collections are turned off
- Your own views and dashboard, and the workspace’s automations, if you choose to include them

Lifebase does not record who changed views, dashboards or automations, so undoing one agent leaves them alone by default.

## What stays as it is

- **Posted transactions.** [Add a reversal](modules.md#track-spending) instead.
- **Anything already sent,** such as emails and webhooks.
- **Sharing, members, keys and permissions.**
- **Pages you cannot see or change,** including other people’s private pages.
- **Anything that would no longer be valid,** such as a property that a newer page still uses.

The review lists these with the reason.

## Who can use it

Only a signed-in workspace owner or administrator. API keys, connected apps and agents cannot list, use or delete snapshots, whatever their permissions.

An administrator can pause any agent in the workspace. Only its owner can resume it, except for a service account.

## Snapshots are not backups

Snapshots are stored in the same PostgreSQL database as your content. They work the same with one server or [several replicas](CLUSTER.md), and need no extra volume or bucket, but losing the database loses them too. Set up [scheduled backups](BACKUPS.md) as well. Studio reminds the instance owner when no backup is scheduled.

Restoring a Lifebase export replaces the workspace’s history, so it also removes its snapshots.
