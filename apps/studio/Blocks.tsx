import { useEffect, useState } from 'react'
import { Node, createBlockMarkdownSpec } from '@tiptap/core'
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details'
import { Mathematics } from '@tiptap/extension-mathematics'
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { createLowlight, common } from 'lowlight'
import {
  NodeViewWrapper,
  NodeViewContent,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react'
import 'katex/dist/katex.min.css'
function box(name: string) {
  return Node.create({
    name,
    group: 'block',
    content: 'block+',
    defining: true,
    parseHTML: () => [{ tag: `div[data-box="${name}"]` }],
    renderHTML: () => ['div', { 'data-box': name }, 0],
    ...createBlockMarkdownSpec({ nodeName: name }),
  })
}
async function diagram(text: string) {
  const { default: mermaid } = await import('mermaid').catch(() => {
    throw Error('offline')
  })
  const { svg } = await mermaid.render('m' + crypto.randomUUID(), text)
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}
function Code({ node }: NodeViewProps) {
  const isDiagram = node.attrs['language'] === 'mermaid'
  const [result, set] = useState('')
  const text = node.textContent
  useEffect(() => {
    if (!isDiagram) return
    let valid = true
    const timer = setTimeout(
      () =>
        void diagram(text)
          .then((src) => {
            if (valid) set(src)
          })
          .catch((e) => {
            if (valid) set(e instanceof Error && e.message === 'offline' ? 'offline' : 'invalid')
          }),
      350,
    )
    return () => {
      valid = false
      clearTimeout(timer)
    }
  }, [text, isDiagram])
  return (
    <NodeViewWrapper>
      {isDiagram &&
        result &&
        (result === 'invalid' ? (
          <small>Check diagram syntax</small>
        ) : result === 'offline' ? (
          <small>Connect to the internet to draw this diagram.</small>
        ) : (
          <img alt="Mermaid diagram" src={result} />
        ))}
      <pre>
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  )
}
export const blocks = [
  box('callout'),
  box('columns'),
  Details.extend(createBlockMarkdownSpec({ nodeName: 'details' })),
  DetailsSummary.extend(createBlockMarkdownSpec({ nodeName: 'detailsSummary', content: 'inline' })),
  DetailsContent.extend(createBlockMarkdownSpec({ nodeName: 'detailsContent' })),
  Mathematics.configure({ katexOptions: { throwOnError: false, trust: false } }),
  CodeBlockLowlight.extend({
    addNodeView() {
      return ReactNodeViewRenderer(Code)
    },
  }).configure({ lowlight: createLowlight(common) }),
]
