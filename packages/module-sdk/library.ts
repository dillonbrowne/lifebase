import { definition, type Definition, type Field, type Layout } from '../contracts'
import { preset, selectFeature } from '../contracts/features'
import { inventoryRevision } from '../contracts/inventory'
import { methods, phases, programStates, scheduleStates } from '../contracts/training-values'
import { catalog, defineModule, object, property as f, type Module } from './index'

function collection(
  label: string,
  singular: string,
  icon: string,
  color: string,
  fields: Field[],
  layout: Layout = 'List',
  extra: Layout[] = [],
) {
  return definition.parse({
    ...object(label, singular, icon, color, fields, layout),
    page: {
      highlights: fields
        .filter((f) => ['photo', 'money', 'date', 'rating'].includes(f.type))
        .slice(0, 3)
        .map((f) => f.key),
    },
    enabledLayouts: [...new Set([layout, 'List', 'Table', ...extra])],
  })
}
function kit(
  id: string,
  category: string,
  name: string,
  summary: string,
  objects: Definition[],
  revision = 1,
) {
  const manifest = defineModule({
    name,
    version: `${revision}.0.0`,
    package: { id, revision },
    objects: objects.map((d) => ({
      ...d,
      recipe: preset({ ...d, module: { id, source: d.slug, version: revision, fields: {} } }),
    })),
  })
  return { id, category, name, summary, manifest }
}
const relation = (label: string, target: string) => f(label, 'relation', [], target)
const date = (label: string) => f(label, 'date')
const select = (label: string, ...options: string[]) => f(label, 'select', options)
const blue = '#426ca2',
  green = '#32785b',
  red = '#b65746',
  gold = '#a16b27',
  purple = '#8062aa'
