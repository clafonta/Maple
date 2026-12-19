import { describe, expect, it } from 'vitest'
import type { CardStyle, Note, StudyCard } from '../api'
import { askedTemplate } from '../cards'
import {
  cardChoices,
  MIN_ROUND,
  needsWorkCount,
  requeue,
  showChance,
  skipKnown,
  startWith,
  studyDeck,
} from '../study'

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
    images: {},
    tags: [],
    cards: templates.map((t) => ({
      id: `${id}-${t}`,
      template: t,
      needsWork: false,
      misses: 0,
      streak: 0,
    })),
    createdAt: '',
    updatedAt: '',
  }
}

// A fixed sequence, so shuffles are repeatable.
function seq() {
  let x = 0.37
  return () => (x = (x * 9301 + 0.49297) % 1)
}

/** A one-card note whose card needs work (or not) and has been missed `misses` times. */
function weakNote(front: string, needsWork: boolean, misses: number): Note {
  const made = note(front, front.toUpperCase())
  made.cards = made.cards.map((c) => ({ ...c, needsWork, misses }))
  return made
}

describe('reversed study', () => {
  it('asks front/back cards with the other side, and leaves cloze cards alone', () => {
    expect(askedTemplate('basic', 0, true)).toBe(1)
    expect(askedTemplate('basic_reversed', 1, true)).toBe(0)
    expect(askedTemplate('basic', 0, false)).toBe(0)
    expect(askedTemplate('cloze', 1, true)).toBe(1)
  })

  it('gives each card choices from the other side too', () => {
    const notes = ['uno', 'dos', 'tres', 'cuatro'].map((es, i) =>
      note(['one', 'two', 'three', 'four'][i]!, es),
    )
    for (const card of studyDeck(notes, seq())) {
      expect([...card.choices!].sort()).toEqual(['cuatro', 'dos', 'tres', 'uno'])
      expect([...card.reversedChoices!].sort()).toEqual(['four', 'one', 'three', 'two'])
      expect(card.reversedChoices).toContain(card.fields.front)
    }
  })
})

describe('studyDeck', () => {
  it('puts cards that need work first, most-missed first, then the rest', () => {
    const notes = [
      weakNote('known1', false, 0),
      weakNote('weak1', true, 1),
      weakNote('known2', false, 3),
      weakNote('weak3', true, 3),
      weakNote('known3', false, 0),
    ]
    const fronts = studyDeck(notes, seq()).map((c) => c.fields.front)
    expect(fronts.slice(0, 2)).toEqual(['weak3', 'weak1'])
    expect(fronts.slice(2).sort()).toEqual(['known1', 'known2', 'known3'])
    expect(needsWorkCount(notes)).toBe(2)
  })

  it('practices only the cards that need work when asked', () => {
    const notes = [weakNote('a', false, 0), weakNote('b', true, 1), weakNote('c', true, 2)]
    expect(studyDeck(notes, seq(), true).map((c) => c.fields.front)).toEqual(['c', 'b'])
    expect(studyDeck([weakNote('a', false, 2)], seq(), true)).toEqual([])
  })

  it('has every card once, with the note fields', () => {
    const notes = [
      note('a', '1'),
      note('b', '2', 'basic_reversed'),
      note('{{c1::x}} {{c2::y}}', '', 'cloze'),
    ]
    const deck = studyDeck(notes, seq())
    expect(deck.map((c) => c.id).sort()).toEqual(
      notes.flatMap((x) => x.cards.map((c) => c.id)).sort(),
    )
    const rev = deck.find((c) => c.id === notes[1]!.cards[1]!.id)!
    expect(rev.fields).toEqual({ front: 'b', back: '2' })
    expect(rev.template).toBe(1)
  })
})

describe('cardChoices', () => {
  const basics = [
    note('hablar', 'to speak'),
    note('comer', 'to eat'),
    note('vivir', 'to live'),
    note('ir', 'to go'),
  ]

  it('offers the answer and three others of the same kind', () => {
    const c = cardChoices(basics[0]!, 0, basics, seq())!
    expect(c).toHaveLength(4)
    expect(new Set(c)).toEqual(new Set(['to speak', 'to eat', 'to live', 'to go']))
  })

  it('uses fronts for reverse cards and skips duplicates of the answer', () => {
    const notes = [...basics, note('charlar', 'TO SPEAK')]
    const c = cardChoices(notes[0]!, 1, notes, seq())!
    expect(c).toContain('hablar')
    expect(c.every((t) => !t.startsWith('to '))).toBe(true)
    expect(
      cardChoices(notes[0]!, 0, notes, seq())!.filter((t) => t.toLowerCase() === 'to speak'),
    ).toHaveLength(1)
  })

  it('is null without enough different answers', () => {
    expect(cardChoices(basics[0]!, 0, basics.slice(0, 3))).toBeNull()
  })

  it('draws cloze options from other cloze deletions only', () => {
    const notes = [
      note('{{c1::Paris}} is in France', '', 'cloze'),
      note('{{c1::Rome}} and {{c2::Milan, Italy}}', '', 'cloze'),
      note('{{c1::Berlin}}', '', 'cloze'),
      ...basics,
    ]
    const c = cardChoices(notes[0]!, 0, notes, seq())!
    expect(new Set(c)).toEqual(new Set(['Paris', 'Rome', 'Milan, Italy', 'Berlin']))
  })
})

