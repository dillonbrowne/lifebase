# Accounts, sign-in and sharing

Set up the owner account, invite people, choose how they sign in and control who sees each page. For fine-grained profiles and API keys see [permissions](PERMISSIONS.md).

## Set up the owner

Choose **Set up owner account** or visit `/setup`. Enter the owner setup code (`LIFEBASE_PASSWORD`), your name and email. Create a passkey, confirm an email link if SMTP is configured, or choose a password of at least 12 characters if enabled. This claims the original workspace once and invalidates legacy browser sessions. Keep `LIFEBASE_PASSWORD` unchanged and retain the `secrets` volume: `accounts.key` secures Better Auth and `ai.key` protects saved provider credentials. If setting `BETTER_AUTH_SECRET` yourself, use a persistent random secret of at least 32 characters.

**After RC5:** new databases default to passkeys. Upgrades retain password sign-in unless explicitly disabled. If multiple methods are available, choose **Use a password** to show the email and password fields. A password-only account installation shows them directly. To opt in on a new deployment set `LIFEBASE_PASSWORD_LOGIN=true`. See [declarative sign-in settings](CONFIGURATION.md#sign-in-configuration) for managed fields and provider examples.

## Invite people

In [Studio mode](STUDIO.md#user-mode-and-studio-mode), open **Settings → Members**. Enter the person's email, choose a role and select **Create invitation**. Send the seven-day link privately to that address. The recipient signs in or creates an account, checks the address and chooses **Join workspace**. The shared workspace opens immediately. Switching workspaces in the sidebar changes the account’s active workspace; reload older tabs.

Before joining, check who invited you, your role, the workspace and whether joining will disable personal workspaces. If the address is wrong, select **Use another account**. To change a pending invitation, cancel it before sending a replacement to the same address.

Registration defaults to `LIFEBASE_REGISTRATION=invite`; `open` allows self-registration and `disabled` blocks new sign-ups and invitations.

### Use shared workspaces only

For a household with one workspace, the **installation owner** can make these choices in the original workspace under **Settings → Members**:

- **For yourself:** uncheck **Personal workspace** next to your name. If the original workspace is called “Personal”, give it a shared name such as “Household” and choose **Use shared only**. This renames the original workspace for everyone. It keeps its records, administration and page permissions.
- **For a new account:** uncheck **Allow a personal workspace** before creating the invitation. Leave it checked to give a new member their own empty workspace too.
- **For an existing member:** uncheck **Personal workspace** next to their name and confirm. Recheck it to restore private workspaces or create an empty one if needed. Another invitation alone won’t restore disabled access.

The original workspace always counts as shared. Other workspaces count as shared while another person belongs to them. A shared-only account cannot create a workspace, switch to a private one or change its own policy. Private data stays in place; credentials and devices for those workspaces cannot connect while access is off. Removing someone from their last shared workspace leaves them without access until they join another. Previously downloaded copies stay on their devices.

This choice is separate from User mode and from record sharing. For example, invite a household member as an editor, then [share](#share-pages) a shopping list with edit access. Your other private pages stay private.

## Share pages

Pages start private. **Share and discuss** grants view, comment, edit or manage access to individuals, groups or all non-guests. Page ownership can be transferred to a writer. Owners and admins manage membership and schemas, editors can write, viewers and guests cannot edit canonical records. A workspace role alone does not expose private pages. Guests are excluded from workspace-wide grants and external references. A comment grant allows discussion without editing. Mentions and assignments appear in **Shared with me** for recipients with access.

### Inheritance, spaces and public links

Opt into descendant access or move a page into a primary space to inherit its grants. Turn off inheritance for a restricted page. Additional placements organize a single record without granting access or duplicating history, files or vectors. Links do not grant access to linked records. Expiring public links expose read-only page text. An external workspace grant is available when the sender administers the destination. It defaults to read-only. Only the page owner can explicitly map a source object to a destination type to let destination writers update the original title and Markdown. Removing the source grant revokes access. Favorites, reminders, views, display preferences, recent pages and unsaved drafts are personal.

## Sign-in methods

Use HTTPS or `localhost` and the same hostname in `LIFEBASE_URL` for WebAuthn. `LIFEBASE_PASSWORD_LOGIN=false` disables password login, including the legacy form. `LIFEBASE_PASSKEY_LOGIN` and `LIFEBASE_MAGIC_LINK` default to true. Email sign-in requires `LIFEBASE_SMTP_URL` and a deliverable `LIFEBASE_MAIL_FROM`; users confirm a single-use link within ten minutes. Invitations bind enrollment to an address. In **Settings → Security**, add a second passkey and generate eight single-use recovery codes. Keep them offline; generating a set invalidates the previous one. Redeeming a code signs out earlier sessions. Managed OIDC and authenticator-protected accounts use their own recovery methods.

## Single sign-on (OIDC)

The original owner can add providers under **Security → Single sign-on**, including Authentik, Keycloak, Authelia, Pocket ID, Zitadel, Microsoft Entra, Google, [Cloudflare Access](CLOUDFLARE-ACCESS.md#sign-in-to-lifebase-with-access) and custom issuers. Register the callback `<LIFEBASE_URL>/api/auth/callback/<provider_id>` at the issuer. Supply the issuer URL, client ID and secret. Discovery must expose a JWKS URI and the provider must return a verified email. Restrict sign-in domains and optionally map `groups` claims to roles in the original workspace. Membership managed by a mapping is reconciled on sign-in. For an environment-managed provider use `LIFEBASE_OIDC_ISSUER`, `LIFEBASE_OIDC_CLIENT_ID`, `LIFEBASE_OIDC_CLIENT_SECRET`, optional `LIFEBASE_OIDC_NAME` and comma-separated `LIFEBASE_OIDC_DOMAINS`; its provider ID is `oidc`. Link an existing account explicitly while signed in. Test the linked owner in a separate browser before setting `LIFEBASE_PASSWORD_LOGIN=false`. Restore password login in the deployment configuration to recover from an issuer outage.

### Change or remove a provider

Each provider ID is bound to one issuer URL, including after removal. Use a different ID when moving to a different issuer. Removing a provider from Studio removes its encrypted client secret and the memberships provisioned by its group mapping. Manually invited members and personal workspaces remain. Make sure users have another way to sign in first. Disabling the environment-managed issuer with `LIFEBASE_OIDC_ENABLED=false` leaves the binding available for re-enabling that issuer.

### Fresh SSO-only installation

For a fresh OIDC-only install, set `LIFEBASE_SSO_ONLY=true` and `LIFEBASE_OIDC_OWNER_EMAIL` to the exact verified address. The provider ID defaults to `oidc`. For a named provider on builds after RC5, specify `LIFEBASE_OIDC_OWNER_PROVIDER` too. Only that identity can bootstrap the unclaimed original workspace through SSO. Remove the owner email variable after setup and keep SSO-only enabled. Existing `LIFEBASE_PASSWORD_LOGIN=false` deployments with an OIDC owner address also default to SSO-only. Link an existing owner and test sign-in before making this change. Changing the address or provider never transfers ownership.

## Behind a reverse proxy

Limits on sign-in and on CalDAV, CardDAV and Exchange passwords apply to each client address. Behind a reverse proxy, set `LIFEBASE_TRUSTED_PROXIES` to a comma-separated list of trusted proxy IPs or CIDRs and configure the proxy to append the actual client address to `X-Forwarded-For`. Without this setting, forwarded addresses are ignored.

To publish Lifebase through a Cloudflare Tunnel and require a login first, see [Cloudflare Access](CLOUDFLARE-ACCESS.md).

## Upgrade from a single-user installation

Back up existing installations before upgrading. The migration attaches existing records, files, historical revisions, keys, preferences and stars to the original personal workspace. Compose prepares the database automatically. For managed PostgreSQL, [prepare the runtime role](../deploy/helm/lifebase/README.md#1-prepare-the-database) before starting. The migration user must be able to `SET ROLE lifebase_runtime`, or create and grant the role during migration. Requests use that non-owner role with row-level security.
