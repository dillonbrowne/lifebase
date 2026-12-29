# Share a page safely

Pages start private. Try sharing a single project before granting access to a whole space.

When creating a top-level page, check the workspace and leave **Only you** selected, or choose **Choose people** or **Everyone except guests**. Editing is optional and requires write permission. The page and its sharing choices save together. To share a local draft, first save it to Lifebase.

On the page, check the audience near the title. Open **Share and discuss** to review grants and links. A child page can inherit access from a parent or primary space.

## Invite a collaborator

1. In Studio mode, open **Settings → Members** and invite the person to the right workspace. Choose a guest for someone who only needs selected pages. The installation owner can also choose [shared-only access](ACCOUNTS.md#use-shared-workspaces-only).
2. Send the invitation privately. It lasts seven days and the email address must match. Ask the recipient to sign in and select **Join workspace**.
3. Open the project and choose **Share and discuss**. Give **Comment** access for feedback or **View** for reading. To edit, the person also needs a role that permits writing.
4. Ask them to open the project. A linked note stays private unless they can access it separately. Check descendant access before sharing a parent.

## Diagnose missing or unexpected access

An administrator can open **Settings → Permissions → Inspector**. Select the member, operation and record. Check the specific property if only part of a page is missing. An explicit denial wins over a grant. A permission profile alone does not expose a private record.

Remove an individual grant in **Share and discuss**. Check groups, primary space and parent grants as well. If the person still has a sharing path, they may still be able to open the record.

## Give an integration a smaller scope

Create a service account and a profile limited to the collections and fields it needs. Share only the intended pages with that identity. Before connecting it, inspect a permitted record and one it should not see. Suspend the service account to stop its key.

For scheduled AI work, choose the profile in **Settings → Agents & review**. Review each proposal before applying it. See the [permission reference](PERMISSIONS.md) for field names and client limits.
