import { alternatives } from './alternatives'
import { menu } from './guides'
import { doc, url } from './product'
import { useCases } from './useCases'

export const tagline = 'Your self-hosted second brain'
export const description =
  'Lifebase is an open-source second brain for notes, tasks and personal databases. Host it with Docker, sync your iPhone and control what AI agents can access.'

// Short labels stay legible even when a messenger crops a wide card to a square.
const labels = new Map<string, string>([
  [url(), tagline],
  [url('ai/'), 'Memory for your AI agents'],
  [url('features/'), 'Features and modules'],
  [url('compare/'), 'Where should your notes live?'],
  [url('alternatives/'), 'Self-hosted alternatives'],
  [url('use-cases/'), 'What you can do with Lifebase'],
  [doc(), 'Documentation'],
])
for (const [slug, name] of Object.values(menu).flat()) labels.set(doc(slug), name)
for (const { slug, name } of useCases) labels.set(url(`use-cases/${slug}/`), name)
for (const { slug, name } of alternatives)
  labels.set(url(`alternatives/${slug}/`), `Compared with ${name}`)

export const cards = new Map(
  [...labels].map(([path, label]) => {
    const name = path.slice(url().length, -1).replaceAll('/', '-') || 'lifebase'
    return [path, { name, label, src: url(`share/${name}.jpg`) }]
  }),
)
