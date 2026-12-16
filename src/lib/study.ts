// Studying a deck, in the browser, from the notes the API returns. Every card in the deck:
// those that need work (last answer Again) first, most-missed first, then the rest shuffled.
// "Again" puts the card back a few cards later; "Got it" counts it as known for this round.
// Each answer is also sent to the API to keep "needs work" current. There is no schedule.

import type { Note, StudyCard } from './api'
import { cardFaces, CLOZE } from './cards'

export const CHOICES = 4
/** "Again" puts the card back this many cards later (or last, if fewer are left). */
export const AGAIN_GAP = 3

type Rng = () => number

function shuffle<T>(items: T[], rng: Rng): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

const key = (text: string) => text.split(/\s+/).filter(Boolean).join(' ').toLowerCase()

/** Every deletion's text in a cloze note (a deletion may itself contain commas). */
function allClozeAnswers(text: string): string[] {
  return [...text.matchAll(CLOZE)].map((m) => m[2]!.trim()).filter(Boolean)
}

/**
 * Multiple-choice options as the server makes them: the answer plus three answers of the
 * same kind from other notes (deletions for cloze, backs or fronts otherwise), shuffled.
 * Null when the deck doesn't have enough different answers.
 */
export function cardChoices(
  note: Note,
  template: number,
  notes: Note[],
  rng: Rng = Math.random,
): string[] | null {
  const correct = cardFaces(note.fields, template, note.style).answerText
  if (!correct.trim()) return null
  const pool = new Map<string, string>()
  for (const other of notes) {
    if (other.id === note.id) continue
    let texts: string[]
    if (note.style === 'cloze')
      texts = other.style === 'cloze' ? allClozeAnswers(other.fields.front) : []
    else if (other.style === 'cloze') texts = []
    else texts = [template === 1 ? other.fields.front : other.fields.back]
    for (const text of texts) {
      if (text.trim() && key(text) !== key(correct) && !pool.has(key(text)))
        pool.set(key(text), text)
    }
  }
  if (pool.size < CHOICES - 1) return null
  const picked = shuffle([...pool.values()], rng).slice(0, CHOICES - 1)
  return shuffle([...picked, correct], rng)
}

/**
 * The cards of every note, ready to study: those that need work first (most-missed first,
 * ties shuffled), then the rest shuffled. `weakOnly` keeps only the cards that need work.
 */
export function studyDeck(notes: Note[], rng: Rng = Math.random, weakOnly = false): StudyCard[] {
  const cards = notes.flatMap((note) =>
    note.cards.map((c): StudyCard => ({
      ...c,
      style: note.style,
      fields: note.fields,
      tags: note.tags,
      choices: cardChoices(note, c.template, notes, rng),
    })),
  )
  // Shuffle, then a stable sort by misses: equally missed cards keep a random order.
  const weak = shuffle(
    cards.filter((c) => c.needsWork),
    rng,
  ).sort((a, b) => b.misses - a.misses)
  if (weakOnly) return weak
  return [
    ...weak,
    ...shuffle(
      cards.filter((c) => !c.needsWork),
      rng,
    ),
  ]
}

/** How many cards in these notes need work. */
export function needsWorkCount(notes: Note[]): number {
  return notes.reduce((sum, n) => sum + n.cards.filter((c) => c.needsWork).length, 0)
}

/** The queue after rating its first card: Again puts it back a few cards later. */
export function requeue(queue: StudyCard[], again: boolean): StudyCard[] {
  const [current, ...rest] = queue
  if (!current || !again) return rest
  const at = Math.min(AGAIN_GAP, rest.length)
  return [...rest.slice(0, at), current, ...rest.slice(at)]
}

/** The queue with one card moved to the front (Study now, after adding that card). */
export function startWith(queue: StudyCard[], cardId: string | undefined): StudyCard[] {
  const card = cardId ? queue.find((c) => c.id === cardId) : undefined
  return card ? [card, ...queue.filter((c) => c !== card)] : queue
}
