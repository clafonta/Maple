// Share images for Library decks: 1200x630 PNGs with the deck's name, written by the build
// (vite.config.ts) to dist/og/<id>.png and named in each deck page's og:image
// (src/lib/libraryPages.ts). Satori lays the card out as SVG with the fonts below, resvg turns
// it into a PNG. Nothing here runs in the app.
//
// Fonts: Inter, the app's; Noto Sans SC for Chinese and Japanese; Noto Sans KR for Korean. Both come
// from Fontsource, split by Unicode range; only the files a deck's name needs are loaded.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import satori from 'satori'

export interface ShareCard {
  name: string
  topic: string
  cardCount: number
}

type Font = { name: string; data: Buffer; weight: 500 | 700; style: 'normal' }

const require = createRequire(import.meta.url)

/** A Fontsource stylesheet's font files and the Unicode ranges each covers. */
function fontFaces(pkg: string, weight: 500 | 700) {
  const css = require.resolve(`${pkg}/${weight}.css`)
  const text = readFileSync(css, 'utf8')
  return [...text.matchAll(/@font-face\s*{([^}]*)}/g)].flatMap(([, block]) => {
    const file = block!.match(/url\(\.\/(files\/[^)]+\.woff)\)/)?.[1]
    const range = block!.match(/unicode-range:\s*([^;]+);/)?.[1]
    if (!file || !range) return []
    const spans: [number, number][] = range.split(',').map((part) => {
      const [a, b] = part.trim().replace('U+', '').split('-')
      if (a!.includes('?'))
        return [parseInt(a!.replace(/\?/g, '0'), 16), parseInt(a!.replace(/\?/g, 'F'), 16)] as [
          number,
          number,
        ]
      return [parseInt(a!, 16), parseInt((b ?? a)!, 16)] as [number, number]
    })
    return [{ path: join(dirname(css), file), spans, weight }]
  })
}

const FACES = [
  {
    name: 'Inter',
    faces: [...fontFaces('@fontsource/inter', 500), ...fontFaces('@fontsource/inter', 700)],
  },
  { name: 'Noto Sans SC', faces: fontFaces('@fontsource/noto-sans-sc', 700) },
  { name: 'Noto Sans KR', faces: fontFaces('@fontsource/noto-sans-kr', 700) },
]
const loaded = new Map<string, Buffer>()

/**
 * The font files that cover the text's characters (Inter first, so Latin looks like the app).
 * Satori uses one file per family name, so each file of Noto's gets its own name; the second
 * value lists the families in order, for font-family.
 */
function fontsFor(text: string): [Font[], string] {
  const codes = [...new Set([...text].map((c) => c.codePointAt(0)!))]
  const fonts: Font[] = []
  const families: string[] = []
  for (const { name, faces } of FACES)
    faces.forEach((face, i) => {
      if (!codes.some((c) => face.spans.some(([a, b]) => c >= a! && c <= b!))) return
      if (!loaded.has(face.path)) loaded.set(face.path, readFileSync(face.path))
      const family = name === 'Inter' ? name : `${name} ${i}`
      fonts.push({
        name: family,
        data: loaded.get(face.path)!,
        weight: face.weight,
        style: 'normal',
      })
      if (!families.includes(family)) families.push(family)
    })
  return [fonts, families.map((f) => `'${f}'`).join(', ')]
}

const ICON = `data:image/svg+xml;base64,${readFileSync(
  new URL('../public/brand/maple-icon.svg', import.meta.url),
).toString('base64')}`

/** Smaller type for longer names, so most fit in three lines. */
function nameSize(name: string): number {
  const width = [...name].reduce((w, c) => w + (c.codePointAt(0)! > 0x2e80 ? 2 : 1), 0)
  if (width <= 18) return 92
  if (width <= 32) return 76
  if (width <= 56) return 62
  return 52
}

type Node = { type: string; props: Record<string, unknown> }
const el = (
  type: string,
  style: Record<string, unknown>,
  children?: unknown,
  extra = {},
): Node => ({
  type,
  props: { style, children, ...extra },
})

export async function shareImage(card: ShareCard): Promise<Buffer> {
  const count = `${card.cardCount} ${card.cardCount === 1 ? 'card' : 'cards'} · ${card.topic}`
  const [fonts, fontFamily] = fontsFor(
    `Maple Library ${card.name} ${count} getmaple.cards Add it free`,
  )
  const tree = el(
    'div',
    {
      width: 1200,
      height: 630,
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      paddingTop: 64,
      paddingBottom: 56,
      paddingLeft: 80,
      paddingRight: 80,
      background: 'linear-gradient(135deg, #fffdf3 0%, #fff8d9 55%, #ffefae 100%)',
      fontFamily,
      color: '#2b1e05',
    },
    [
      el('div', { display: 'flex', alignItems: 'center', gap: 20 }, [
        el('img', { width: 84, height: 84 }, undefined, { src: ICON, width: 84, height: 84 }),
        el('div', { fontSize: 38, fontWeight: 700, color: '#a8750a' }, 'Maple Library'),
      ]),
      el('div', { display: 'flex', flexDirection: 'column', gap: 24 }, [
        el(
          'div',
          {
            fontSize: nameSize(card.name),
            fontWeight: 700,
            lineHeight: 1.1,
            letterSpacing: '-0.02em',
            lineClamp: 3,
            maxWidth: 1040,
          },
          card.name,
        ),
        el('div', { fontSize: 36, fontWeight: 500, color: '#57534e' }, count),
      ]),
      el('div', { display: 'flex', justifyContent: 'space-between', alignItems: 'center' }, [
        el('div', { fontSize: 28, fontWeight: 500, color: '#a8750a' }, 'getmaple.cards'),
        el(
          'div',
          {
            fontSize: 28,
            fontWeight: 700,
            color: '#2b1e05',
            background: '#fdd34a',
            padding: '12px 28px',
            borderRadius: 18,
          },
          'Add it free',
        ),
      ]),
    ],
  )
  const svg = await satori(tree as never, { width: 1200, height: 630, fonts })
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng()
}
