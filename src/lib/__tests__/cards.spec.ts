import { describe, expect, it } from 'vitest'
import {
  cardFaces,
  choiceRating,
  clozeAnswer,
  clozeNumbers,
  clozeParts,
  clozePlain,
  intervalLabel,
  nextClozeNumber,
  noteTemplates,
  parseTags,
} from '../cards'

const fields = { front: 'hablar', back: 'to speak' }

describe('cardFaces', () => {
  it('asks with the front on card 0 and the back on the reversed card', () => {
    expect(cardFaces(fields, 0, 'basic')).toMatchObject({
      question: [{ text: 'hablar' }],
      answer: [{ text: 'to speak' }],
      answerText: 'to speak',
      cloze: false,
    })
    expect(cardFaces(fields, 1, 'basic_reversed').answerText).toBe('hablar')
  })
  it('hides one cloze number per card', () => {
    const text = '{{c1::Paris}} is in {{c2::France::country}}'
    expect(cardFaces({ front: text, back: 'Geo' }, 1, 'cloze')).toEqual({
      question: [{ text: 'Paris' }, { text: ' is in ' }, { text: '[country]', mark: 'blank' }],
      answer: [{ text: 'Paris' }, { text: ' is in ' }, { text: 'France', mark: 'reveal' }],
      cloze: true,
      extra: 'Geo',
      answerText: 'France',
    })
  })
})

describe('cloze', () => {
  const text = 'The {{c2::cell}} has {{c1::mitochondria}} and {{c1::ribosomes::organelle}}.'
  it('finds numbers and answers', () => {
    expect(clozeNumbers(text)).toEqual([1, 2])
    expect(clozeAnswer(text, 1)).toBe('mitochondria, ribosomes')
    expect(clozePlain(text)).toBe('The cell has mitochondria and ribosomes.')
    expect(nextClozeNumber(text)).toBe(3)
    expect(nextClozeNumber('nothing')).toBe(1)
  })
  it('blanks with [...] or the hint', () => {
    expect(
      clozeParts(text, 1, 'question')
        .map((p) => p.text)
        .join(''),
    ).toBe('The cell has [...] and [organelle].')
  })
})

it('noteTemplates follows the style', () => {
  expect(noteTemplates('basic', '')).toEqual([0])
  expect(noteTemplates('basic_reversed', '')).toEqual([0, 1])
  expect(noteTemplates('cloze', '{{c1::a}} {{c3::b}}')).toEqual([0, 2])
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
