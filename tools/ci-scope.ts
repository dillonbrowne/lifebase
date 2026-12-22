import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// Use both paths of a rename. Only site content and documentation can omit
// runtime tests; site build configuration, manifests and tooling stay full.
export function scope(event: string, paths: readonly string[]) {
  return event === 'pull_request' &&
    paths.length > 0 &&
    paths.every((path) =>
      /^(?:README\.md|docs\/[^\r\n]+\.(?:md|png|webp)|apps\/site\/(?:src\/[^\r\n]+\.(?:astro|css|ts|md)|public\/[^\r\n]+\.(?:png|svg|webp|ico)))$/.test(
        path,
      ),
    )
    ? 'site'
    : 'full'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv[2]
  if (!base || !/^[0-9a-f]{40}$/.test(base)) throw Error('Expected PR base commit')
  const names = execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', base, 'HEAD', '--'], {
    encoding: 'utf8',
  })
  console.log(
    `scope=${scope(process.env['GITHUB_EVENT_NAME'] ?? '', names.split('\0').filter(Boolean))}`,
  )
}
