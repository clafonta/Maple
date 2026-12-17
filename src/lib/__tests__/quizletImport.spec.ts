import { describe, expect, it } from 'vitest'
import { guessSeparators, parseQuizlet } from '../quizletImport'

describe('Quizlet paste', () => {
  it("reads Quizlet's default export (tab, new line)", () => {
    const text = 'hablar\tto speak\r\ncomer\tto eat, to have lunch\n\n'
    expect(guessSeparators(text)).toEqual({ term: '\t', row: '\n' })
    expect(parseQuizlet(text, guessSeparators(text))).toEqual({
      cards: [
        { front: 'hablar', back: 'to speak' },
        { front: 'comer', back: 'to eat, to have lunch' },
      ],
      skipped: 0,
    })
  })

  it('reads comma and semicolon, and custom separators', () => {
    const text = 'uno,one;dos,two'
    expect(guessSeparators(text)).toEqual({ term: ',', row: ';' })
    expect(parseQuizlet(text, guessSeparators(text)).cards).toHaveLength(2)
    const custom = 'France -> Paris ||| Spain -> Madrid'
    expect(parseQuizlet(custom, { term: '->', row: '|||' }).cards).toEqual([
      { front: 'France', back: 'Paris' },
      { front: 'Spain', back: 'Madrid' },
    ])
  })

  it('splits at the first separator and counts rows it cannot read', () => {
    expect(parseQuizlet('a\tb\tc\nno separator\n\tno term', { term: '\t', row: '\n' })).toEqual({
      cards: [{ front: 'a', back: 'b\tc' }],
      skipped: 2,
    })
  })
})
