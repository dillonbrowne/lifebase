// Render a deterministic ink landscape at 3x, with layered ridgelines and individual pines.
import sharp from 'sharp'
let seed = 35732
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const width = 3000,
  height = 600
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#dae9e5"/><stop offset=".69" stop-color="#fff2d7"/><stop offset="1" stop-color="#e4e6d6"/></linearGradient>
<linearGradient id="wash"><stop stop-color="#e3eee6"/><stop offset=".25" stop-color="#e3eee6" stop-opacity=".97"/><stop offset=".51" stop-color="#e3eee6" stop-opacity=".25"/><stop offset=".76" stop-color="#e3eee6" stop-opacity="0"/></linearGradient>
<radialGradient id="glow"><stop stop-color="#ffddaa"/><stop offset="1" stop-color="#ffeccc" stop-opacity="0"/></radialGradient>
<linearGradient id="sun" x2="0" y2="1"><stop stop-color="#f6ae6d"/><stop offset="1" stop-color="#f7c690"/></linearGradient>
</defs>
<rect width="100%" height="100%" fill="url(#sky)"/><ellipse cx="2220" cy="240" rx="820" ry="560" fill="url(#glow)"/>
<circle cx="2220" cy="209" r="104" fill="url(#sun)"/>`
function ridge(points, ink, depth, pines = 0) {
  const ys = []
  function divide(x, a, y, b, d) {
    if (y - x < 2) {
      ys[x] = a
      return
    }
    const h = Math.floor((x + y) / 2),
      v = (a + b) / 2 + (rand() - 0.5) * d
    divide(x, a, h, v, d * 0.61)
    divide(h, v, y, b, d * 0.61)
  }
  for (let i = 1; i < points.length; i++) divide(...points[i - 1], ...points[i], depth)
  svg += `<path fill="${ink}" d="M0 625 ${ys.map((v, x) => `L${x} ${v | 0}`).join('')} V625Z"/>`
  if (!pines) return
  let path = ''
  for (let x = 0; x < width; x += 1 + rand() * pines * 0.13) {
    const y = ys[x | 0] + 4,
      h = pines * (0.18 + rand() ** 2) * (1 + Math.sin(x / 50) * 0.16)
    path += `M${x | 0} ${y | 0}v-${h | 0}`
    for (const side of [-1, 1]) {
      for (let i = 1; i < 22; i++) {
        const b = (h * i) / 21
        path += `L${(x + side * b * 0.12 * (0.35 + rand())) | 0} ${(y - h + b) | 0}L${(x + side * b * 0.04) | 0} ${(y - h + b - h * 0.04) | 0}`
      }
      path += `L${x | 0} ${(y + 4) | 0}V${(y - h) | 0}`
    }
  }
  svg += `<path fill="${ink}" d="${path}"/>`
}
ridge(
  [
    [0, 410],
    [1000, 288],
    [1400, 203],
    [1620, 240],
    [1970, 140],
    [2200, 285],
    [2610, 118],
    [3000, 140],
  ],
  '#c8cebb',
  80,
)
ridge(
  [
    [0, 440],
    [1180, 341],
    [1560, 273],
    [1720, 299],
    [1850, 251],
    [2100, 344],
    [2400, 243],
    [2650, 170],
    [2800, 201],
    [3000, 85],
  ],
  '#a7bdb1',
  65,
)
ridge(
  [
    [0, 465],
    [1300, 333],
    [1570, 295],
    [1870, 365],
    [2240, 420],
    [2570, 265],
    [2840, 242],
    [3000, 171],
  ],
  '#86a89c',
  57,
  10,
)
ridge(
  [
    [0, 470],
    [1280, 391],
    [1510, 355],
    [1840, 403],
    [2130, 459],
    [2420, 355],
    [2720, 330],
    [3000, 226],
  ],
  '#658f85',
  39,
  23,
)
svg += '<rect y="461" width="3000" height="139" fill="#d7dfca"/>'
for (let i = 0; i < 1500; i++) {
  const x = rand() * 3000
  svg += `<rect x="${x}" y="${462 + rand() * 138}" width="${rand() * 150}" height="${rand() * 3}" fill="${Math.abs(x - 2180) < rand() * 160 ? '#fff0bf' : '#769b8c'}" opacity="${rand() * 0.35}"/>`
}
ridge(
  [
    [0, 395],
    [1180, 370],
    [1360, 416],
    [1540, 424],
    [1760, 480],
    [1930, 492],
    [2180, 495],
    [2270, 491],
    [2590, 418],
    [3000, 300],
  ],
  '#48766c',
  26,
  36,
)
svg += '<rect x="1470" y="495" width="1030" height="140" fill="#d3dfcf"/>'
for (let i = 0; i < 470; i++) {
  const x = 1480 + rand() * 1000
  svg += `<rect x="${x}" y="${495 + rand() * 105}" width="${rand() * 80}" height="2" fill="${Math.abs(x - 2180) < rand() * 160 ? '#fff3ce' : '#769b8c'}" opacity="${rand() * 0.35}"/>`
}
ridge(
  [
    [0, 560],
    [1020, 501],
    [1360, 484],
    [1690, 531],
    [2120, 642],
    [2380, 542],
    [2520, 495],
    [2700, 421],
    [3000, 350],
  ],
  '#2b594e',
  20,
  52,
)
ridge(
  [
    [0, 630],
    [1670, 685],
    [2130, 740],
    [2430, 613],
    [2670, 526],
    [3000, 416],
  ],
  '#1d443e',
  16,
  116,
)
ridge(
  [
    [0, 790],
    [2510, 780],
    [2800, 583],
    [3000, 542],
  ],
  '#163a34',
  14,
  264,
)
svg += '<rect width="3000" height="600" fill="url(#wash)"/>'
for (const [x, y, s, a] of [
  [1630, 185, 0.84, -9],
  [1705, 122, 1.2, -12],
  [1785, 149, 0.63, 20],
  [1850, 89, 0.85, 5],
  [1735, 208, 0.49, 15],
]) {
  svg += `<path transform="translate(${x} ${y}) rotate(${a}) scale(${s})" fill="#36534a" d="M-26 -8Q-9 -9 0 0Q8 -12 26 -16Q6 -6 2 5L-2 5Q-8 -3 -26 -8Z"/>`
}
const pixels = await sharp(Buffer.from(svg + '</svg>'))
  .removeAlpha()
  .raw()
  .toBuffer()
for (let i = 0; i < pixels.length; i += 3) {
  const n = (rand() + rand() - 1) * 13
  for (let j = 0; j < 3; j++) pixels[i + j] = Math.min(255, Math.max(0, pixels[i + j] + n))
}
await sharp(pixels, { raw: { width, height, channels: 3 } })
  .webp({ quality: 89 })
  .toFile('public/valley.webp')
