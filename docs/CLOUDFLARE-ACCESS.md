# Protect Lifebase with Cloudflare Access

Publish Lifebase through a Cloudflare Tunnel and require a Cloudflare Access login before anyone can open Studio. This is optional and off by default. Connected apps, phones and API keys keep working with their own credentials.

This requires a release after RC4. It follows Cloudflare’s documentation and is tested against a simulated Access service, not yet a live Cloudflare account.

## How it works

| Request | Checked by |
| --- | --- |
| Studio, sign-in pages and approving an app | Cloudflare Access, then Lifebase |
| MCP apps | Lifebase’s own OAuth |
| Calendar, contact and phone sync | Lifebase’s app passwords and private links |
| API keys | Lifebase, plus a Cloudflare service token when used through the tunnel |

Access adds a signed token to each request it lets through. Lifebase checks its signature, team, application (AUD) and expiry, so nobody can open Studio by reaching the server another way.

Access decides who can reach Lifebase. It does not sign them in to a Lifebase account by itself. You can [use the same login for both](#sign-in-to-lifebase-with-access).

## Set it up

You need a domain on Cloudflare and `cloudflared` running beside Lifebase.

1. Install Lifebase with `LIFEBASE_URL` set to the public address, such as `https://life.example.org`. See [existing installations](#existing-installations) if yours uses another address.
2. In Cloudflare, create a [self-hosted Access application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) for that hostname with a policy that allows only you. Leave **Managed OAuth** off.
3. Under **Destinations → Public path overrides**, add [the paths below](#public-paths).
4. In your tunnel, add a [published application route](https://developers.cloudflare.com/cloudflare-one/networks/routes/add-routes/) from the hostname to `http://localhost:4310`. Leave **Protect with Access** off, because requests to public paths carry no Access token. Lifebase makes that check instead.
5. Open the public address and check that Access asks you to log in.
6. In the application’s **Additional settings**, copy the **Application Audience (AUD) Tag**. Add it and your team name to Lifebase, then restart:

```sh
LIFEBASE_CLOUDFLARE_ACCESS_TEAM=your-team
LIFEBASE_CLOUDFLARE_ACCESS_AUD=your-application-aud-tag
```

The team name is the first part of `your-team.cloudflareaccess.com`. Separate several AUD tags with commas. Lifebase does not start with only one of the two settings.

Studio now opens only through the public address. The local address refuses it, and `/health` and `/ready` still work. If you lock yourself out, remove both settings and restart.

Also set `LIFEBASE_TRUSTED_PROXIES` to the address `cloudflared` connects from. Otherwise all visitors count as one, and someone guessing passwords can block sync for your own devices. See [reverse proxies](ACCOUNTS.md#behind-a-reverse-proxy).

## Existing installations

Lifebase fixes its address at the first start and does not start if `LIFEBASE_URL` changes later. If yours already uses the public address, continue with step 2.

Otherwise, set up a second installation with the public address. Then download a ZIP from **Settings → Import & export** in the old one and restore it in the new one. Pages, files, settings and views move. Set up accounts, API keys, connected apps and devices again, and page history starts fresh. Keep the old installation until you have checked the new one.

## Public paths

Apps and phones cannot open a login page. Add only the paths you use. Lifebase still checks every request to them.

| For | Paths |
| --- | --- |
| MCP apps | `/api/v1/mcp`, `/.well-known/*`, `/api/auth/oauth2/token`, `/api/auth/oauth2/register`, `/api/auth/oauth2/revoke` |
| CalDAV and CardDAV | `/dav/*`, `/.well-known/*` |
| Calendar subscription links | `/calendar/*` |
| Exchange sync | `/Microsoft-Server-ActiveSync`, `/autodiscover/autodiscover.xml`, `/Autodiscover/Autodiscover.xml` |

Do not make `/api/*` or `/api/v1/*` public. Studio needs the Access token on those requests.

## Connect a phone or open an email link

On a new device, open Lifebase and pass the Access login first. Then scan the pairing code or open the sign-in link from your email. These links keep their secret in a part of the address that a login page can drop.

## Connect an MCP app

Use the normal address, `https://life.example.org/api/v1/mcp`. The app opens your browser, Access asks you to log in, and Lifebase asks what the app may do. After that the app uses its own Lifebase token, so [permissions, pausing](PERMISSIONS.md) and [rollback](ROLLBACK.md) work for each app.

Keep Cloudflare’s managed OAuth off. It replaces Lifebase’s sign-in replies, and [Cloudflare advises against it](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/) for servers that run their own OAuth.

## Sign in to Lifebase with Access

Use Access as a [single sign-on provider](ACCOUNTS.md#single-sign-on-oidc) to avoid a separate password or passkey.

1. In Lifebase, open **Settings → Security → Single sign-on** and choose **Cloudflare Access**. Copy the callback URL.
2. In Cloudflare, create a [SaaS application with OIDC](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/saas-apps/generic-oidc-saas/). Paste the callback URL, turn on PKCE, and select the `openid`, `email` and `profile` scopes. Add the same policy as before.
3. Copy the issuer, client ID and client secret into Lifebase and save.
4. Choose **Link Cloudflare Access** while signed in. Then test it in a private window before turning off other sign-in methods.

Other providers must confirm that an email address is verified. Access can leave that detail out, so Lifebase accepts its addresses without it. An address marked as unverified is still refused. Only connect identity providers to Access that verify email addresses.

## API keys

From the server itself, API keys work as before. Through the public address, also send a [Cloudflare service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) and add a Service Auth policy for it:

```sh
curl https://life.example.org/api/v1/workspace \
  -H "CF-Access-Client-Id: $CF_CLIENT_ID" \
  -H "CF-Access-Client-Secret: $CF_CLIENT_SECRET" \
  -H "Authorization: Bearer $LIFEBASE_KEY"
```

## If something goes wrong

- **“Open Lifebase through its Cloudflare Access address”:** the request has no valid token. Use the public address, and check the team name and AUD tag. The tag changes if you recreate the application.
- **“Cloudflare Access could not be checked”:** Lifebase cannot read your team’s signing keys. Allow outbound HTTPS to `your-team.cloudflareaccess.com`.
- **An app or phone gets a login page:** its path is missing from the public paths.
- **Studio says your login has expired:** your Access session ended. Choose **Sign in again** and return to the first tab. Your work stays there. Session length is set in the Access application.
- **Public page links ask for a login:** they open in Studio, so visitors must pass Access too.