export const library = [
  kit(
    'finance',
    'Finance',
    'Personal finance',
    'Track balances, credit cards, spending and transfers in their original currencies.',
    [
      collection('Accounts', 'Account', 'Landmark', green, [
        select('Type', 'Checking', 'Savings', 'Cash', 'Credit card', 'Loan', 'Investment'),
        f('Institution'),
        f('Last four'),
        f('Opening balance', 'money'),
        f('Closed', 'checkbox'),
      ]),
      collection(
        'Credit cards',
        'Credit card',
        'CreditCard',
        blue,
        [
          relation('Account', 'accounts'),
          f('Last four'),
          f('Network'),
          f('Credit limit', 'money'),
          f('Statement balance', 'money'),
          f('Minimum payment', 'money'),
          date('Payment due'),
          f('Annual fee', 'money'),
          date('Renewal'),
        ],
        'List',
        ['Calendar'],
      ),
      collection(
        'Transactions',
        'Transaction',
        'ArrowLeftRight',
        green,
        [
          date('Date'),
          select('Type', 'Income', 'Expense', 'Transfer'),
          relation('Account', 'accounts'),
          relation('Destination', 'accounts'),
          f('Amount', 'money'),
          f('Category'),
          f('Payee'),
          f('Receipt', 'file'),
          select('Status', 'Draft', 'Posted'),
          relation('Reverses', 'transactions'),
        ],
        'Table',
        ['Calendar'],
      ),
      collection(
        'Budgets',
        'Budget',
        'Wallet',
        gold,
        [f('Category'), date('Start'), date('End'), f('Limit', 'money')],
        'List',
        ['Timeline'],
      ),
    ],
  ),
  kit(
    'contacts',
    'People',
    'Contacts',
    'Add photos, labeled numbers, addresses and follow-ups to People.',
    [
      collection(
        'People',
        'Person',
        'Users',
        purple,
        [
          f('Photo', 'photo'),
          f('First name'),
          f('Last name'),
          f('Preferred name'),
          f('Email', 'email'),
          f('Phone', 'phone'),
          f('Emails', 'contacts'),
          f('Phones', 'contacts'),
          f('Addresses', 'addresses'),
          date('Birthday'),
          f('Job title'),
          relation('Company', 'organizations'),
          date('Last contacted'),
          date('Follow up'),
          f('Website', 'url'),
        ],
        'List',
        ['Gallery'],
      ),
    ],
  ),
  kit(
    'calendar',
    'Productivity',
    'Calendar',
    'Schedule meetings with local start and end times, time zones and attendees.',
    [
      collection(
        'Meetings',
        'Meeting',
        'CalendarDays',
        blue,
        [
          date('Date'),
          f('Start', 'time'),
          date('End date'),
          f('End', 'time'),
          f('Time zone', 'timezone'),
          f('Location', 'location'),
          relation('Attendees', 'people'),
          relation('Project', 'projects'),
          f('Conference', 'url'),
          f('Private', 'checkbox'),
        ],
        'Calendar',
        ['Timeline'],
      ),
    ],
  ),
  kit(
    'checklists',
    'Productivity',
    'Checklists',
    'Start a fresh packing list or procedure from a reusable template.',
    [
      collection('Checklist templates', 'Checklist template', 'ListChecks', green, [
        f('Items', 'checklist'),
      ]),
      collection(
        'Checklists',
        'Checklist',
        'CircleCheckBig',
        green,
        [
          f('Items', 'checklist'),
          relation('Template', 'checklist_templates'),
          f('Template version', 'number'),
          date('Due'),
        ],
        'List',
        ['Calendar'],
      ),
    ],
  ),
  kit(
    'kitchen',
    'Food',
    'Recipes',
    'Scale ingredients, follow cooking steps and organize meals and shopping.',
    [
      collection(
        'Recipes',
        'Recipe',
        'CookingPot',
        red,
        [
          f('Photo', 'photo'),
          f('Servings', 'number'),
          f('Ingredients', 'ingredients'),
          f('Steps', 'steps'),
          f('Prep minutes', 'duration'),
          f('Cook minutes', 'duration'),
          f('Rating', 'rating'),
          f('Source', 'url'),
        ],
        'Gallery',
      ),
      collection(
        'Meal plans',
        'Meal',
        'CalendarDays',
        green,
        [
          date('Date'),
          select('Meal', 'Breakfast', 'Lunch', 'Dinner', 'Snack'),
          relation('Recipes', 'recipes'),
          f('Servings', 'number'),
        ],
        'Calendar',
      ),
      collection('Shopping lists', 'Shopping list', 'ShoppingBasket', gold, [
        f('Items', 'checklist'),
        relation('Recipes', 'recipes'),
      ]),
    ],
  ),
  kit(
    'nutrition',
    'Food',
    'Macro tracking',
    'Log ingredients by weight, review optional photo estimates and total calories, protein, carbs and fat by day.',
    [
      collection(
        'Food log',
        'Food entry',
        'Leaf',
        green,
        [
          date('Date'),
          select('Meal', 'Breakfast', 'Lunch', 'Dinner', 'Snack'),
          f('Ingredients', 'nutrition'),
        ],
        'List',
        ['Calendar'],
      ),
    ],
  ),
  kit(
    'training',
    'Health',
    'Training',
    'Plan a program, follow a workout and compare your sets with last time.',
    [
      collection(
        'Workouts',
        'Workout',
        'Dumbbell',
        green,
        [f('Plan', 'prescription'), relation('Exercises', 'exercises'), f('Cover', 'photo')],
        'List',
        ['Gallery'],
      ),
      collection(
        'Exercises',
        'Exercise',
        'Activity',
        blue,
        [
          select('Method', ...methods),
          f('Muscle'),
          f('Equipment'),
          f('Cue', 'long text'),
          f('Instructions', 'steps'),
          f('Demonstration', 'file'),
          f('Thumbnail', 'photo'),
          relation('Alternatives', 'exercises'),
        ],
        'List',
        ['Gallery'],
      ),
      collection(
        'Training programs',
        'Program',
        'Library',
        purple,
        [f('Days', 'cycle'), relation('Workouts', 'workouts'), f('Goal'), f('Cover', 'photo')],
        'List',
        ['Gallery'],
      ),
      collection('Program enrollments', 'Enrollment', 'Target', green, [
        relation('Program', 'training_programs'),
        date('Date'),
        select('Status', ...programStates),
        f('Source version', 'number'),
      ]),
      collection(
        'Training schedule',
        'Scheduled workout',
        'CalendarDays',
        blue,
        [
          date('Date'),
          f('Start', 'time'),
          f('Time zone', 'timezone'),
          select('Status', ...scheduleStates),
          relation('Workout', 'workouts'),
          f('Source version', 'number'),
          f('Plan', 'prescription'),
        ],
        'Calendar',
        ['Timeline'],
      ),
      collection(
        'Workout log',
        'Session',
        'Dumbbell',
        green,
        [
          date('Date'),
          select('Status', ...phases),
          f('Sets', 'performance'),
          f('Plan', 'prescription'),
          f('Effort', 'rating'),
          relation('Scheduled', 'training_schedule'),
          relation('Workout', 'workouts'),
          f('Source version', 'number'),
          f('Started', 'datetime'),
          f('Finished', 'datetime'),
          f('Paused', 'datetime'),
          f('Elapsed', 'number'),
          f('Timer', 'datetime'),
          f('Timer type'),
        ],
        'List',
        ['Calendar'],
      ),
      collection(
        'Body measurements',
        'Measurement',
        'Activity',
        gold,
        [date('Date'), f('Measurements', 'measurements'), f('Photo', 'photo')],
        'List',
        ['Calendar', 'Gallery'],
      ),
    ],
  ),
  kit(
    'travel',
    'Travel',
    'Trips',
    'Plan trips, itineraries and reservations with separate departure and arrival time zones.',
    [
      collection(
        'Trips',
        'Trip',
        'Plane',
        blue,
        [
          f('Destination', 'location'),
          date('Start'),
          date('End'),
          relation('Travelers', 'people'),
          f('Budget', 'money'),
          f('Packing', 'checklist'),
        ],
        'Timeline',
        ['Calendar', 'Gallery'],
      ),
      collection(
        'Itinerary',
        'Stop',
        'Compass',
        green,
        [
          relation('Trip', 'trips'),
          date('Date'),
          f('Start', 'time'),
          f('Time zone', 'timezone'),
          date('Arrival date'),
          f('Arrival', 'time'),
          f('Arrival zone', 'timezone'),
          select('Category', 'Flight', 'Train', 'Hotel', 'Transfer', 'Dining', 'Activity'),
          f('Location', 'location'),
          f('Position', 'coordinates'),
          f('Confirmation'),
          f('Reservation', 'file'),
          f('Cost', 'money'),
        ],
        'Timeline',
        ['Calendar'],
      ),
    ],
  ),
  kit(
    'codex',
    'Technology',
    'Codex',
    'Keep engineering standards, examples, snippets and architecture decisions together.',
    [
      collection(
        'Standards',
        'Standard',
        'CodeXml',
        purple,
        [
          select('Status', 'Draft', 'Approved', 'Deprecated'),
          select('Priority', 'Required', 'Recommended'),
          f('Rule', 'long text'),
          f('Language'),
          f('Framework'),
          f('Repository'),
          f('Directory'),
          f('Pattern'),
          f('Good example', 'long text'),
          f('Bad example', 'long text'),
          date('Reviewed'),
        ],
        'List',
        ['Graph'],
      ),
      collection('Snippets', 'Snippet', 'FileCode', blue, [
        f('Language'),
        f('Code', 'long text'),
        relation('Standards', 'standards'),
      ]),
      collection(
        'Decisions',
        'Decision',
        'Lightbulb',
        gold,
        [
          date('Date'),
          select('Status', 'Proposed', 'Accepted', 'Superseded'),
          f('Repository'),
          relation('Standards', 'standards'),
        ],
        'List',
        ['Graph'],
      ),
    ],
  ),
  kit(
    'inventory',
    'Home',
    'Home inventory',
    'Scan barcodes, record what is inside each box and keep receipts, serial numbers and warranties together.',
    [
      collection(
        'Inventory',
        'Item',
        'House',
        green,
        [
          f('Photo', 'photo'),
          f('Room'),
          f('Serial number'),
          date('Purchased'),
          f('Price', 'money'),
          f('Receipt', 'file'),
          select('Type', 'Place', 'Box', 'Item'),
          f('Barcode'),
          f('Quantity', 'number'),
          f('Category'),
          f('Brand'),
          f('Model'),
        ],
        'Gallery',
      ),
      collection(
        'Warranties',
        'Warranty',
        'ShieldCheck',
        blue,
        [
          relation('Items', 'inventory'),
          date('Expires'),
          f('Coverage', 'long text'),
          f('Policy', 'file'),
          f('Support', 'url'),
        ],
        'Table',
        ['Calendar'],
      ),
    ],
    inventoryRevision,
  ),
  kit('habits', 'Health', 'Habits', 'Log recurring routines and measurements over time.', [
    collection('Habits', 'Habit', 'Sprout', green, [f('Weekly target', 'number'), f('Unit')]),
    collection(
      'Habit log',
      'Check-in',
      'CircleCheckBig',
      blue,
      [
        relation('Habit', 'habits'),
        date('Date'),
        f('Completed', 'checkbox'),
        f('Measurements', 'measurements'),
      ],
      'Calendar',
      ['Timeline'],
    ),
  ]),
  kit(
    'infrastructure',
    'Technology',
    'Homelab',
    'Track hosts, their services and upcoming domain renewals.',
    [
      collection(
        'Hosts',
        'Host',
        'Database',
        purple,
        [f('Hostname'), f('Location'), f('Operating system'), date('Last maintenance')],
        'Table',
      ),
      collection(
        'Services',
        'Service',
        'Layers',
        blue,
        [relation('Host', 'hosts'), f('URL', 'url'), f('Version'), date('Last backup')],
        'Table',
      ),
      collection(
        'Domains',
        'Domain',
        'Globe',
        green,
        [f('Registrar'), date('Renewal'), relation('Services', 'services')],
        'Table',
        ['Calendar'],
      ),
    ],
  ),
  ...catalog
    .filter((d) => !['meetings', 'trips'].includes(d.slug))
    .map((d) => kit(d.slug, 'Collections', d.label, d.fields.map((x) => x.label).join(' · '), [d])),
]
export type Kit = (typeof library)[number]
export type Bindings = NonNullable<Module['package']>['bindings']
/** Prepare the same install request for Studio previews, automation and the catalog. */
export function moduleFor(
  kit: Kit,
  existing: Definition[],
  bindings = suggestedBindings(kit, existing),
): Module {
  const spec = kit.manifest.package
  if (!spec || spec.id !== kit.id) throw Error(`Invalid module identity: ${kit.id}`)
  // Packing is an optional cross-module integration. A workspace that has
  // never installed checklists can still install and use its itinerary.
  const objects = kit.manifest.objects.map((d) => {
    if (!d.recipe?.features.some((f) => f.type === 'packing')) return d
    const target = selectFeature(
      existing.map((o) => ({ ...o, enabled: true })),
      'checklist',
    )
    return {
      ...d,
      recipe: {
        ...d.recipe,
        features: d.recipe.features.flatMap((f) =>
          f.type !== 'packing' ? [f] : target ? [{ ...f, target: target.slug }] : [],
        ),
      },
    }
  })
  return { ...kit.manifest, objects, package: { ...spec, bindings } }
}
export function suggestedBindings(kit: Kit, existing: Definition[]): Bindings {
  const bindings: Bindings = {}
  for (const source of kit.manifest.objects) {
    const prior =
      existing.find((d) => d.module?.id === kit.id && d.module.source === source.slug) ??
      existing.find((d) => d.slug === source.slug)
    if (prior)
      bindings[source.slug] = {
        target: prior.slug,
        from: prior.module?.version ?? 0,
        fields: prior.module?.fields ?? {},
      }
  }
  return bindings
}
