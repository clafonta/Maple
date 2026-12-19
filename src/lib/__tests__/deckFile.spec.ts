import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import type { Deck, Note } from '../api'
import { buildDeckFile, cardsFor, deckFileName, freeName, readDeckFile, usable } from '../deckFile'

const deck = (name: string): Deck =>
  ({ id: name, name, description: 'about ' + name, cardCount: 0 }) as unknown as Deck
const note = (over: Partial<Note>): Note => ({
  id: 'n',
  deckId: 'd',
  style: 'basic',
  fields: { front: 'a', back: 'b' },
  images: {},
  tags: [],
  cards: [],
  createdAt: '',
  updatedAt: '',
  ...over,
})
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())

describe('deck files', () => {
  it('round-trips decks, cards and images, oldest card first', async () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' })
    const file = await buildDeckFile(
      [
        {
          deck: deck('Flags'),
          notes: [
            note({ fields: { front: 'second', back: 'x' }, tags: ['t'] }),
            note({
              style: 'basic_reversed',
              fields: { front: '', back: 'France', frontImage: 'f'.repeat(32) },
              images: { front: 'https://img/france' },
            }),
          ],
        },
        { deck: deck('Empty'), notes: [] },
      ],
      async () => png,
    )
    const decks = readDeckFile(await bytes(file))
    expect(decks.map((d) => [d.name, d.description, d.notes.length])).toEqual([
      ['Flags', 'about Flags', 2],
      ['Empty', 'about Empty', 0],
    ])
    const [first, second] = decks[0]!.notes
    expect(first).toMatchObject({ style: 'basic_reversed', front: '', back: 'France' })
    expect((first!.frontImage as Blob).type).toBe('image/png')
    expect(await bytes(first!.frontImage as Blob)).toEqual(await bytes(png))
    expect(second).toMatchObject({ front: 'second', tags: ['t'], frontImage: undefined })
  })

  it('refuses files that are not deck files', () => {
    expect(() => readDeckFile(strToU8('hello'))).toThrow(/isn't a Maple deck file/)
    expect(() => readDeckFile(zipSync({ 'other.txt': strToU8('x') }))).toThrow(/isn't a Maple/)
    expect(() => readDeckFile(zipSync({ 'maple.json': strToU8('{bad') }))).toThrow(/damaged/)
    const newer = JSON.stringify({ format: 'maple-deck-file', version: 99, decks: [] })
    expect(() => readDeckFile(zipSync({ 'maple.json': strToU8(newer) }))).toThrow(/newer Maple/)
  })

  it('skips cards it cannot read and ignores unknown files', () => {
    const doc = {
      format: 'maple-deck-file',
      version: 1,
      decks: [
        {
          name: 'D',
          notes: [
            { style: 'basic', front: 'ok', back: '', frontImage: '../../etc/passwd' },
            { style: 'weird', front: 'x', back: 'y' },
            { style: 'basic', front: 5, back: 'y' },
          ],
        },
      ],
    }
    const decks = readDeckFile(
      zipSync({ 'maple.json': strToU8(JSON.stringify(doc)), 'evil.js': strToU8('x') }),
    )
    expect(decks[0]!.notes).toEqual([
      {
        style: 'basic',
        front: 'ok',
        back: '',
        tags: [],
        frontImage: undefined,
        backImage: undefined,
      },
    ])
  })

  it('names files and finds free deck names', () => {
    expect(deckFileName('Spanish.csv')).toBe('Spanish.maple.zip')
    expect(freeName('Verbs', ['Nouns'])).toBe('Verbs')
    expect(freeName('Verbs', ['verbs', 'Verbs (2)'])).toBe('Verbs (3)')
    expect(freeName('x'.repeat(100), ['x'.repeat(100)])).toHaveLength(100)
  })

  it('knows which cards can be saved', () => {
    expect(usable({ style: 'basic', front: '', back: 'b' })).toBe(false)
    expect(usable({ style: 'basic', front: '', back: 'b', frontImage: {} })).toBe(true)
    expect(usable({ style: 'basic_reversed', front: 'a', back: ' ' })).toBe(false)
    expect(usable({ style: 'cloze', front: 'no deletion', back: '' })).toBe(false)
    expect(usable({ style: 'cloze', front: '{{c1::yes}}', back: '' })).toBe(true)
    expect(usable({ style: 'cloze', front: '{{c0::no}}', back: '' })).toBe(false)
  })
})

describe('cardsFor', () => {
  it('counts the cards a note makes', () => {
    expect(cardsFor({ style: 'basic', front: 'a' })).toBe(1)
    expect(cardsFor({ style: 'basic_reversed', front: 'a' })).toBe(2)
    expect(cardsFor({ style: 'cloze', front: '{{c1::a}} {{c2::b}} {{c1::c}}' })).toBe(2)
  })
})
