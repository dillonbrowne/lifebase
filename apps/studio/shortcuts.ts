import { credentialOptions, type Action } from '../../packages/contracts/permissions'
import type { Definition } from '../../packages/contracts'
import { selectFeature, destination } from '../../packages/contracts/features'
import { mapped } from '../../packages/contracts/productivity'

export function shortcutRecipes(objects: Definition[]) {
  const all = objects.filter((d) => d.enabled)
  const notes = selectFeature(all, 'capture')
  const tasks = selectFeature(all, 'completion')
  const routines = selectFeature(all, 'habits')
  const habits = routines && destination(all, routines, 'log')
  const transactions = selectFeature(all, 'transactions')
  const journal = selectFeature(all, 'daily')
  const recipes: {
    label: string
    path: string
    payload: unknown
    instructions: string
    grant: ReturnType<typeof credentialOptions.parse>
  }[] = []
  function add(
    d: Definition | undefined,
    label: string,
    path: string,
    payload: unknown,
    instructions: string,
    allow: Action[] = ['records.create'],
  ) {
    if (!d) return
    recipes.push({
      label,
      path,
      payload,
      instructions,
      grant: credentialOptions.parse({
        interfaces: ['rest'],
        rate: 30,
        bulk: 1,
        policy: {
          global: path === 'ask' ? ['ai.ask'] : [],
          objects: [
            { kind: d.slug, allow },
            ...(d === habits && routines
              ? [{ kind: routines.slug, allow: ['records.read'], readFields: ['$title'] }]
              : []),
          ],
        },
      }),
    })
  }
  const fields = (d: Definition | undefined, data: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(data).map(([key, v]) => [d ? mapped(d, key) : key, v]))
  add(
    notes,
    'Capture a note',
    'records',
    { kind: notes?.slug, title: 'Title', body: 'Text', tags: ['inbox'] },
    'Ask for Input twice, for the title and text.',
  )
  add(
    tasks,
    'Add a reminder',
    'records',
    { kind: tasks?.slug, title: 'Task', data: fields(tasks, { status: 'To do', due: 'YYYY-MM-DD' }) },
    'Ask for a task and format the selected date as yyyy-MM-dd.',
  )
  add(
    notes,
    'Dictate a note',
    'records',
    { kind: notes?.slug, title: 'Voice note', body: 'Dictated Text', tags: ['inbox'] },
    'Run Dictate Text. Use its output as the body.',
  )
  add(
    notes,
    'Save from Safari',
    'records',
    { kind: notes?.slug, title: 'Page title', body: 'Page URL', tags: ['inbox'] },
    'Show in Share Sheet for Safari web pages. Get Name and URL from Shortcut Input.',
  )
  add(
    notes,
    'Upload a file',
    'files',
    { file: 'Shortcut Input' },
    `Accept files in the Share Sheet. Send Form data with a File field named file. Then POST JSON to /api/v1/records with kind ${notes?.slug}, a title and body [File](/api/v1/files/ID), replacing ID with the returned id.`,
    ['files.upload', 'records.create'],
  )
  add(
    journal,
    'Open daily journal',
    'daily',
    { date: 'YYYY-MM-DD', kind: journal?.slug },
    'Format Current Date as yyyy-MM-dd. Open the result at /#/page/ followed by its id.',
    ['records.read', 'records.create'],
  )
  add(
    notes,
    'Find notes',
    'search',
    { q: 'Search term', kind: notes?.slug },
    'Ask for Input, then Quick Look the returned excerpts.',
    ['records.read', 'search.read'],
  )
  add(
    notes,
    'Ask Lifebase',
    'ask',
    { prompt: 'Dictated Text' },
    'Dictate a question. Speak the text field from the response.',
    ['records.read', 'search.read'],
  )
  add(
    routines ? habits : undefined,
    'Check in a habit',
    'records',
    {
      kind: habits?.slug,
      title: 'Check-in',
      data: fields(habits, { habit: ['Habit ID'], date: 'YYYY-MM-DD', completed: true }),
    },
    'Use the habit record ID and today’s date. Choose a habit you can access.',
  )
  add(
    transactions,
    'Draft an expense',
    'records',
    {
      kind: transactions?.slug,
      title: 'Payee',
      data: fields(transactions, {
        type: 'Expense',
        date: 'YYYY-MM-DD',
        amount: 'USD 19.95',
        status: 'Draft',
      }),
    },
    'Ask for the payee and amount. Review the draft and choose its account in Studio.',
  )
  return recipes
}
