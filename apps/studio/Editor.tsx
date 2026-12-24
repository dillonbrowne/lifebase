import {
  inputDialog,
  Action,
  FilePicker,
  Textarea,
  Button,
  IconButton,
  Menu,
  Item,
  SearchPicker,
} from '../../packages/ui'
import { useState, useId, useEffect, useMemo, useRef } from 'react'
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type NodeViewProps,
} from '@tiptap/react'
import { Extension, Node, type Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskItem } from '@tiptap/extension-task-item'
import { TaskList } from '@tiptap/extension-task-list'
import { Placeholder } from '@tiptap/extension-placeholder'
import { Highlight } from '@tiptap/extension-highlight'
import { TableKit } from '@tiptap/extension-table'
import { Image } from '@tiptap/extension-image'
import { UniqueID } from '@tiptap/extension-unique-id'
import {
  Bold,
  Italic,
  Code2,
  Heading2,
  Quote,
  List,
  ListChecks,
  Table,
  Paperclip,
  Link,
  Highlighter,
  Braces,
  Plus,
  Undo,
  Redo,
  X,
  Maximize2,
  Minimize2,
  Columns3,
} from 'lucide-react'
import { useWorkspace, active, activeById, api, openRecord, add, run } from './store'
import { useCapabilities } from './Capabilities'
import { enabledLayouts, type Entry, type Patch } from '../../packages/contracts'
import { DataView } from './Views'
import { defaultView } from './records/view'
import { toast } from 'sonner'
import {
  GripVertical,
  ChevronRight,
  Sigma,
  MessageSquare,
  Network,
  Heading3,
  ListOrdered,
  Minus,
} from 'lucide-react'
import { DragHandle } from '@tiptap/extension-drag-handle-react'
import { blocks } from './Blocks'

