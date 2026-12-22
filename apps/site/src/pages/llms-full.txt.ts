import { full } from '../lib/markdown'

export const GET = () => new Response(full, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
