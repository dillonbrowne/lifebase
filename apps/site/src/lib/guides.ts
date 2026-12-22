// The navigation order, path names, source files and chapter boundaries live together.
// A #source refers to a chapter in the repository README.
export const menu = {
  'Get started': [
    ['overview', 'About Lifebase', '#lifebase'],
    ['install', 'Install with Docker', '#run-in-docker'],
    ['accounts', 'Accounts and sign-in', '#accounts-upgrades-and-sharing'],
    ['start', 'Your first project', 'docs/first-project.md'],
  ],
  'Use Studio': [
    ['organize', 'Import and organize', 'docs/organize.md'],
    ['modules', 'Personal modules', 'docs/modules.md'],
    ['sharing', 'Share a page', 'docs/sharing.md'],
    ['iphone', 'iPhone and mobile', 'docs/apple-sync.md'],
    ['workflows', 'Studio shortcuts and tools', '#workflows'],
    ['devices', 'Module and sync reference', '#personal-modules-and-device-sync'],
    ['ai', 'AI and search', '#ai-and-integrations'],
  ],
  Administration: [
    ['permissions', 'Permissions and agents', '#permissions-and-programmable-workspaces'],
    ['backups', 'Storage and backups', '#storage-and-recovery'],
    ['upgrades', 'Upgrades and recovery', 'docs/UPGRADES.md'],
    ['scaling', 'Replicas and caching', '#interchangeable-application-replicas'],
    ['cluster', 'Run a cluster', 'docs/CLUSTER.md'],
    ['helm', 'Kubernetes with Helm', 'deploy/helm/lifebase/README.md'],
    ['monitor', 'Monitoring', 'docs/OBSERVABILITY.md'],
  ],
  'Build and extend': [
    ['api', 'API, SDK and MCP', '#api-and-agents'],
    ['client', 'Standalone client kit', 'packages/sdk/README.md'],
    ['develop', 'Local development', '#develop'],
    ['checks', 'Developer checks', '#checks'],
    ['contributing', 'Contribute', 'CONTRIBUTING.md'],
    ['release', 'Release process', 'docs/RELEASE.md'],
    ['site', 'Website and docs', 'docs/SITE.md'],
  ],
  Project: [
    ['changelog', 'Changelog', 'CHANGELOG.md'],
    ['support', 'Get help', 'SUPPORT.md'],
    ['security', 'Report a vulnerability', 'SECURITY.md'],
    ['license', 'Self-hosting license', 'LICENSE'],
    ['privacy', 'Site privacy', 'docs/site-privacy.md'],
  ],
} as const
export type Guide = (typeof menu)[keyof typeof menu][number]
export type Slug = Guide[0]
