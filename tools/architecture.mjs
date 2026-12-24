import ts from 'typescript'
import { readFileSync, readdirSync } from 'node:fs'
const forbidden = new Set([
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'form',
  'a',
  'details',
  'summary',
  'table',
])
function sources(dir = '') {
  return readdirSync('apps/studio/' + dir, { withFileTypes: true }).flatMap((entry) => {
    const path = dir + entry.name
    if (entry.name === 'node_modules') return []
    if (entry.isDirectory()) return sources(path + '/')
    return entry.isFile() && /\.[jt]sx?$/.test(entry.name) ? [path] : []
  })
}
const files = sources()
const issues = []
// Runtime behavior must also work after copying a collection, including
// when an administrator changes both its slug and its module identity.
const runtime = [
  ...files
    .filter((name) => !['Recipes.tsx', 'ModuleLibrary.tsx'].includes(name))
    .map((name) => 'apps/studio/' + name),
  'apps/api/sync.ts',
  'apps/api/records.ts',
  'apps/api/inventory.ts',
  'apps/api/photos.ts',
  'packages/ai/photos.ts',
  'apps/api/policies.ts',
  'packages/core/finance.ts',
  'packages/core/productivity.ts',
  'packages/core/service.ts',
  'packages/ai/index.ts',
  'packages/permissions/changes.ts',
  'packages/permissions/automations.ts',
  'packages/core/inventory.ts',
  'packages/core/dav.ts',
  'packages/core/exchange/records.ts',
  'packages/contracts/sync.ts',
  'packages/contracts/sync-mappings.ts',
  'packages/operations/catalog.ts',
]
for (const file of runtime) {
  const text = readFileSync(file, 'utf8')
  if (
    /\.module\??\.(?:id|source)\b|\b(?:slug|kind)\s*[!=]==?\s*['"](?:notes|journal|tasks|projects|people|meetings|recipes|transactions|inventory|food_log)['"]/.test(
      text,
    )
  )
    issues.push(`${file}: select behavior by feature, not by collection or package identity`)
}
for (const name of files) {
  const source = ts.createSourceFile(
    name,
    readFileSync('apps/studio/' + name, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
  function check(node) {
    const tag =
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText()
    const call = ts.isCallExpression(node) && node.expression.getText()
    if (
      (tag && forbidden.has(tag)) ||
      (call && /(?:^|\.)(fetch|prompt|alert|confirm|request)$/.test(call))
    ) {
      issues.push(
        `${name}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} use a shared UI component or SDK method: ${tag || call}`,
      )
    }
    ts.forEachChild(node, check)
  }
  check(source)
}
if (issues.length) throw Error(issues.join('\n'))
console.log(
  `Studio architecture: ${files.length} files; no raw controls, browser dialogs or direct requests`,
)
