import { describe, expect, it } from 'vitest'
import { fitSize } from '../images'

describe('fitSize', () => {
  it('keeps small images as they are', () => {
    expect(fitSize(640, 480)).toEqual({ width: 640, height: 480 })
  })
  it('shrinks the longer side to the limit, keeping the shape', () => {
    expect(fitSize(4000, 3000)).toEqual({ width: 1024, height: 768 })
    expect(fitSize(1000, 5000)).toEqual({ width: 205, height: 1024 })
  })
})
