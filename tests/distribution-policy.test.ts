import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { checkPaths, sensitiveFixtures } from '../tools/distribution-policy'

it('excludes operator data at the root and inside a chart, even from forced archive additions', () => {
  const paths = sensitiveFixtures.flatMap((file) => [file, 'deploy/helm/lifebase/' + file])
  const ignored = execFileSync('git', ['check-ignore', '--no-index', '-z', '--stdin'], {
    input: paths.join('\0') + '\0',
    encoding: 'utf8',
  })
  expect(ignored.split('\0').filter(Boolean)).toEqual(paths)
  for (const path of paths) expect(() => checkPaths(['lifebase-1.0.0/' + path])).toThrow(/Private/)
  expect(() => checkPaths(['../secret'])).toThrow()
  checkPaths([
    '.env.example',
    'lifebase-1.0.0/values.yaml',
    'ci/full-values.yaml',
    'env.example',
    'LICENSE',
  ])
})
