// Image occlusion from Anki: a picture with some regions hidden ("which bone is this?"). Maple
// has no occlusion cards, so an import draws the masks onto the picture, in the browser: the
// front shows the picture with the asked region covered, the back with it outlined.
//
// - Image Occlusion Enhanced (an add-on): each note has the picture and two SVG masks the
//   size of the picture, Question Mask and Answer Mask, drawn over it as they are.
// - Anki's built-in Image Occlusion (Anki 23.10+): a cloze note whose Occlusion field lists
//   shapes, like {{c2::image-occlusion:rect:left=.33:top=.68:width=.15:height=.04:oi=1}},
//   in fractions of the picture's size (older versions: pixels). Each cloze number is a card.
import { decodeImage } from './images'

export interface Shape {
  cloze: number
  kind: 'rect' | 'ellipse' | 'polygon'
  left: number
  top: number
  width: number
  height: number
  /** Polygon corners, in the same units as left and top. */
  points: [number, number][]
  /** Hide this shape on the other cards too ("hide all, guess one"). */
  occludeInactive: boolean
}

const OCCLUSION = /\{\{c(\d+)::image-occlusion:(\w+):([^}]*?)\}\}/g

/** The shapes in an Occlusion field. Shapes it can't draw (text) are left out. */
export function parseOcclusions(field: string): Shape[] {
  const shapes: Shape[] = []
  for (const m of field.matchAll(OCCLUSION)) {
    const props: Record<string, string> = {}
    for (const kv of m[3]!.split(':')) {
      const at = kv.indexOf('=')
      if (at > 0) props[kv.slice(0, at)] = kv.slice(at + 1)
    }
    const num = (k: string) => Number(props[k] ?? 0) || 0
    const base = { cloze: Number(m[1]), occludeInactive: props.oi === '1', points: [] }
    if (m[2] === 'rect')
      shapes.push({
        ...base,
        kind: 'rect',
        left: num('left'),
        top: num('top'),
        width: num('width'),
        height: num('height'),
      })
    else if (m[2] === 'ellipse')
      shapes.push({
        ...base,
        kind: 'ellipse',
        left: num('left'),
        top: num('top'),
        width: 2 * num('rx'),
        height: 2 * num('ry'),
      })
    else if (m[2] === 'polygon') {
      const points = (props.points ?? '')
        .trim()
        .split(/\s+/)
        .map((p) => p.split(',').map(Number) as [number, number])
        .filter((p) => p.length === 2 && p.every(Number.isFinite))
      if (points.length >= 3)
        shapes.push({ ...base, kind: 'polygon', left: 0, top: 0, width: 0, height: 0, points })
    }
  }
  return shapes
}

/** The card numbers in a list of shapes, in order. */
export function occlusionNumbers(shapes: Shape[]): number[] {
  return [...new Set(shapes.map((s) => s.cloze))].sort((a, b) => a - b)
}

const MAX_SIDE = 2048

async function canvasWith(base: Blob) {
  const img = await decodeImage(base)
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.width * scale))
  canvas.height = Math.max(1, Math.round(img.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height)
  img.close()
  return { canvas, ctx, original: { width: img.width, height: img.height } }
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'),
  )
}

/** The picture with an SVG mask (the picture's size) drawn over it. */
export async function overlaySvg(base: Blob, mask: Blob): Promise<Blob> {
  const { canvas, ctx } = await canvasWith(base)
  const svg = await decodeImage(new Blob([mask], { type: 'image/svg+xml' }))
  ctx.drawImage(svg.source, 0, 0, canvas.width, canvas.height)
  svg.close()
  return toPng(canvas)
}

/** The picture for card `active`: its shapes covered (question) or outlined (answer). */
export async function drawOcclusion(
  base: Blob,
  shapes: Shape[],
  active: number,
  side: 'question' | 'answer',
): Promise<Blob> {
  const { canvas, ctx, original } = await canvasWith(base)
  // Fractions of the picture (Anki 23.10+), or pixels of the original picture (older).
  const fractional = shapes.every((s) =>
    [s.left, s.top, s.width, s.height, ...s.points.flat()].every((v) => v <= 1),
  )
  const sx = fractional ? canvas.width : canvas.width / original.width
  const sy = fractional ? canvas.height : canvas.height / original.height
  ctx.lineWidth = Math.max(2, Math.round(canvas.width / 300))
  for (const s of shapes) {
    const isActive = s.cloze === active
    if (!isActive && !s.occludeInactive) continue
    ctx.beginPath()
    if (s.kind === 'rect') ctx.rect(s.left * sx, s.top * sy, s.width * sx, s.height * sy)
    else if (s.kind === 'ellipse')
      ctx.ellipse(
        (s.left + s.width / 2) * sx,
        (s.top + s.height / 2) * sy,
        (s.width / 2) * sx,
        (s.height / 2) * sy,
        0,
        0,
        2 * Math.PI,
      )
    else {
      s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * sx, y * sy) : ctx.moveTo(x * sx, y * sy)))
      ctx.closePath()
    }
    if (isActive && side === 'answer') {
      ctx.strokeStyle = '#e11d48'
      ctx.stroke()
    } else {
      ctx.fillStyle = isActive ? '#ff8e8e' : '#ffeba2'
      ctx.fill()
      ctx.strokeStyle = '#2d2d2d'
      ctx.stroke()
    }
  }
  return toPng(canvas)
}
