import type { APIRoute } from 'astro'
import { url } from '../../lib/product'
import { documents } from '../../lib/markdown'

export const getStaticPaths = () =>
  [...documents].map(([path, text]) => ({
    params: { path: path.slice(url().length).replace(/\/$/, '') || undefined },
    props: { text },
  }))
export const GET: APIRoute<{ text: string }> = ({ props }) =>
  new Response(props.text, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
