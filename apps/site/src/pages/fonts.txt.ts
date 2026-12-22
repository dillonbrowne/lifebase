import { readFileSync } from 'node:fs'

export function GET() {
  const notices = ['funnel-sans', 'funnel-display'].map((name) =>
    readFileSync(`node_modules/@fontsource-variable/${name}/LICENSE`, 'utf8'),
  )
  return new Response(notices.join('\n\n'))
}
