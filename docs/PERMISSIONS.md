# Permissions, agents and schema review

## What am I sharing?

**Example: Claude can read Notes and Tasks.** It can’t see your other collections, edit anything or run a full-text search. To set this up:

1. In Lifebase, open **Settings → Connected apps → Claude** and copy the address. In Claude, open **Settings → Connectors → Add custom connector**, name it Lifebase, paste the address and choose **Connect**. For ChatGPT, choose **ChatGPT** in Lifebase and follow its instructions instead.
2. Sign in to Lifebase. Check the app, its return address, your email and the workspace. If anything looks wrong, choose **Deny**.
3. Choose **what the app can do**. For a read-only request you’ll see **What can this app read?** If several actions are offered, leave only **Read** checked. **Search** allows full-text search, **Create** adds records, **Edit** changes existing records and **Move to Trash** removes them from your active collection.
4. Choose **which data it can use**. Select **Choose specific types**, find **Notes** and check it. Change the search to **Tasks** and check it too. Searching the list doesn’t change your selection. Leave **Stay connected** off for this example.
5. Read the sentence above **Allow access**. It should say the app can read Notes and Tasks. Choose **Allow access** to finish.

![Example consent screen with synthetic data. 1: Check the actions. 2: Choose the record types. 3: Decide whether to stay connected. 4: Review the summary before allowing access.](images/consent.png)

**All except one:** choose **All current record types**, then **Choose specific types** and uncheck the exception. While searching, **Select matching collections** adds only matches and keeps earlier choices. **Clear all** resets every selection, including advanced permissions, renewal and expiration. Choosing a whole collection includes future records you can access there. Future collections aren’t included.

The app gets only what it requested, you approved and the workspace allows. Page permissions still apply. Under **Advanced**, you can narrow individual actions, properties, spaces and records or apply a permission profile. Check the limits in the summary.

### Share only selected records

For a trip, you might want to share an itinerary and a packing list without sharing every note. Select their collections, then open **Preview or choose records**. Search by title and check **Only selected records** before ticking each page. This excludes new records and disables creation and collection design. Edits to the selected pages remain visible within the allowed fields. Losing access to a page also removes the app’s access.

To reuse your choices, enter a name and select **Save selection**. The list is personal to this workspace. Choose the appropriate collections and **Use** the list next time. Changing or forgetting the list does not change existing connections. If a record is no longer available under the current limits, review the selection before approving.

Under **Advanced**, choose **End access after** to stop access at the end of a day in your current time zone. **Stay connected** lets the app renew access without another sign-in, up to any expiration you chose. It grants no additional permissions.

### Review or stop access

Open **Settings → Connected apps**. Check the workspace, status and last use. In the connected workspace choose **Review access** to see allowed actions by collection, limits and **Recent activity**. Read includes listing and filtering records. Search adds full-text search. Moving records to Trash can be granted independently of editing. Managing saved views requires Code Mode.

- **Reduce access** removes permissions immediately. Adding them back requires a fresh approval.
- **Pause** temporarily stops requests. **Resume** restores access within the remaining limits.
- **Reconnect** guides you through a new approval. Approving replaces the previous connection for this account and app, even if it used a different workspace. Denying leaves the existing connection in place.
- **Revoke** disconnects the app. It cannot remove copies the app already received.

### Troubleshooting a connection

Open **Check connection setup → Run checks**. The checks request public app and sign-in information without your session. A pass confirms reachability from your browser. ChatGPT or Claude must also reach the public HTTPS address from their network.

- **Why can’t I select Edit?** The app must request edits, and your role and workspace must permit them. Check **Read** first. If you only see read access, reconnect with an app that requests edits or ask the administrator to check your permissions.
- **Why is search missing?** Reading and searching are separate. The app needs to request both. If **Search** is offered, check it along with **Read** and choose the collections to search.
- **Why is the app connected but can’t see anything?** Check the connected workspace. Open the records yourself there, then reconnect and make sure their collections are checked. If they still don’t appear, check the space, record and field limits with your administrator.

## Permission profiles

In **Settings → Permissions**, owners and administrators can create named, versioned profiles. Start with a preset or select individual cells in **Data**, **Structure** and **Views**. Expand an object to limit readable and writable properties independently, or to set explicit denials. `$title`, `$body` (including the rich document), `$tags`, `$links`, `$parent` and `$cover` are built-in properties. An omitted field list means all properties; `[]` means none.

- **Assignments** applies profiles to members and groups. Grants combine, explicit denials win, and space, record and field restrictions narrow the result. Profiles do not grant access to private pages: the member still needs ownership or a sharing path. A space restriction checks primary space, not secondary placements. Removing the last assignment leaves access closed; use **Restore role access** to return to the standard membership role. Owners and administrators retain administrative access through their sessions.
- **Clients** sets a workspace ceiling or blocks an OAuth client. **Inspector** checks an operation against a member or custom key, optionally for a property and a record. **Audit** lists recent decisions, actors, credential IDs and request references.
- For `records.convert`, select a different **Destination object** in Inspector or pass its slug as `destination` to `POST /api/v1/permissions/inspect`. Conversion requires read, update and convert on the source, read and create on the destination, unrestricted readable and writable fields on both, and Manage access to the record. Omitting the destination returns a denied decision.
- **Service account** creates a separate integration identity with a key. Share pages with that member or one of its groups. Suspending the service stops its key. The instance owner can map identity-provider group claims to workspace groups under **OIDC groups**; managed memberships are reconciled on sign-in.
- **New object types** are excluded until explicitly granted unless you opt into future permissions. Object and property grants bind to stable IDs. Recreating a deleted property with the same key does not recover an earlier field allowlist. Field-limited searches use only projected text so hidden content cannot influence vector ranking. Attachment reads require a visible reference with `files.read` and full field visibility on its object.

## Agents

**Settings → Agents & review** lets you create an agent with instructions, a profile, an optional model override and a manual, daily or weekly schedule. The agent uses the workspace chat provider and only its permitted context. Review proposals in Ask AI or the run history. Applying one sends the stored run ID, section and index; the server rechecks the grant and source visibility and applies that item at most once. Scheduled runs do not automatically publish proposals. If an agent or connected app makes unwanted changes, [pause it and roll them back](ROLLBACK.md).

## Automation limits

**Settings → Automations** supports profile limits for workspace rules. A rule can narrow the triggering identity’s access. Changing a rule’s enabled state does not expand its grant. Delegated `automations.manage` rules are personal to the installing session identity or credential and run on its create/update requests. Workspace-wide and daily rules require an administrator. Module installation requires `modules.install`, object creation permission for new types and the relevant view permissions.

## Schema review and upgrades

Use **Customize object → Submit for review** or `POST /api/v1/changes` with `{name, objects, views?, migrations?}`. Each migration specifies `{id, version, data}` for an existing record and supplies its complete proposed properties. Include the target definition and update file and relationship references separately. Reviewers can compare the current and proposed definitions in **Agents & review**. Approval rechecks the requester, baseline, dependencies and record versions in a transaction. Stale proposals need a new preview. Personal views must be installed by the originating account.

To revert a definition, load a version from **Definition history**, then save or submit it. This creates a new revision. If existing records no longer fit, include compatible record migrations. Loading an older definition does not rewind record history.

Before upgrading, create and verify an [operational backup](BACKUPS.md). Migrations 23–26 add account recovery, DAV connections and metadata, posting guards and reminder scheduling. Existing records stay in place. Existing legacy keys keep their scopes and can be converted in **Settings → API**. For a server downgrade, restore the pre-upgrade backup into a new database and use the matching application version.
