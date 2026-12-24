import { pathToFileURL } from 'node:url'

export async function linkedIssue(repo: string, pull: string, request = fetch) {
  const api = `https://api.github.com/repos/${repo}`
  const headers = {
    Authorization: `Bearer ${process.env['GH_TOKEN']}`,
    Accept: 'application/vnd.github.html+json',
  }
  // Read the current description even on reruns. GitHub renders references as
  // links, leaving examples in code blocks and HTML comments out of the check.
  const response = await request(`${api}/pulls/${pull}`, { headers })
  if (!response.ok) throw Error(`Could not read PR #${pull}: HTTP ${response.status}`)
  const { body_html }: { body_html: string | null } = await response.json()
  const links = /\shref="https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/([1-9]\d*)(?=["?#])/gi
  const numbers = new Set<string>()
  for (const [, project, number] of (body_html ?? '').matchAll(links)) {
    if (project?.toLowerCase() === repo.toLowerCase() && number) numbers.add(number)
  }
  // A hand-written /issues/N link can point at a PR or a missing issue.
  for (const number of numbers) {
    const result = await request(`${api}/issues/${number}`, { headers, redirect: 'manual' })
    if ([301, 404, 410].includes(result.status)) continue
    if (!result.ok) throw Error(`Could not verify #${number}: HTTP ${result.status}`)
    const issue: { number: number; pull_request?: unknown } = await result.json()
    if (issue.number === Number(number) && !issue.pull_request) return number
  }
  return undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY, NUMBER } = process.env
  if (!GITHUB_REPOSITORY || !NUMBER) throw Error('Expected repository and pull request number')
  const issue = await linkedIssue(GITHUB_REPOSITORY, NUMBER)
  if (issue) console.log(`Linked issue: #${issue}`)
  else {
    console.error(
      '::error::Link an existing Lifebase issue in the PR description, e.g. Refs #123 or Closes #123.',
    )
    process.exitCode = 1
  }
}
