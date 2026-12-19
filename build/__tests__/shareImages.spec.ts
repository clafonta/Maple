// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { shareImage } from '../shareImages'

/** A PNG's width and height, from its IHDR chunk. */
const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)]

describe('share images', () => {
  it('draw a 1200x630 PNG for a deck, whatever its script', async () => {
    for (const name of ['Capitals of Europe', 'Level Chinese-Level L 词汇', 'ひらがな と 한국어']) {
      const png = await shareImage({ name, topic: 'Languages', cardCount: 40 })
      expect(png.subarray(1, 4).toString()).toBe('PNG')
      expect(size(png)).toEqual([1200, 630])
    }
  })
})
