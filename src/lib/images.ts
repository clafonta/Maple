// Getting a picture ready to upload, in the browser: decode it, shrink it so its longer side
// is at most MAX_SIDE pixels, and encode it as WebP (keeps transparency, small files). Browsers
// that can't write WebP get PNG, or JPEG when a PNG would be too big.
import type { ImageType } from './api'

export const MAX_SIDE = 1024
/** The API takes up to 2 MB; leave room. */
export const MAX_BYTES = 1_900_000
/** Refuse anything bigger than this before even decoding it. */
export const MAX_INPUT = 25_000_000

export class ImageError extends Error {}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** The size to draw at: the same shape, the longer side at most `max`. */
export function fitSize(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export async function prepareImage(file: File): Promise<{ blob: Blob; type: ImageType }> {
  if (!file.type.startsWith('image/')) throw new ImageError('Choose an image file.')
  if (file.size > MAX_INPUT) throw new ImageError('That image is too big. Try one under 25 MB.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new ImageError("That image couldn't be opened. Try a JPEG, PNG or WebP.")
  }
  const { width, height } = fitSize(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new ImageError("That image couldn't be opened.")
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const webp = await toBlob(canvas, 'image/webp', 0.85)
  if (webp?.type === 'image/webp' && webp.size <= MAX_BYTES)
    return { blob: webp, type: 'image/webp' }
  const png = await toBlob(canvas, 'image/png')
  if (png && png.size <= MAX_BYTES) return { blob: png, type: 'image/png' }
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.85)
  if (jpeg && jpeg.size <= MAX_BYTES) return { blob: jpeg, type: 'image/jpeg' }
  throw new ImageError('That image is too detailed to upload. Try a smaller one.')
}
