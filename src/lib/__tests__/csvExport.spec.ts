import { describe, expect, it } from 'vitest'
import type { Note } from '../api'
import { buildCsv, csvCell, fileName } from '../csvExport'

const note = (over: Partial<Note>): Note => ({
  id: 'a'.repeat(32),
  deckId: 'd',
  style: 'basic',
  fields: { front: 'hablar', back: 'to speak' },
  images: {},
  tags: [],
  cards: [],
  createdAt: '',
  updatedAt: '',
  ...over,
})

describe('csvCell', () => {
  it('quotes only when needed', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a, b')).toBe('"a, b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
    expect(csvCell(' padded')).toBe('" padded"')
  })
  it('defuses formulas only in spreadsheet-safe mode', () => {
    expect(csvCell('=SUM(A1)')).toBe('=SUM(A1)')
    expect(csvCell('=SUM(A1)', true)).toBe("'=SUM(A1)")
    expect(csvCell('-5 degrees', true)).toBe("'-5 degrees")
    expect(csvCell('@home', true)).toBe("'@home")
    expect(csvCell('fine', true)).toBe('fine')
  })
})

it('fileName strips characters file systems refuse', () => {
  expect(fileName('Spanish: verbs/irregular?')).toBe('Spanish verbs irregular.csv')
  expect(fileName('***')).toBe('mochi-cards.csv')
})

describe('buildCsv', () => {
  const decks = [
    {
      name: 'Verbs',
      notes: [
        note({ tags: ['verbs', 'ar'], fields: { front: 'hablar', back: 'to speak, talk' } }),
        note({ style: 'cloze', fields: { front: '{{c1::Madrid}} is the capital', back: '' } }),
      ],
    },
    { name: 'Food', notes: [note({ fields: { front: '=agua', back: 'water' } })] },
  ]

  it('writes a header row, then one row per note: deck, front, back, tags', () => {
    expect(buildCsv(decks, { spreadsheetSafe: false })).toBe(
      [
        'Deck,Front,Back,Tags',
        'Verbs,hablar,"to speak, talk",verbs ar',
        'Verbs,{{c1::Madrid}} is the capital,,',
        'Food,=agua,water,',
        '',
      ].join('\r\n'),
    )
  })

  it('can defuse spreadsheet formulas', () => {
    expect(buildCsv(decks, { spreadsheetSafe: true })).toContain("Food,'=agua,water,")
  })
})
