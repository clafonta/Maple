import { describe, expect, it } from 'vitest'
import { fitSize, hasTransparency } from '../images'

describe('fitSize', () => {
  it('keeps small images as they are', () => {
    expect(fitSize(640, 480)).toEqual({ width: 640, height: 480 })
  })
  it('shrinks the longer side to the limit, keeping the shape', () => {
    expect(fitSize(4000, 3000)).toEqual({ width: 1024, height: 768 })
    expect(fitSize(1000, 5000)).toEqual({ width: 205, height: 1024 })
  })
})

describe('hasTransparency', () => {
  it('spots see-through pixels', () => {
    expect(hasTransparency(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]))).toBe(false)
    expect(hasTransparency(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 0]))).toBe(true)
  })
})
