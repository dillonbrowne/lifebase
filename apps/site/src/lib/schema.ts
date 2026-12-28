import { repo, url, version } from './product'

// Structured data repeats only what the page already shows.
const origin = import.meta.env.SITE
const software = {
  '@type': 'SoftwareApplication',
  '@id': new URL(url('#software'), origin).href,
  name: 'Lifebase',
  url: new URL(url(), origin).href,
  applicationCategory: 'ProductivityApplication',
  operatingSystem: 'Docker, Kubernetes, Linux',
  softwareVersion: version,
  license: 'https://www.gnu.org/licenses/agpl-3.0.html',
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  sameAs: [repo],
}
export const about = (description: string) => ({ ...software, description })
export const website = {
  '@type': 'WebSite',
  name: 'Lifebase',
  alternateName: 'lifebase.dev',
  url: software.url,
  about: { '@id': software['@id'] },
}
export const answers = (items: readonly (readonly [string, string])[]) => ({
  '@type': 'FAQPage',
  mainEntity: items.map(([name, text]) => ({
    '@type': 'Question',
    name,
    acceptedAnswer: { '@type': 'Answer', text },
  })),
})
export const breadcrumbs = (items: readonly (readonly [name: string, path: string])[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    item: new URL(path, origin).href,
  })),
})
// Escaping "<" keeps text from closing the script element.
export const jsonLd = (graph: readonly object[]) =>
  JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')
