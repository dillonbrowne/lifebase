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
const files = readdirSync('apps/studio', { recursive: true }).filter((f) => /\.[jt]sx?$/.test(f))
const issues = []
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
