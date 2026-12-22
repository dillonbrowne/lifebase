import { index } from '../lib/markdown'

export const GET = () =>
  new Response(index, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
