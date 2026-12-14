import { describe, expect, it } from 'vitest'
import { cardCount, cardFaces, choiceRating, intervalLabel, parseTags } from '../cards'

const fields = { front: 'hablar', back: 'to speak' }

describe('cardFaces', () => {
  it('asks with the front on card 0 and the back on the reversed card', () => {
    expect(cardFaces(fields, 0)).toEqual({ question: 'hablar', answer: 'to speak' })
    expect(cardFaces(fields, 1)).toEqual({ question: 'to speak', answer: 'hablar' })
  })
})

it('cardCount follows the style', () => {
  expect(cardCount('basic')).toBe(1)
  expect(cardCount('basic_reversed')).toBe(2)
})

it('parseTags splits on whitespace and drops duplicates ignoring case', () => {
  expect(parseTags('  verbs  food Verbs\nirregular ')).toEqual(['verbs', 'food', 'irregular'])
  expect(parseTags('')).toEqual([])
})

describe('intervalLabel', () => {
  const t0 = '2026-12-14T17:00:00Z'
  const at = (minutes: number) => new Date(Date.parse(t0) + minutes * 60_000).toISOString()
  it.each([
    [0.5, '<1m'],
    [1, '1m'],
    [10, '10m'],
    [180, '3h'],
    [60 * 24 * 4, '4d'],
    [60 * 24 * 61, '2mo'],
    [60 * 24 * 548, '1.5y'],
  ])('%s minutes -> %s', (minutes, label) => {
    expect(intervalLabel(t0, at(minutes))).toBe(label)
  })
})

it('choiceRating: wrong is Again, right is Good, quick and right is Easy', () => {
  expect(choiceRating(false, 1000)).toBe(1)
  expect(choiceRating(true, 12_000)).toBe(3)
  expect(choiceRating(true, 3000)).toBe(4)
})
