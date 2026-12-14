import { describe, expect, it } from 'vitest'
import {
  acceptedAnswers,
  checkAnswer,
  diffAnswer,
  levenshtein,
  normalize,
  typedRating,
} from '../answer'

it('normalize ignores case, spacing and surrounding punctuation', () => {
  expect(normalize('  To   Speak! ')).toBe('to speak')
  expect(normalize('¿Qué?')).toBe('qué')
})

it('acceptedAnswers splits listed answers and drops notes in parentheses', () => {
  expect(acceptedAnswers('to say; to tell')).toEqual(['to say; to tell', 'to say', 'to tell'])
  expect(acceptedAnswers('to be able to (can)\nPreterite: pude')).toContain('to be able to')
  expect(acceptedAnswers('big, large')).toContain('large')
  expect(acceptedAnswers('1,000')).toEqual(['1,000']) // a comma without a space doesn't split
})

describe('checkAnswer', () => {
  it.each([
    ['to have', 'to have', 'correct'],
    ['To Have.', 'to have', 'correct'],
    ['to tell', 'to say; to tell', 'correct'],
    ['to be able to', 'to be able to (can)', 'correct'],
    ['cafe', 'café', 'close'],
    ['to hvae', 'to have', 'close'],
    ['ir', 'id', 'wrong'], // no typos allowed in very short answers
    ['to eat', 'to have', 'wrong'],
    ['', 'to have', 'wrong'],
  ])('%j vs %j is %s', (typed, answer, verdict) => {
    expect(checkAnswer(typed, answer).verdict).toBe(verdict)
  })
  it('compares with the closest accepted answer', () => {
    expect(checkAnswer('to tel', 'to say; to tell').target).toBe('to tell')
  })
})

it('typedRating', () => {
  expect(typedRating('wrong', 1000)).toBe(1)
  expect(typedRating('close', 1000)).toBe(2)
  expect(typedRating('correct', 20_000)).toBe(3)
  expect(typedRating('correct', 4000)).toBe(4)
})

it('levenshtein', () => {
  expect(levenshtein('kitten', 'sitting')).toBe(3)
  expect(levenshtein('', 'abc')).toBe(3)
  expect(levenshtein('hvae', 'have')).toBe(1)
})

it('diffAnswer marks extra and missing characters', () => {
  expect(diffAnswer('to hve', 'to have')).toEqual([
    { text: 'to h', kind: 'same' },
    { text: 'a', kind: 'missing' },
    { text: 've', kind: 'same' },
  ])
  expect(diffAnswer('cats', 'cat')).toEqual([
    { text: 'cat', kind: 'same' },
    { text: 's', kind: 'extra' },
  ])
})