// The tools take a strip above the keyboard on a phone.
const toolStrip = 60
function visibleBottom() {
  const view = window.visualViewport
  return (view ? view.offsetTop + view.height : innerHeight) - toolStrip
}
function Embedded({ node, deleteNode }: NodeViewProps) {
  const w = useWorkspace(),
    key = String(node.attrs['source'])
  const v = w.views.find((v) => v.id === key)
  const d = w.objects.find((x) => x.slug === (v?.kind ?? key))
  const r = activeById(w, key)
  return (
    <NodeViewWrapper className="embed" contentEditable={false}>
      <div className="row between">
        <strong>{v?.label ?? d?.label ?? r?.title ?? 'Missing source'}</strong>
        <IconButton title="Remove embed" onClick={deleteNode}>
          <X />
        </IconButton>
      </div>
      {d ? (
        <DataView
          d={d}
          v={v ?? { ...defaultView(d), layout: enabledLayouts(d).includes('List') ? 'List' : d.layout }}
        />
      ) : (
        r && (
          <Action className="text-left whitespace-pre-line" onClick={() => openRecord(r.id)}>
            {r.body}
          </Action>
        )
      )}
    </NodeViewWrapper>
  )
}
const LiveView = Node.create({
  name: 'liveView',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { source: { default: '' } }
  },
  parseHTML() {
    return [{ tag: 'div[data-view]' }]
  },
  renderHTML({ node }) {
    return ['div', { 'data-view': String(node.attrs['source']) }]
  },
  addNodeView() {
    return ReactNodeViewRenderer(Embedded)
  },
  markdownTokenizer: {
    name: 'liveView',
    level: 'block',
    start: '{{view:',
    tokenize(src) {
      const m = /^\{\{view:([\w-]+)\}\}/.exec(src)
      if (!m) return undefined
      return { type: 'liveView', raw: m[0], text: m[1] ?? '' }
    },
  },
  parseMarkdown(token) {
    return { type: 'liveView', attrs: { source: token.text } }
  },
  renderMarkdown(node) {
    return `{{view:${String(node.attrs?.['source'])}}}`
  },
})
const Links = Extension.create({
  name: 'wikilinks',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations(state) {
            const marks: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (!n.isText) return
              for (const m of n.textContent.matchAll(/\[\[([^\]]+)\]\]|(?:^|\s)#[\p{L}\d_-]+/gu)) {
                marks.push(
                  Decoration.inline(
                    pos + m.index,
                    pos + m.index + m[0].length,
                    m[1] ? { class: 'wiki', 'data-wiki': m[1] } : { class: 'hashTag' },
                  ),
                )
              }
            })
            return DecorationSet.create(state.doc, marks)
          },
        },
      }),
    ]
  },
})
const extensions = [
  StarterKit.configure({ link: { openOnClick: false }, codeBlock: false }),
  ...blocks,
  LiveView,
  Links,
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit,
  Highlight,
  Image,
  UniqueID.configure({
    types: ['paragraph', 'heading', 'blockquote', 'codeBlock', 'image', 'liveView'],
  }),
  Placeholder.configure({ placeholder: 'Start writing, or type / for commands…' }),
  Markdown,
]
let destination: { id: string; anchor: string } | undefined
function scrollToBlock(editor: Editor, anchor: string) {
  requestAnimationFrame(() => {
    if (editor.isDestroyed) return
    Array.from(editor.view.dom.querySelectorAll('[data-id]'))
      .find(
        (el) => el.textContent === anchor || el.getAttribute('data-id') === anchor.replace(/^\^/, ''),
      )
      ?.scrollIntoView({ block: 'center' })
  })
}
export function EditorArea({
  entry,
  edit,
  readOnly = false,
}: {
  entry: Entry
  edit: (p: Patch) => void
  readOnly?: boolean
}) {
  const w = useWorkspace()
  const embeds = useMemo(
    () => [
      ...w.objects.map((d) => ({ id: d.slug, title: d.label })),
      ...w.views.map((v) => ({ id: v.id, title: v.label })),
      ...active(w).filter((x) => x.id !== entry.id),
    ],
    [w, entry.id],
  )
  const [source, toggle] = useState(false)
  const [original, setOriginal] = useState('')
  const [focus, full] = useState(false)
  const [hint, suggest] = useState('')
  // On a phone the tools show while there is something to use them on.
  const [writing, write] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  function follow() {
    const box = area.current
    write(
      !!box?.querySelector(
        '.tiptap:focus, .source:focus, .toolbar :focus, .toolbar [data-state="open"]',
      ),
    )
  }
  const [cursor, highlight] = useState(0)
  const file = useId()
  const can = useCapabilities()
  const upload = can.allow(entry.kind, 'files.upload')
  const task = can.task
  const status = task?.instance?.fields['status']
  const editor = useEditor({
    editable: !readOnly,
    extensions,
    content: entry.doc ?? entry.body,
    contentType: entry.doc ? 'json' : 'markdown',
    onUpdate({ editor, transaction }) {
      if (transaction.getMeta('addToHistory') === false) return
      const markdown = editor.getMarkdown().replace(/\\\[/g, '[').replace(/\\\]/g, ']')
      edit({ doc: editor.getJSON(), body: markdown })
      const { $from } = editor.state.selection
      const text = $from.parent.textBetween(0, $from.parentOffset)
      highlight(0)
      suggest(text.match(/(?:\[\[[^\]]*|^\/[\w ]*)$/)?.[0] ?? '')
    },
    editorProps: {
      // Keep the line being written clear of the tools, whichever edge they are on.
      scrollThreshold: { top: toolStrip, right: 0, bottom: toolStrip, left: 0 },
      scrollMargin: { top: toolStrip + 10, right: 5, bottom: toolStrip + 20, left: 5 },
      attributes: { 'aria-label': 'Page content', 'aria-multiline': 'true' },
      handleClick(_view, _pos, e) {
        const target = e.target instanceof HTMLElement ? e.target : null
        const name = target?.closest<HTMLElement>('[data-wiki]')?.dataset['wiki']
        if (!name) {
          const a = target?.closest('a')
          if (a) {
            e.preventDefault()
            if (/^https?:/.test(a.href)) window.open(a.href, '_blank', 'noopener,noreferrer')
            return true
          }
          return false
        }
        const [title = '', anchor] = name.split('|')[0]?.split('#') ?? []
        const page = active(w).find((x) => x.title.toLowerCase() === title.trim().toLowerCase())
        if (page) {
          if (page.id === entry.id) {
            if (anchor && editor) scrollToBlock(editor, anchor)
          } else {
            destination = anchor ? { id: page.id, anchor } : undefined
            openRecord(page.id)
          }
        } else if (can.capture) run(add({ kind: can.capture, title }))
        else toast('Page unavailable')
        return true
      },
    },
  })
  useEffect(() => {
    if (editor && destination?.id === entry.id) {
      scrollToBlock(editor, destination.anchor)
      destination = undefined
    }
  }, [editor, entry.id])
  if (!editor) return null
  if (readOnly) return <EditorContent editor={editor} />
  function insert(ed: Editor, src: string) {
    ed.chain()
      .focus()
      .insertContent({ type: 'liveView', attrs: { source: src } })
      .run()
  }
  function attach(f: File) {
    run(
      api.upload(f).then((url) => {
        if (f.type.startsWith('image/'))
          editor?.chain().focus().setImage({ src: url, alt: f.name }).run()
        else
          editor
            ?.chain()
            .focus()
            .insertContent({
              type: 'text',
              text: f.name,
              marks: [{ type: 'link', attrs: { href: url } }],
            })
            .run()
      }),
    )
  }
  const actions = [
    ['Heading', Heading2, () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
    ['Bold', Bold, () => editor.chain().focus().toggleBold().run()],
    ['Italic', Italic, () => editor.chain().focus().toggleItalic().run()],
    ['Highlight', Highlighter, () => editor.chain().focus().toggleHighlight().run()],
    ['Bullet list', List, () => editor.chain().focus().toggleBulletList().run()],
    ['Checklist', ListChecks, () => editor.chain().focus().toggleTaskList().run()],
    ['Quote', Quote, () => editor.chain().focus().toggleBlockquote().run()],
    ['Code block', Code2, () => editor.chain().focus().toggleCodeBlock().run()],
    ['Table', Table, () => editor.chain().focus().insertTable({ rows: 3, cols: 3 }).run()],
    [
      'Link',
      Link,
      async () => {
        const href = await inputDialog('Insert link', 'URL', 'url')
        if (href && /^https?:\/\//.test(href))
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'text',
              text:
                editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to) ||
                href,
              marks: [{ type: 'link', attrs: { href } }],
            })
            .run()
      },
    ],
    ['Attach file', Paperclip, () => document.getElementById(file)?.click()],
    ['Undo', Undo, () => editor.chain().focus().undo().run()],
    ['Redo', Redo, () => editor.chain().focus().redo().run()],
    ['Subheading', Heading3, () => editor.chain().focus().toggleHeading({ level: 3 }).run()],
    ['Numbered list', ListOrdered, () => editor.chain().focus().toggleOrderedList().run()],
    ['Callout', MessageSquare, () => editor.chain().focus().toggleWrap('callout').run()],
    ['Toggle', ChevronRight, () => editor.chain().focus().setDetails().run()],
    [
      'Two columns',
      Columns3,
      () =>
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'columns',
            content: ['Left', 'Right'].map((text) => ({
              type: 'paragraph',
              content: [{ type: 'text', text }],
            })),
          })
          .run(),
    ],
    [
      'Equation',
      Sigma,
      async () => {
        const latex = await inputDialog('Insert equation', 'LaTeX equation')
        if (latex) editor.chain().focus().insertBlockMath({ latex }).run()
      },
    ],
    [
      'Mermaid diagram',
      Network,
      () =>
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'codeBlock',
            attrs: { language: 'mermaid' },
            content: [{ type: 'text', text: 'graph LR\n  A --> B' }],
          })
          .run(),
    ],
    ['Divider', Minus, () => editor.chain().focus().setHorizontalRule().run()],
  ] as const
  const choices = !hint
    ? []
    : hint.startsWith('/')
      ? actions
          .filter(
            ([t]) =>
              (t !== 'Attach file' || upload) && t.toLowerCase().includes(hint.slice(1).toLowerCase()),
          )
          .map(([title, , fn]) => ({ title, fn }))
      : active(w)
          .filter((x) => x.title.toLowerCase().includes(hint.slice(2).toLowerCase()))
          .slice(0, 8)
          .map((x) => ({
            title: x.title,
            fn: () => editor.chain().focus().insertContent(`[[${x.title}]] `).run(),
          }))
  const coords =
    hint && editor.view.dom.isConnected ? editor.view.coordsAtPos(editor.state.selection.from) : null
  function choose(i: number) {
    const choice = choices[i]
    if (!editor || !choice) return
    const end = editor.state.selection.from
    editor
      .chain()
      .focus()
      .deleteRange({ from: end - hint.length, to: end })
      .run()
    void choice.fn()
    suggest('')
  }
  return (
    <div
      ref={area}
      className={focus ? 'editor focusMode' : 'editor'}
      data-writing={writing || focus || source}
      onFocus={follow}
      // Moving to a tool blurs the text first. Look once the focus has landed.
      onBlur={() => setTimeout(follow)}
      onKeyDownCapture={(e) => {
        if (
          !coords ||
          !choices.length ||
          e.nativeEvent.isComposing ||
          !['Escape', 'ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)
        )
          return
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') suggest('')
        else if (e.key === 'Enter') choose(cursor)
        else {
          const i = (cursor + (e.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length
          highlight(i)
          e.currentTarget
            .querySelectorAll('.suggestions button')
            [i]?.scrollIntoView({ block: 'nearest' })
        }
      }}
    >
      <div className="toolbar row wrap">
        {!source &&
          actions.slice(0, 13).map(([title, I, action]) => (
            <IconButton
              disabled={title === 'Attach file' && !upload}
              title={title}
              // Keep the caret, and the on-screen keyboard, where they are.
              onMouseDown={(e) => e.preventDefault()}
              onClick={action}
              key={title}
            >
              <I size={16} />
            </IconButton>
          ))}
        {!source && (
          <Menu
            trigger={
              <IconButton title="More blocks">
                <Plus />
              </IconButton>
            }
          >
            {actions.slice(13).map(([title, I, action]) => (
              <Item key={title} onClick={action}>
                <I />
                {title}
              </Item>
            ))}
          </Menu>
        )}
        {!source && (
          <SearchPicker
            label="Insert view or page"
            items={embeds}
            selected={[]}
            onSelect={(id) => insert(editor, id)}
            trigger={
              <IconButton title="Insert view or page">
                <Columns3 />
              </IconButton>
            }
          />
        )}
        <IconButton
          title="Markdown source"
          aria-pressed={source}
          onClick={() => {
            if (!source) setOriginal(entry.body)
            else if (entry.body !== original) {
              editor.commands.setContent(entry.body, { contentType: 'markdown', emitUpdate: false })
              edit({ doc: editor.getJSON() })
            }
            toggle(!source)
          }}
        >
          <Braces />
        </IconButton>
        <IconButton title="Focus mode" onClick={() => full(!focus)}>
          {focus ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
      </div>
      <FilePicker
        hidden
        id={file}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f && upload) attach(f)
          e.target.value = ''
        }}
      />
      {source ? (
        <Textarea
          className="source"
          aria-label="Markdown"
          value={entry.body}
          onChange={(e) => edit({ body: e.target.value, doc: null })}
        />
      ) : (
        <>
          <DragHandle editor={editor}>
            <GripVertical className="dragGrip" />
          </DragHandle>
          <EditorContent
            editor={editor}
            onKeyDown={(e) => {
              if (e.key === 'Escape') suggest('')
            }}
          />
        </>
      )}
      {!source && coords && choices.length > 0 && (
        <div
          className="menu suggestions"
          style={{
            left: Math.max(8, Math.min(coords.left, innerWidth - 250)),
            // Open upward when the list would sit behind the on-screen keyboard.
            ...(coords.bottom + 220 > visibleBottom() && coords.top > 230
              ? { bottom: innerHeight - coords.top + 8 }
              : { top: Math.min(coords.bottom + 8, innerHeight - 220) }),
          }}
        >
          {choices.map((x, i) => (
            <Action
              key={i}
              className={i === cursor ? 'selected' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              {x.title}
            </Action>
          ))}
        </div>
      )}
      {!source && (
        <div className="row wrap editorFoot">
          <Button
            disabled={
              !task || !status || !can.field(task.slug, '$links') || !can.field(task.slug, status)
            }
            variant="ghost"
            size="sm"
            onClick={() => {
              if (!task || !status) return
              const { from, to } = editor.state.selection
              const title = editor.state.doc.textBetween(from, to)
              if (!title) {
                toast('Select text to turn it into a task.')
                return
              }
              run(
                add(
                  {
                    kind: task.slug,
                    title,
                    data: { [status]: 'To do' },
                    links: [{ to: entry.id, label: 'Source' }],
                  },
                  false,
                ),
              )
            }}
          >
            <Plus />
            Task from selection
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const block = editor.state.selection.$from.parent.attrs['id']
              if (!block) {
                toast('Select a paragraph or heading first.')
                return
              }
              const doc = editor.getJSON()
              if (!JSON.stringify(entry.doc).includes(String(block))) edit({ doc })
              run(
                navigator.clipboard
                  .writeText(`[[${entry.title}#^${String(block)}]]`)
                  .then(() => toast.success('Block link copied')),
              )
            }}
          >
            Copy block link
          </Button>
          <small className="ml-auto">{entry.body.split(/\s+/).filter(Boolean).length} words</small>
        </div>
      )}
    </div>
  )
}
