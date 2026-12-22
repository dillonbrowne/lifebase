import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { Marked } from 'marked'
import { chapters } from '../packages/content/chapters'
import { localLink } from '../packages/content/links'

const folder = 'dist/release/'
const assets = new Set(readdirSync(folder))
const parser = new Marked()
const anchors = new Map<string, Set<string>>()
for (const file of assets) {
  if (!file.endsWith('.md')) continue
  const tokens = parser.lexer(readFileSync(folder + file, 'utf8'))
  void parser.walkTokens(tokens, (token) => {
    if (token.type !== 'link' && token.type !== 'image') return
    const local = localLink(file, token.href)
    if (!local) return
    const { file: target, hash: fragment } = local
    assert(assets.has(target), `${file} links to missing release asset ${target}`)
    if (fragment) {
      if (!anchors.has(target)) {
        const doc = chapters(readFileSync(folder + target, 'utf8'), target, new Map<string, string>())
        anchors.set(target, new Set(doc.anchors.keys()))
      }
      assert(anchors.get(target)?.has(fragment), `${file} links to missing heading ${token.href}`)
    }
  })
}
