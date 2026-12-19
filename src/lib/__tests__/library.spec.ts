import { describe, expect, it } from 'vitest'
import { deckNameIn, LIBRARY, searchLibrary, suggestedWorkspace, TOPICS } from '../library'

describe('the Library', () => {
  it('has valid decks: unique ids, a known topic, distinct non-empty cards', () => {
    expect(new Set(LIBRARY.map((d) => d.id)).size).toBe(LIBRARY.length)
    for (const d of LIBRARY) {
      expect(TOPICS).toContain(d.topic)
      expect(d.cards.length).toBeGreaterThan(0)
      expect(d.cards.every(([f, b]) => f.trim() && b.trim())).toBe(true)
      expect(new Set(d.cards.map(([f]) => f)).size).toBe(d.cards.length)
    }
  })

  it('includes the starter decks', () => {
    const names = LIBRARY.map((d) => d.name)
    expect(names).toContain('English to Japanese: Simple')
    expect(names).toContain('Organic Chemistry: Lecture 1')
  })

  it('searches names, topics and cards, accents and readings aside', () => {
    expect(searchLibrary('capitals').map((m) => m.deck.id)).toContain('us-state-capitals')
    expect(searchLibrary('geography').every((m) => m.deck.topic === 'Geography')).toBe(true)
    const bogota = searchLibrary('bogota')
    expect(bogota.map((m) => m.deck.id)).toEqual(['capitals-of-the-americas'])
    expect(bogota[0]!.card).toEqual(['Capital of Colombia', 'Bogotá'])
    expect(searchLibrary('食べる').map((m) => m.deck.id)).toContain('english-to-japanese-simple')
    expect(searchLibrary('zzzz')).toEqual([])
    expect(searchLibrary('', 'Math').every((m) => m.deck.topic === 'Math')).toBe(true)
  })
})

describe('adding a Library deck', () => {
  const deck = (id: string) => LIBRARY.find((d) => d.id === id)!

  it('suggests the workspace it belongs in', () => {
    expect(suggestedWorkspace(deck('english-to-french-essentials'))).toBe('English to French')
    expect(suggestedWorkspace(deck('english-to-japanese-simple'))).toBe('English to Japanese')
    expect(suggestedWorkspace(deck('organic-chemistry-lecture-1'))).toBe('Organic Chemistry')
    expect(suggestedWorkspace(deck('periodic-table-first-20'))).toBe('Science')
    expect(suggestedWorkspace(deck('us-state-capitals'))).toBe('Geography')
  })

  it('drops the workspace name from the deck name there', () => {
    const fr = deck('english-to-french-essentials')
    expect(deckNameIn(fr, 'English to French')).toBe('Essentials')
    expect(deckNameIn(fr, 'Languages')).toBe('English to French: Essentials')
  })
})
