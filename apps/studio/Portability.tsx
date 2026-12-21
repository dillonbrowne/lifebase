import {
  confirmAction,
  FilePicker,
  Disclosure,
  DisclosureTitle,
  Form,
  Input,
  Button,
} from '../../packages/ui'
import { useState } from 'react'
import { strToU8 } from 'fflate'
import { z } from 'zod'
import { toast } from 'sonner'
import { Download } from 'lucide-react'
import { api, close, problem, refresh, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'
function download(name: string, bytes: Uint8Array) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}
async function importArchive(files: File[]) {
  const feed = files[0]
  if (files.length === 1 && feed && /\.(ics|vcf)$/i.test(feed.name)) {
    return api.feed({
      format: feed.name.toLowerCase().endsWith('.ics') ? 'ics' : 'vcf',
      text: await feed.text(),
    })
  }

  const preview = await api.archive(files, 'preview')
  const approved = await confirmAction(
    preview.replace ? 'Restore backup?' : 'Import files?',
    preview.replace
      ? `Replace your workspace and revision history with ${preview.count} records and ${preview.attachments} attachments?`
      : `Add ${preview.count} records and ${preview.attachments} attachments to this workspace?`,
    preview.replace ? 'Restore backup' : 'Import files',
  )
  return approved ? api.archive(files, preview.replace ? 'replace' : 'merge') : undefined
}
export function Portability() {
  const can = useCapabilities()
  const w = useWorkspace(),
    [busy, set] = useState(false)
  function work(p: Promise<unknown>) {
    set(true)
    void p.catch(problem).finally(() => set(false))
  }
  return (
    <div className="stack">
      <h3>Export workspace</h3>
      <p>
        Save a portable archive with Markdown pages, CSV tables, HTML, attachments and a JSON snapshot of
        records, schemas, preferences, views and rules. Revision history and access keys stay on this
        server.
      </p>
      <Button
        disabled={busy}
        onClick={() =>
          work(api.exportArchive().then((bytes) => download('lifebase.zip', new Uint8Array(bytes))))
        }
      >
        <Download />
        Download archive
      </Button>
      <Button
        variant="outline"
        onClick={() => download('lifebase.json', strToU8(JSON.stringify(w, null, 2)))}
      >
        Records & settings JSON
      </Button>
      {can.admin && (
        <>
          <h3>Import or restore</h3>
          <p>
            Choose Markdown, text, CSV, an iCalendar or vCard file, an Obsidian or Notion Markdown ZIP,
            or a Lifebase backup.
          </p>
          <label className="row">
            <FilePicker
              disabled={busy}

              multiple
              onChange={(e) => {
                const list = Array.from(e.target.files ?? [])
                if (list.length)
                  work(
                    importArchive(list).then(async (result) => {
                      if (result) {
                        await refresh()
                        close()
                        toast.success(`Imported ${result.count} records`)
                      }
                    }),
                  )
              }}
            />
          </label>
        </>
      )}
      {can.instanceOwner && (
        <Disclosure>
          <DisclosureTitle>Import a page from the Notion API</DisclosureTitle>
          <p>Share the page with your integration and configure LIFEBASE_NOTION_TOKEN on the server.</p>
          <Form
            className="row mt-3"
            onSubmit={(e) => {
              e.preventDefault()
              const id = new FormData(e.currentTarget).get('page')
              work(
                api
                  .notion(z.string().parse(id))
                  .then(refresh)
                  .then(() => toast.success('Notion page synced')),
              )
            }}
          >
            <Input name="page" placeholder="Page ID" required />
            <Button disabled={busy}>Sync page</Button>
          </Form>
        </Disclosure>
      )}
      {busy && <span>Processing files…</span>}
    </div>
  )
}
