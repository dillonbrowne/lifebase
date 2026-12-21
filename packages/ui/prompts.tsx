import { useState, useSyncExternalStore } from 'react'
import { Button, Dialog, Form, Input } from './index'

type Question = { title: string; message: string; action: string; input?: 'text' | 'url' }
type Request = Question & { resolve: (value: string | null) => void }
const queue: Request[] = []
const subscribers = new Set<() => void>()
function subscribe(notify: () => void) {
  subscribers.add(notify)
  return () => {
    subscribers.delete(notify)
  }
}
function notify() {
  for (const fn of subscribers) fn()
}
function ask(question: Question) {
  return new Promise<string | null>((resolve) => {
    queue.push({ ...question, resolve })
    notify()
  })
}
export const confirmAction = async (title: string, message: string, action: string) =>
  !!(await ask({ title, message, action }))
export const inputDialog = (title: string, message: string, input: 'url' | 'text' = 'text') =>
  ask({ title, message, input, action: 'Insert' })
export function PromptHost() {
  const q = useSyncExternalStore(subscribe, () => queue[0])
  return q ? <QuestionDialog question={q} key={q.title} /> : null
}
function QuestionDialog({ question: q }: { question: Request }) {
  const [value, set] = useState('')
  function answer(value: string | null) {
    queue.shift()
    q.resolve(value)
    notify()
  }
  return (
    <Dialog title={q.title} close={() => answer(null)}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          answer(q.input ? value.trim() : 'yes')
        }}
      >
        {q.input ? (
          <label>
            {q.message}
            <Input
              autoFocus
              required
              type={q.input}
              pattern={q.input === 'url' ? 'https?://.+' : '.*\\S.*'}
              value={value}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        ) : (
          <p>{q.message}</p>
        )}
        <div className="row end">
          <Button type="button" variant="outline" onClick={() => answer(null)}>
            Cancel
          </Button>
          <Button variant={q.input ? 'default' : 'destructive'}>{q.action}</Button>
        </div>
      </Form>
    </Dialog>
  )
}
