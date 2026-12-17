// Getting a picture ready to upload, in the browser: decode it, shrink it so its longer side
// is at most MAX_SIDE pixels, and encode it as PNG when it has see-through parts (a country
// shape) and JPEG otherwise (photos). The API's image check reads only these two formats.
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

/** Whether any pixel is at all see-through (RGBA bytes). */
export function hasTransparency(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! < 255) return true
  return false
}

/** Decode an image with an <img> (for SVG, which createImageBitmap may not take). */
export async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** An image ready to draw, and its size. SVG without a size is drawn 1024 wide. */
export async function decodeImage(
  blob: Blob,
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bitmap = await createImageBitmap(blob)
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    }
  } catch {
    try {
      const img = await loadImage(blob)
      const width = img.naturalWidth || MAX_SIDE
      const height = img.naturalHeight || Math.round((width * 3) / 4)
      return { source: img, width, height, close: () => {} }
    } catch {
      throw new ImageError("That image couldn't be opened. Try a JPEG, PNG or WebP.")
    }
  }
}

export async function prepareImage(file: File): Promise<{ blob: Blob; type: ImageType }> {
  if (!file.type.startsWith('image/')) throw new ImageError('Choose an image file.')
  if (file.size > MAX_INPUT) throw new ImageError('That image is too big. Try one under 25 MB.')
  const bitmap = await decodeImage(file)
  const { width, height } = fitSize(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new ImageError("That image couldn't be opened.")
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap.source, 0, 0, width, height)
  bitmap.close()

  if (hasTransparency(ctx.getImageData(0, 0, width, height).data)) {
    const png = await toBlob(canvas, 'image/png')
    if (png && png.size <= MAX_BYTES) return { blob: png, type: 'image/png' }
  } else {
    for (const quality of [0.85, 0.7]) {
      const jpeg = await toBlob(canvas, 'image/jpeg', quality)
      if (jpeg && jpeg.size <= MAX_BYTES) return { blob: jpeg, type: 'image/jpeg' }
    }
  }
  throw new ImageError('That image is too detailed to upload. Try a smaller one.')
}
