import type { APIRoute } from 'astro'
import { readFileSync } from 'node:fs'
import { create, type Font } from 'fontkitten'
import sharp from 'sharp'
import mark from '../../../../../public/mark.svg?raw'
import { cards, tagline } from '../../lib/share'

// Each crop keeps the sun round and the wordmark clear of the birds and mountain ridge.
const layouts = {
  link: { width: 1200, height: 630, sky: 176, x: 600, y: 151, scale: 1 },
  square: { width: 1080, height: 1080, sky: 370, x: 540, y: 290, scale: 1.48 },
  header: { width: 1500, height: 500, sky: 200, x: 600, y: 161, scale: 1.06 },
  reddit: { width: 1920, height: 256, sky: 0, x: 755, y: 138, scale: 0.74 },
}
type Artwork = { layout: keyof typeof layouts; label: string }
export const getStaticPaths = () =>
  [
    ...[...cards.values()].map(({ name, label }) => ({ name, label, layout: 'link' as const })),
    ...(['square', 'header', 'reddit'] as const).map((layout) => ({
      name: layout,
      label: tagline,
      layout,
    })),
  ].map(({ name, ...props }) => ({ params: { name }, props }))

// Draw outlines from the same local fonts as the site. No host fonts or web requests.
function font(family: string) {
  const file = `node_modules/@fontsource-variable/${family}/files/${family}-latin-wght-normal.woff2`
  const face = create(readFileSync(file))
  if (face.isCollection) throw Error(`Expected a single face: ${file}`)
  return face
}
const display = font('funnel-display')
const sans = font('funnel-sans')
function line(face: Font, text: string, size: number, tracking: number, weight: number) {
  let x = 0
  const paths = face.glyphsForString(text).map((glyph) => {
    if (!glyph.id) throw Error(`Missing glyph in "${text}"`)
    const path = `<path transform="translate(${x})" d="${glyph.path.toSVG()}"/>`
    x += glyph.advanceWidth + tracking
    return path
  })
  const scale = size / face.unitsPerEm
  return {
    width: (x - tracking) * scale,
    svg: `<g transform="scale(${scale} ${-scale})" stroke-width="${weight}" stroke-linejoin="round">${paths.join('')}</g>`,
  }
}

const word = line(display, 'Lifebase', 115, 4, 43)
const logo = mark.replace('<svg ', '<svg width="32" height="32" ')
function lockup(label: string) {
  const sub = line(sans, label, 45, 0, 22)
  const scale = Math.min(1, 550 / sub.width)
  return `<g fill="#103c32" stroke="#103c32">
    <g transform="translate(${-(word.width + 128) / 2} 0)">
      <g transform="translate(0 -95) scale(3.5)" stroke="none">${logo}</g>
      <g transform="translate(128 0)">${word.svg}</g>
    </g>
    <g transform="translate(${(-sub.width * scale) / 2} 66) scale(${scale})">${sub.svg}</g>
  </g>`
}

const valley = readFileSync('../../public/valley-small.webp')
const panorama = readFileSync('../../public/valley.webp')
export const GET: APIRoute<Artwork> = async ({ props: { layout, label } }) => {
  const { width, height, sky, x, y, scale } = layouts[layout]
  const banner = layout === 'header' || layout === 'reddit'
  const square = layout === 'square'
  const landscape = sharp(banner ? panorama : valley)
    .resize({ width: square ? 1775 : width })
    .extract({ left: square ? 320 : 0, top: 0, width, height: height - sky })
    .extend({ top: sky, extendWith: 'copy' })
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#e0ede7"/><stop offset=".65" stop-color="#f7f3e5"/>
      <stop offset="1" stop-color="#f7f3e5" stop-opacity="0"/>
    </linearGradient>
    ${sky ? `<rect width="100%" height="${sky * 1.38}" fill="url(#sky)"/>` : ''}
    <g transform="translate(${x} ${y}) scale(${scale})">${lockup(label)}</g>
  </svg>`
  const jpeg = await landscape
    .composite([{ input: Buffer.from(overlay) }])
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
    .toBuffer()
  return new Response(new Uint8Array(jpeg), { headers: { 'Content-Type': 'image/jpeg' } })
}
