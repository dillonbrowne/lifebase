import { repository } from '@lifebase/content/project'
export { repository }
export type Kind = 'bug' | 'feature'
export function diagnostics(
  build: { version: string; revision: string } | undefined,
  ua: string,
  theme: string,
  accent: string,
  reference = '',
) {
  const match = /(Firefox|Edg|Chrome|Version)\/(\d+)/.exec(ua)
  const browser = match ? `${match[1] === 'Version' ? 'Safari' : match[1]} ${match[2]}` : 'Other'
  const platform =
    ['Android', 'iPhone', 'iPad', 'Windows', 'Macintosh', 'Linux'].find((name) => ua.includes(name)) ??
    'Other'
  const details = [
    build ? `Lifebase ${build.version} (${build.revision})` : 'Lifebase',
    `${browser} · ${platform}`,
    `${theme} · ${accent}`,
  ]
  if (/^(?:SERVER_ERROR|UNAVAILABLE) [a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(reference))
    details.push(reference)
  return details.join('\n')
}
export function issue(
  kind: Kind,
  title: string,
  details: string,
  expected: string,
  steps: string,
  technical: string,
) {
  const fields =
    kind === 'bug'
      ? ['What went wrong', 'Expected behavior', 'Steps to reproduce']
      : ['Problem', 'Proposed change', 'Current workaround']
  const report = [details, expected, steps, technical]
    .map((value, i) =>
      value.trim() ? `### ${fields[i] ?? 'Technical details'}\n\n${value.trim()}` : '',
    )
    .filter(Boolean)
    .join('\n\n')
  const url = new URL(repository + '/issues/new')
  url.searchParams.set('template', kind + '.yml')
  url.searchParams.set('title', title.trim())
  url.searchParams.set('report', report)
  const copy = url.href.length > 1800
  if (copy) url.searchParams.delete('report')
  return { url: url.href, report, copy }
}
