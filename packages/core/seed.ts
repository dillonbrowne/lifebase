import { object, planModule, property as f } from '../module-sdk'
import { library, moduleFor } from '../module-sdk/library'
import { preset } from '../contracts/features'
import { record, shift, settings, type Input, type Workspace } from '../contracts'

const status = f('Status', 'select', ['To do', 'In progress', 'Done'])
export const defaults: Workspace['objects'] = [
  object('Notes', 'Note', 'FileText', '#487db7', [f('Folder')], 'List'),
  object('Tasks', 'Task', 'CircleCheckBig', '#33866e', [
    status,
    f('Due', 'date'),
    f('Due time', 'time'),
    f('Time zone', 'timezone'),
    f('Priority', 'select', ['High', 'Medium', 'Low']),
    f('Project', 'relation', [], 'projects'),
    f('Repeat', 'select', ['Daily', 'Weekly', 'Monthly']),
  ]),
  object(
    'Projects',
    'Project',
    'FolderKanban',
    '#c48b3c',
    [
      f('Status', 'select', ['Planned', 'Active', 'Paused', 'Done']),
      f('Progress', 'percentage'),
      f('Due', 'date'),
      f('Goal', 'relation', [], 'goals'),
    ],
    'Gallery',
  ),
  object('Goals', 'Goal', 'Target', '#c56c56', [f('Progress', 'percentage'), f('Deadline', 'date')]),
  {
    ...object(
      'People',
      'Person',
      'Users',
      '#896db0',
      [
        f('Email', 'email'),
        f('Phone', 'phone'),
        f('Birthday', 'date'),
        f('Company', 'relation', [], 'organizations'),
        f('Last contacted', 'date'),
      ],
      'List',
    ),
    enabledLayouts: ['List', 'Table', 'Gallery'],
  },
  object('Organizations', 'Organization', 'Building2', '#6585a3', [f('Website', 'url')]),
  object('Bookmarks', 'Bookmark', 'Bookmark', '#d07c65', [f('URL', 'url')], 'Gallery'),
  object('Journal', 'Daily note', 'NotebookPen', '#548575', [f('Date', 'date')], 'Calendar'),
]

// Plan once, using the same bindings as an install. Contacts extends People in place.
export const objects = new Map<string, Workspace['objects'][number]>(
  defaults.map((object) => [object.slug, object]),
)
for (const kit of library) {
  const existing = [...objects.values()]
  for (const object of planModule(moduleFor(kit, existing), existing)) objects.set(object.slug, object)
}
for (const object of objects.values())
  if (!object.recipe) objects.set(object.slug, { ...object, recipe: preset(object) })

export function initial(sample: boolean): Workspace {
  const records: Workspace['records'] = []
  const add = (input: Input, mins: number) => {
    const updated = new Date(Date.now() - mins * 60000).toISOString()
    const r = record.parse({ ...input, created: updated, updated, id: crypto.randomUUID(), version: 1 })
    records.push(r)
    return r.id
  }
  if (sample) {
    const goal = add(
      {
        kind: 'goals',
        title: '2027 goals',
        favorite: true,
        data: { progress: 25 },
        body: '## Things worth making time for\n\n- Spend a month in Japan\n- Publish a new portfolio\n- Read 24 books\n\nSee [[Japan trip]] and [[Reading list]].',
      },
      185,
    )
    const travel = add(
      {
        kind: 'projects',
        title: 'Japan trip',
        favorite: true,
        cover: 'mountain',
        data: { progress: 65, status: 'Active', goal: [goal] },
        body: '## Two weeks in Japan\n\nStart with three nights in Tokyo. Take the train to Kyoto for the gardens, then make time for a slow weekend in the mountains.\n\n## Ideas\n\n- Book a pottery class\n- Walk the Nakasendo trail\n- Explore the backstreets of Yanaka\n\n[[Travel checklist]]',
      },
      34,
    )
    const site = add(
      {
        kind: 'projects',
        title: 'Portfolio redesign',
        cover: 'studio',
        data: { progress: 40, status: 'Active' },
        body: '## A quieter portfolio\n\nStart with the work. Lead with three projects and a short introduction.\n\nDesign review with [[Maya Chen]].',
      },
      290,
    )
    const garden = add(
      {
        kind: 'projects',
        title: 'Home garden',
        cover: 'garden',
        data: { progress: 80, status: 'Active' },
        body: '## Spring planting\n\nBasil, thyme, tomatoes and mint for the balcony.',
      },
      540,
    )
    add(
      {
        kind: 'notes',
        title: 'Weekly review',
        favorite: true,
        body: '## What went well?\n\nThe first draft of [[Portfolio redesign]] is ready for feedback. I kept the mornings clear for deep work.\n\n## Next week\n\n- [ ] Sketch the mobile layout\n- [ ] Plan the next leg of [[Japan trip]]\n\n## Open tasks\n\n{{view:tasks}}',
        tags: ['weekly', 'reflection'],
      },
      5,
    )
    add(
      {
        kind: 'notes',
        title: 'Reading list',
        favorite: true,
        cover: 'books',
        body: '## Up next\n\n- The Creative Act — Rick Rubin\n- The Dispossessed — Ursula K. Le Guin\n- A Pattern Language — Christopher Alexander\n\nRecommended by [[Maya Chen]].',
      },
      82,
    )
    add(
      {
        kind: 'people',
        title: 'Maya Chen',
        data: { email: 'maya@example.com', last_contacted: shift(-3) },
        body: 'Product designer and ceramicist. We met in a printmaking class. Ask about the Kyoto pottery workshop.',
      },
      422,
    )
    add(
      {
        kind: 'notes',
        title: 'Travel checklist',
        parent: travel,
        body: '- [ ] Confirm passport dates\n- [ ] Train tickets\n- [ ] Travel insurance',
      },
      900,
    )
    add(
      {
        kind: 'notes',
        title: 'Ideas for the studio',
        tags: ['inbox'],
        body: 'Try the desk by the window. Add a second shelf for sketchbooks.',
      },
      1500,
    )
    add(
      {
        kind: 'bookmarks',
        title: 'The Public Domain Review',
        data: { url: 'https://publicdomainreview.org' },
      },
      1800,
    )
    for (const [i, title] of [
      'Review homepage wireframes',
      'Book flights to Tokyo',
      'Send meeting notes to Maya',
      'Pick up potting soil',
      'Draft the monthly newsletter',
      'Set up the project board',
    ].entries()) {
      const project = [site, travel, site, garden][i]
      add(
        {
          kind: 'tasks',
          title,
          data: {
            status: i === 5 ? 'Done' : 'To do',
            due: shift(Math.floor(i / 3)),
            priority: i === 0 ? 'High' : 'Medium',
            ...(project ? { project: [project] } : {}),
          },
        },
        600 + i,
      )
    }
  }
  return {
    objects: structuredClone([...objects.values()]),
    records,
    ...settings.parse({
      prefs: {
        name: sample ? 'Dillon' : 'Owner',
        theme: 'Light',
        order: [],
        widgets: ['Recent', 'Tasks', 'Projects'],
        instructions: '',
      },
      rules: [],
      views: [],
    }),
  }
}
