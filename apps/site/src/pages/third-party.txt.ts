import { readFileSync } from 'node:fs'

export function GET() {
  const notices = [
    'Taste frontend assets — https://github.com/Leonxlnx/taste-skill/tree/v2.5.1',
    readFileSync('LICENSE-taste.txt', 'utf8'),
    'Lucide and Feather icons — https://lucide.dev',
    readFileSync('node_modules/lucide-react/LICENSE', 'utf8'),
    'For Funnel Sans and Funnel Display, see fonts.txt.',
  ]
  return new Response(notices.join('\n\n'))
}
