import { posix } from 'node:path'

export function localLink(from: string, href: string) {
  if (/^(https?:\/\/|mailto:)/i.test(href)) return undefined
  const [path = '', ...parts] = href.split('#')
  const relative = decodeURIComponent(path)
  const file = relative ? posix.join(posix.dirname(from), relative) : from
  if (
    /^(?:[a-z][\w+.-]*:|\/)|\\/i.test(relative) ||
    Array.from(relative).some((char) => char.charCodeAt(0) < 32) ||
    file === '..' ||
    file.startsWith('../')
  )
    throw Error(`Unexpected repository link: ${href}`)
  return { file, hash: decodeURIComponent(parts.join('#')) }
}
