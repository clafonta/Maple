import { describe, expect, it } from 'vitest'
import type { CardStyle, Note, StudyCard } from '../api'
import { afterPracticeRating, practiceChoices, practiceDeck } from '../practice'

let n = 0
function note(front: string, back = '', style: CardStyle = 'basic'): Note {
  n += 1
  const id = String(n).padStart(32, '0')
  const templates =
    style === 'cloze'
      ? [...new Set([...front.matchAll(/\{\{c(\d+)::/g)].map((m) => Number(m[1]) - 1))]
      : style === 'basic_reversed'
        ? [0, 1]
        : [0]
  return {
    id,
    deckId: 'd',
    style,
    fields: { front, back },
    tags: [],
    cards: templates.map((t) => ({ id: `${id}-${t}`, template: t, status: 'new', due: null })),
    createdAt: '',
    updatedAt: '',
  }
}

// A fixed sequence, so shuffles are repeatable.
function seq() {
  let x = 0.37
  return () => (x = (x * 9301 + 0.49297) % 1)
}

describe('practiceDeck', () => {
  it('has every card once, with the note fields', () => {
    const notes = [
      note('a', '1'),
      note('b', '2', 'basic_reversed'),
      note('{{c1::x}} {{c2::y}}', '', 'cloze'),
    ]
    const deck = practiceDeck(notes, seq())
    expect(deck.map((c) => c.id).sort()).toEqual(
      notes.flatMap((x) => x.cards.map((c) => c.id)).sort(),
    )
    const rev = deck.find((c) => c.id === notes[1]!.cards[1]!.id)!
    expect(rev.fields).toEqual({ front: 'b', back: '2' })
    expect(rev.template).toBe(1)
    expect(rev.intervals).toEqual({})
  })
})

describe('practiceChoices', () => {
  const basics = [
    note('hablar', 'to speak'),
    note('comer', 'to eat'),
    note('vivir', 'to live'),
    note('ir', 'to go'),
  ]

  it('offers the answer and three others of the same kind', () => {
    const c = practiceChoices(basics[0]!, 0, basics, seq())!
    expect(c).toHaveLength(4)
    expect(new Set(c)).toEqual(new Set(['to speak', 'to eat', 'to live', 'to go']))
  })

  it('uses fronts for reverse cards and skips duplicates of the answer', () => {
    const notes = [...basics, note('charlar', 'TO SPEAK')]
    const c = practiceChoices(notes[0]!, 1, notes, seq())!
    expect(c).toContain('hablar')
    expect(c.every((t) => !t.startsWith('to '))).toBe(true)
    expect(
      practiceChoices(notes[0]!, 0, notes, seq())!.filter((t) => t.toLowerCase() === 'to speak'),
    ).toHaveLength(1)
  })

  it('is null without enough different answers', () => {
    expect(practiceChoices(basics[0]!, 0, basics.slice(0, 3))).toBeNull()
  })

  it('draws cloze options from other cloze deletions only', () => {
    const notes = [
      note('{{c1::Paris}} is in France', '', 'cloze'),
      note('{{c1::Rome}} and {{c2::Milan, Italy}}', '', 'cloze'),
      note('{{c1::Berlin}}', '', 'cloze'),
      ...basics,
    ]
    const c = practiceChoices(notes[0]!, 0, notes, seq())!
    expect(new Set(c)).toEqual(new Set(['Paris', 'Rome', 'Milan, Italy', 'Berlin']))
  })
})

describe('afterPracticeRating', () => {
  const q = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }) as StudyCard)
  const ids = (cards: StudyCard[]) => cards.map((c) => c.id).join('')

  it('drops a known card', () => {
    expect(ids(afterPracticeRating(q, false))).toBe('bcde')
  })
  it('puts Again three cards later, or last', () => {
    expect(ids(afterPracticeRating(q, true))).toBe('bcdae')
    expect(ids(afterPracticeRating(q.slice(0, 2), true))).toBe('ba')
    expect(ids(afterPracticeRating(q.slice(0, 1), true))).toBe('a')
  })
})
