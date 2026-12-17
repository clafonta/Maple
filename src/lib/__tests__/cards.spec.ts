import { describe, expect, it } from 'vitest'
import {
  cardFaces,
  clozeAnswer,
  clozeNumbers,
  clozeParts,
  clozePlain,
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

describe('cardFaces with images', () => {
  const images = { front: 'https://img/flag', back: 'https://img/map' }
  it('puts the front image with the question and the back image with the answer', () => {
    const f = cardFaces({ front: '', back: 'France' }, 0, 'basic', images)
    expect([f.questionImage, f.answerImage]).toEqual([images.front, images.back])
    expect(f.answerText).toBe('France')
  })
  it('swaps them on the reverse card', () => {
    const f = cardFaces({ front: '', back: 'France' }, 1, 'basic_reversed', images)
    expect([f.questionImage, f.answerImage]).toEqual([images.back, images.front])
    // The reverse asks with "France" and the answer is only an image: nothing to type or pick.
    expect(f.answerText).toBe('')
  })
  it('works without images', () => {
    const f = cardFaces({ front: 'a', back: 'b' }, 0, 'basic')
    expect([f.questionImage, f.answerImage]).toEqual([undefined, undefined])
  })
})