describe('requeue', () => {
  const q = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }) as StudyCard)
  const ids = (cards: StudyCard[]) => cards.map((c) => c.id).join('')

  it('drops a known card', () => {
    expect(ids(requeue(q, false))).toBe('bcde')
  })
  it('puts Again three cards later, or last', () => {
    expect(ids(requeue(q, true))).toBe('bcdae')
    expect(ids(requeue(q.slice(0, 2), true))).toBe('ba')
    expect(ids(requeue(q.slice(0, 1), true))).toBe('a')
  })
})

describe('startWith', () => {
  it('moves the chosen card to the front, and leaves the queue alone otherwise', () => {
    const queue = studyDeck([note('a', '1'), note('b', '2'), note('c', '3')], seq())
    const last = queue[2]!.id
    expect(startWith(queue, last).map((c) => c.id)).toEqual([last, queue[0]!.id, queue[1]!.id])
    expect(startWith(queue, 'nope')).toBe(queue)
    expect(startWith(queue, undefined)).toBe(queue)
  })
})

describe('skipping well-known cards', () => {
  /** A deck of cards with these streaks, in this order. */
  const withStreaks = (streaks: number[]) =>
    studyDeck(
      streaks.map((_, i) => note(`q${i}`, `a${i}`)),
      () => 0, // no shuffle: keep the order
    ).map((c, i) => ({ ...c, streak: streaks[i]! }))

  it('shows a card every round until 3 right in a row, then less and less often', () => {
    expect([0, 1, 2].map((s) => showChance(s))).toEqual([1, 1, 1])
    expect([3, 4, 5, 6, 50].map((s) => showChance(s))).toEqual([1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 5])
  })

  it('leaves out known cards that lose the draw, keeping the order', () => {
    const deck = withStreaks([0, 0, 0, 0, 0, 5, 3, 0])
    // Draws: 0.9 for every card, so only cards shown every round stay.
    const { round, skipped } = skipKnown(deck, () => 0.9)
    expect(round.map((c) => c.id)).toEqual(deck.filter((c) => c.streak < 3).map((c) => c.id))
    expect(skipped.map((c) => c.streak)).toEqual([5, 3])
    // A low draw shows everything.
    expect(skipKnown(deck, () => 0.1).skipped).toEqual([])
  })

  it('keeps at least a few cards in a round, bringing back the shortest streaks', () => {
    const deck = withStreaks([9, 4, 3, 7, 3, 3, 8])
    const { round, skipped } = skipKnown(deck, () => 0.99)
    expect(round).toHaveLength(MIN_ROUND)
    expect(round.map((c) => c.streak).sort()).toEqual([3, 3, 3, 4, 7])
    expect(skipped.map((c) => c.streak).sort()).toEqual([8, 9])
    // A deck smaller than MIN_ROUND is always shown whole.
    expect(skipKnown(withStreaks([9, 9]), () => 0.99).round).toHaveLength(2)
  })
})

describe('repetition settings', () => {
  const q = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }) as unknown as StudyCard)
  const ids = (cards: StudyCard[]) => cards.map((c) => c.id).join('')

  it('requeue uses the gap', () => {
    expect(ids(requeue(q, true, 1))).toBe('bacdef')
    expect(ids(requeue(q, true, 5))).toBe('bcdefa')
  })

  it('showChance follows the streak and the rarest setting', () => {
    const rep = { againGap: 3, knownStreak: 2, knownRarest: 3 }
    expect([0, 1, 2, 3, 4, 9].map((s) => showChance(s, rep))).toEqual([
      1,
      1,
      1 / 2,
      1 / 3,
      1 / 3,
      1 / 3,
    ])
    // Rarest 1: known cards still show every round.
    expect(showChance(50, { ...rep, knownRarest: 1 })).toBe(1)
  })
})
