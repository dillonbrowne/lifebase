// The navigation order, path names, source files and chapter boundaries live together.
// A #source refers to a chapter in the repository README.
export const menu = {
  'Get started': [
    ['overview', 'About Lifebase', '#lifebase'],
    ['install', 'Install with Docker', '#quick-start'],
    ['helm', 'Install on Kubernetes', 'deploy/helm/lifebase/README.md'],
    ['accounts', 'Accounts and sign-in', 'docs/ACCOUNTS.md'],
    ['start', 'Your first project', 'docs/first-project.md'],
  ],
  'Use Studio': [
    ['organize', 'Import and organize', 'docs/organize.md'],
    ['modules', 'Personal modules', 'docs/modules.md'],
    ['training', 'Plan and log workouts', 'docs/TRAINING.md'],
    ['inventory', 'Home inventory', 'docs/INVENTORY.md'],
    ['sharing', 'Share a page', 'docs/sharing.md'],
    ['iphone', 'iPhone and mobile', 'docs/apple-sync.md'],
    ['workflows', 'Studio shortcuts and tools', 'docs/STUDIO.md'],
    ['devices', 'Calendar and contact sync', 'docs/DEVICE-SYNC.md'],
    ['ai', 'AI and search', 'docs/AI.md'],
  ],
  Administration: [
    ['permissions', 'Permissions and agents', 'docs/PERMISSIONS.md'],
    ['cloudflare-access', 'Cloudflare Access', 'docs/CLOUDFLARE-ACCESS.md'],
    ['rollback', 'Roll back changes', 'docs/ROLLBACK.md'],
    ['backups', 'Storage and backups', 'docs/BACKUPS.md'],
    ['upgrades', 'Upgrades and recovery', 'docs/UPGRADES.md'],
    ['scaling', 'Configuration and caching', 'docs/CONFIGURATION.md'],
    ['cluster', 'Run a cluster', 'docs/CLUSTER.md'],
    ['monitor', 'Monitoring', 'docs/OBSERVABILITY.md'],
  ],
  'Build and extend': [
    ['api', 'API, SDK and MCP', 'docs/API.md'],
    ['client', 'Standalone client kit', 'packages/sdk/README.md'],
    ['develop', 'Development and checks', 'docs/DEVELOPMENT.md'],
    ['contributing', 'Contribute', 'CONTRIBUTING.md'],
    ['release', 'Release process', 'docs/RELEASE.md'],
    ['site', 'Website and docs', 'docs/SITE.md'],
  ],
  Project: [
    ['reference', 'Project reference', '#documentation'],
    ['changelog', 'Changelog', 'CHANGELOG.md'],
    ['support', 'Get help', 'SUPPORT.md'],
    ['security', 'Report a vulnerability', 'SECURITY.md'],
    ['license', 'GNU AGPL version 3', 'LICENSE'],
    ['privacy', 'Site privacy', 'docs/site-privacy.md'],
  ],
} as const
export type Guide = (typeof menu)[keyof typeof menu][number]
export type Slug = Guide[0]
