import { alternatives, type Alternative } from './alternatives'
import { useCases, type UseCase } from './useCases'
import { url } from './product'

type Link = readonly [label: string, href: string]
const useLink = (item: UseCase): Link => [item.name, url(`use-cases/${item.slug}/`)]
const comparisonLink = (item: Alternative): Link => [
  `${item.name} alternative`,
  url(`alternatives/${item.slug}/`),
]

// Use the same editorial connections in both directions, in HTML and Markdown.
export function relatedTo(item: Alternative | UseCase): Link[] {
  if ('topic' in item) {
    return [
      ...useCases.filter((other) => other.slug !== item.slug && other.topic === item.topic).map(useLink),
      ...item.related.map((slug) => {
        const match = alternatives.find((other) => other.slug === slug)
        if (!match) throw Error(`Unknown alternative: ${slug}`)
        return comparisonLink(match)
      }),
      ['All use cases', url('use-cases/')],
    ]
  }
  const matches = useCases.filter((page) => page.related.some((slug) => slug === item.slug))
  const peers = alternatives.filter(
    (other) =>
      other.slug !== item.slug &&
      (other.group === item.group || matches.some((page) => page.related.includes(other.slug))),
  )
  // Prefer comparisons that share a concrete use case, then other tools in the group.
  const score = (other: (typeof alternatives)[number]) =>
    matches.filter((page) => page.related.includes(other.slug)).length
  return [
    ...matches.map(useLink),
    ...peers
      .sort((a, b) => score(b) - score(a))
      .slice(0, 4)
      .map(comparisonLink),
    ['All alternatives', url('alternatives/')],
    ['Compare in one table', url('compare/')],
  ]
}
