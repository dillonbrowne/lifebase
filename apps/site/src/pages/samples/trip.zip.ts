import { readFileSync } from 'node:fs'
import { tripArchive } from '../../lib/trial'

export function GET() {
  const archive = tripArchive(readFileSync('../../docs/images/kyoto-filter.webp'))
  return new Response(new Uint8Array(archive), { headers: { 'Content-Type': 'application/zip' } })
}
