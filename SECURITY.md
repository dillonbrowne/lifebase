# Security reports

Use [GitHub private vulnerability reporting](https://github.com/dillonbrowne/lifebase/security/advisories/new). If that form is unavailable, contact the repository owner through an existing private channel to arrange disclosure. Do not post sensitive details in issues, discussions or the in-app bug reporter.

Include the affected version and deployment mode, required permissions, impact and minimal reproduction using synthetic data. Replace instance names, account information, tokens, keys and URLs. Do not attach database dumps, backups, recovery codes or complete logs.

The initial release candidate is under evaluation. Security fixes target `main` and the latest supported release once available. Older pre-release builds should be upgraded. Coordinate disclosure with the maintainer so a fix and upgrade guidance can be prepared.

Operators should restrict database and monitoring networks, use HTTPS at the application boundary and keep a separately protected copy of the recovery key. If a credential is exposed, revoke it, review access history and replace it at the source.
