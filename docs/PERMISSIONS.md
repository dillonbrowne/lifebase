# Permissions, agents and schema review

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
