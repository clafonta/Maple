// Studying a deck, in the browser, from the notes the API returns. Every card in the deck:
// those that need work (last answer Again) first, most-missed first, then the rest shuffled.
// "Again" puts the card back a few cards later; "Got it" counts it as known for this round.
// Each answer is also sent to the API to keep "needs work" current. There is no schedule.
// Cards answered right several times in a row sit some rounds out (skipKnown), so the time
// goes to the cards that are missed.

import type { Note, Repetition, StudyCard } from './api'
import { askedTemplate, cardFaces, CLOZE } from './cards'

export const CHOICES = 4

/**
 * How cards come back, unless the workspace's Repetition page says otherwise:
 *   againGap     "Again" puts the card back this many cards later (or last, if fewer are left)
 *   knownStreak  right answers in a row before a card starts sitting some rounds out
 *   knownRarest  a known card still shows at least 1 round in this many (1 = every round)
 */
export const DEFAULT_REPETITION: Repetition = { againGap: 3, knownStreak: 3, knownRarest: 5 }
/** The range of each setting, as the API checks it. */
export const REPETITION_RANGES: Record<keyof Repetition, [number, number]> = {
  againGap: [1, 10],
  knownStreak: [2, 10],
  knownRarest: [1, 10],
}

/** A round shows at least this many cards (or the whole deck, if smaller). */
export const MIN_ROUND = 5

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
      images: note.images ?? {},
      tags: note.tags,
      choices: cardChoices(note, c.template, notes, rng),
      reversedChoices: cardChoices(note, askedTemplate(note.style, c.template, true), notes, rng),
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
export function requeue(
  queue: StudyCard[],
  again: boolean,
  gap = DEFAULT_REPETITION.againGap,
): StudyCard[] {
  const [current, ...rest] = queue
  if (!current || !again) return rest
  const at = Math.min(gap, rest.length)
  return [...rest.slice(0, at), current, ...rest.slice(at)]
}

/** The queue with one card moved to the front (Study now, after adding that card). */
export function startWith(queue: StudyCard[], cardId: string | undefined): StudyCard[] {
  const card = cardId ? queue.find((c) => c.id === cardId) : undefined
  return card ? [card, ...queue.filter((c) => c !== card)] : queue
}

/**
 * The chance a card is shown in a round: always, until knownStreak right answers in a row;
 * then 1 in 2, 1 in 3, 1 in 4 ... down to 1 in knownRarest rounds for the longest streaks
 * (with the defaults: from 3 in a row, at most 1 in 5). A miss sets the streak back to 0, so
 * the card is shown every round again.
 */
export function showChance(streak: number, rep: Repetition = DEFAULT_REPETITION): number {
  if (streak < rep.knownStreak) return 1
  return 1 / Math.max(1, Math.min(streak - rep.knownStreak + 2, rep.knownRarest))
}

/**
 * Leave some well-known cards out of a round, by chance (showChance). Keeps the queue's order.
 * If that leaves fewer than MIN_ROUND cards, the skipped cards with the shortest streaks come
 * back, at the end. Returns the round and the cards skipped.
 */
export function skipKnown(
  queue: StudyCard[],
  rng: Rng = Math.random,
  rep: Repetition = DEFAULT_REPETITION,
): { round: StudyCard[]; skipped: StudyCard[] } {
  const round: StudyCard[] = []
  let skipped: StudyCard[] = []
  for (const card of queue) (rng() < showChance(card.streak, rep) ? round : skipped).push(card)
  const short = Math.min(MIN_ROUND, queue.length) - round.length
  if (short > 0) {
    const back = shuffle(skipped, rng)
      .sort((a, b) => a.streak - b.streak)
      .slice(0, short)
    round.push(...back)
    skipped = skipped.filter((c) => !back.includes(c))
  }
  return { round, skipped }
}
