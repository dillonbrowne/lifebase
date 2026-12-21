import type { Settings } from '../contracts'

export const accents = {
  Forest: '#08704e',
  Blue: '#2563eb',
  Purple: '#8045df',
  Orange: '#ed741c',
  Rose: '#de3863',
  Amber: '#e6a00a',
  Teal: '#07999b',
} as const

// Older workspaces stored a named accent. Keep their original light/dark pairs.
const named = { Forest: accents.Forest, Indigo: '#4946a6', Clay: '#934627' }
const darkColors: Record<string, string> = {
  [named.Forest]: '#68dcaa',
  [named.Indigo]: '#b9b8ff',
  [named.Clay]: '#ffb99c',
}

export function selectedColor({
  accent,
  accentColor,
}: Pick<Settings['prefs'], 'accent' | 'accentColor'>) {
  return accentColor?.toLowerCase() ?? named[accent === 'Mono' ? 'Forest' : accent]
}

function linear(byte: number) {
  const s = byte / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

// Find the smallest sRGB mix toward black/white that meets the luminance
// budget. Leave room for accent text on tinted selections as well as paper.
type RGB = [number, number, number]
function adjust(rgb: RGB, dark: boolean) {
  const endpoint = dark ? 255 : 0
  const mix = (amount: number): RGB => {
    const blend = (c: number) => Math.round(c + (endpoint - c) * amount)
    return [blend(rgb[0]), blend(rgb[1]), blend(rgb[2])]
  }
  const readable = ([r, g, b]: RGB) => {
    const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    return dark ? luminance >= 0.38 : luminance <= 0.13
  }
  let low = 0
  let high = readable(rgb) ? 0 : 1
  while (high - low > 1 / 512) {
    const mid = (low + high) / 2
    if (readable(mix(mid))) high = mid
    else low = mid
  }
  return (
    '#' +
    mix(high)
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  )
}

export function accentPair(hex: string) {
  const value = parseInt(hex.slice(1), 16)
  const rgb: RGB = [value >> 16, (value >> 8) & 255, value & 255]
  return { light: adjust(rgb, false), dark: darkColors[hex.toLowerCase()] ?? adjust(rgb, true) }
}
