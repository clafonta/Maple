import { describe, expect, it } from 'vitest'
import { acceptedAnswers, checkAnswer, diffAnswer, levenshtein, normalize } from '../answer'

it('normalize ignores case, spacing and surrounding punctuation', () => {
  expect(normalize('  To   Speak! ')).toBe('to speak')
  expect(normalize('¿Qué?')).toBe('qué')
})

it('normalize ignores ellipses, and spaces between Chinese or Japanese characters', () => {
  expect(normalize('不仅...还...')).toBe('不仅还')
  expect(normalize('不仅…还…')).toBe('不仅还')
  expect(normalize('不仅 还')).toBe('不仅还')
  expect(normalize('not only... but also...')).toBe('not only but also')
  expect(normalize('not only...but also')).toBe('not only but also')
  expect(normalize('3.5 U.S.')).toBe('3.5 u.s') // single dots stay
  expect(normalize('你好 world')).toBe('你好 world')
})

it.each([
  ['不仅还', '不仅...还... (bùjǐn hái)'],
  ['不仅...还...', '不仅...还... (bùjǐn hái)'],
  ['不仅……还……', '不仅...还... (bùjǐn hái)'],
  ['bùjǐn hái', '不仅...还... (bùjǐn hái)'],
  ['first then', 'first... then...'],
])('pattern answers: %s matches %s', (typed, answer) => {
  expect(checkAnswer(typed, answer).verdict).toBe('correct')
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

describe('Chinese and Japanese', () => {
  it('ignores full-width letters and Japanese punctuation', () => {
    expect(checkAnswer('ｎｅｋｏ', 'neko').verdict).toBe('correct')
    expect(checkAnswer('はい', '「はい。」').verdict).toBe('correct')
    expect(checkAnswer('ﾈｺ', 'ネコ').verdict).toBe('correct') // half-width katakana
  })

  it('takes the kanji or the reading of furigana', () => {
    expect(checkAnswer('食べる', '食[た]べる').verdict).toBe('correct')
    expect(checkAnswer('たべる', '食[た]べる').verdict).toBe('correct')
    expect(checkAnswer('にほんご', ' 日本語[にほんご]').verdict).toBe('correct')
  })

  it('takes the romanization in brackets', () => {
    expect(checkAnswer('nǐ hǎo', '你好 (nǐ hǎo)').verdict).toBe('correct')
    expect(checkAnswer('ni hao', '你好 (nǐ hǎo)').verdict).toBe('close')
    expect(checkAnswer('你好', '你好 (nǐ hǎo)').verdict).toBe('correct')
    // Notes in brackets after English still don't count alone
    expect(checkAnswer('formal', 'usted (formal)').verdict).toBe('wrong')
  })

  it('counts a different character as wrong, not a typo', () => {
    expect(checkAnswer('か', 'が').verdict).toBe('wrong')
    expect(checkAnswer('猫が好き', '犬が好き').verdict).toBe('wrong')
    expect(checkAnswer('我爱你', '我爱您').verdict).toBe('wrong')
  })
})

describe('punctuation and formulas', () => {
  it('match curly and straight quotes, and ignore spaces around =', () => {
    expect(checkAnswer("Newton's first law", 'Newton’s first law').verdict).toBe('correct')
    expect(checkAnswer('Broca’s area', "Broca's area").verdict).toBe('correct')
    expect(checkAnswer('E=mc2', 'E = mc²').verdict).toBe('correct')
    expect(checkAnswer('f = ma', 'F = ma').verdict).toBe('correct')
  })

  it('make a leading "the" optional', () => {
    expect(checkAnswer('Pacific Ocean', 'The Pacific Ocean').verdict).toBe('correct')
    expect(checkAnswer('the Sahara', 'Sahara').verdict).toBe('correct')
    expect(checkAnswer('Nile', 'The Nile (the Amazon is close)').verdict).toBe('correct')
    expect(checkAnswer('theater', 'The theater').verdict).toBe('correct')
    expect(checkAnswer('Atlantic', 'The Pacific Ocean').verdict).toBe('wrong')
  })

  it('take a slash between words as alternatives, but not in a fraction or a unit', () => {
    expect(checkAnswer('glia', 'Glial cells / glia').verdict).toBe('correct')
    expect(checkAnswer('large', 'big/large').verdict).toBe('correct')
    expect(checkAnswer('to tell', 'to say/to tell').verdict).toBe('correct')
    expect(checkAnswer('3/5', '3/5').verdict).toBe('correct')
    expect(checkAnswer('3', '3/5').verdict).toBe('wrong')
    expect(checkAnswer('x', '1/x').verdict).toBe('wrong')
    expect(checkAnswer('s', '343 m/s (about)').verdict).toBe('wrong')
    expect(checkAnswer('343 m/s', '343 m/s (about)').verdict).toBe('correct')
  })
})
