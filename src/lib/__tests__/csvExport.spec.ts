import { describe, expect, it } from 'vitest'
import type { Note } from '../api'
import { ankiDeckName, buildCsv, csvCell, fileName, styleForNotetype } from '../csvExport'
import { defaultRoles, mapRows, parseCsv, readAnkiHeaders } from '../csv'

const note = (over: Partial<Note>): Note => ({
  id: 'a'.repeat(32),
  deckId: 'd',
  style: 'basic',
  fields: { front: 'hablar', back: 'to speak' },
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

it('ankiDeckName joins with :: and keeps names from adding levels', () => {
  expect(ankiDeckName('Spanish', 'Verbs')).toBe('Spanish::Verbs')
  expect(ankiDeckName('A::B', 'C')).toBe('A:B::C')
})

it('styleForNotetype', () => {
  expect(styleForNotetype('Basic')).toBe('basic')
  expect(styleForNotetype('Basic (and reversed card)')).toBe('basic_reversed')
  expect(styleForNotetype('Basic (optional reversed card)')).toBe('basic_reversed')
  expect(styleForNotetype('Cloze')).toBe('cloze')
  expect(styleForNotetype('Image Occlusion')).toBeUndefined()
})

it('fileName strips characters file systems refuse', () => {
  expect(fileName('Spanish: verbs/irregular?')).toBe('Spanish verbs irregular.csv')
  expect(fileName('***')).toBe('mochi-cards.csv')
})

describe('buildCsv', () => {
  const decks = [
    {
      ankiName: 'Spanish::Verbs',
      notes: [
        note({ tags: ['verbs', 'ar'], fields: { front: 'hablar', back: 'to speak, talk' } }),
        note({
          id: 'b'.repeat(32),
          guid: 'Xy#1',
          style: 'cloze',
          fields: { front: '{{c1::Paris}} is\nlovely', back: '' },
        }),
      ],
    },
  ]

  it('writes Anki header lines and one row per note', () => {
    expect(buildCsv(decks, { ankiHeaders: true, spreadsheetSafe: false })).toBe(
      [
        '#separator:Comma',
        '#html:false',
        '#columns:GUID,Note type,Deck,Tags,Front,Back',
        '#guid column:1',
        '#notetype column:2',
        '#deck column:3',
        '#tags column:4',
        `${'a'.repeat(32)},Basic,Spanish::Verbs,verbs ar,hablar,"to speak, talk"`,
        'Xy#1,Cloze,Spanish::Verbs,,"{{c1::Paris}} is\nlovely",',
        '',
      ].join('\r\n'),
    )
  })

  it('writes a column-name row instead when headers are off', () => {
    const csv = buildCsv(decks, { ankiHeaders: false, spreadsheetSafe: false })
    expect(csv.split('\r\n')[0]).toBe('GUID,Note type,Deck,Tags,Front,Back')
  })

  it('reads back through the importer unchanged', () => {
    const csv = buildCsv(decks, { ankiHeaders: true, spreadsheetSafe: false })
    const { headers, body, headerLines } = readAnkiHeaders(csv)
    const { rows } = parseCsv(body, ',', headerLines + 1)
    const roles = defaultRoles(6, headers, headers.columns)
    expect(roles).toEqual(['guid', 'notetype', 'ignore', 'tags', 'front', 'back'])
    expect(mapRows(rows, roles, { html: false })).toEqual([
      {
        line: 8,
        guid: 'a'.repeat(32),
        notetype: 'Basic',
        front: 'hablar',
        back: 'to speak, talk',
        tags: ['verbs', 'ar'],
      },
      {
        line: 9,
        guid: 'Xy#1',
        notetype: 'Cloze',
        front: '{{c1::Paris}} is\nlovely',
        back: '',
        tags: [],
      },
    ])
  })
})
