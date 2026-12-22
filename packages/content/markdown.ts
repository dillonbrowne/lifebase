import { Lexer, type Token, type Tokens } from 'marked'

// Keep visible text (including code and table cells) but never link destinations,
// attachment URLs or raw HTML. This is plain text, not safe-to-inject HTML.
function text(tokens: Token[]): string {
  return tokens
    .map((t): string => {
      switch (t.type) {
        case 'html':
        case 'image':
        case 'def':
          return ''
        case 'heading': {
          const heading = text(t.tokens ?? []).trim()
          return heading + (/[.:?!]$/.test(heading) ? ' ' : ' · ')
        }
        case 'list':
          return t.items.map((item: Tokens.ListItem) => text(item.tokens)).join(' ') + ' '
        case 'table':
          return (
            [t.header, ...t.rows]
              .flatMap((row: Tokens.TableCell[]) => row.map((cell) => text(cell.tokens)))
              .join(' ') + ' '
          )
        case 'space':
        case 'br':
        case 'hr':
          return ' '
        default:
          return (
            ('tokens' in t && t.tokens ? text(t.tokens) : 'text' in t ? String(t.text) : '') +
            (['paragraph', 'blockquote', 'list_item', 'code'].includes(t.type) ? ' ' : '')
          )
      }
    })
    .join('')
}

export function plainText(body: string | Token[]) {
  return text(typeof body === 'string' ? Lexer.lex(body) : body)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ ·$/, '')
}

// Studio previews are intentionally bounded. The search index needs full documents.
export function excerpt(body: string, limit = 140) {
  if (!body || limit < 1) return ''
  const source = body
    .slice(0, 4096)
    .replace(/\{\{view:[^}\n]*\}\}/g, ' ')
    .replace(/\[\[([^\]\n]+)\]\]/g, '$1')
  let plain = ''
  try {
    plain = plainText(source)
  } catch {
    return ''
  }
  const chars = Array.from(plain)
  if (chars.length <= limit) return plain
  const part = chars.slice(0, limit - 1).join('')
  const boundary = part.lastIndexOf(' ')
  return (boundary > limit * 0.65 ? part.slice(0, boundary) : part).trimEnd() + '…'
}
