// How notes turn into cards on screen, matching api/src/mochi_api/notes.py.

import type { CardStyle, NoteFields } from './api'

export interface CardFaces {
  /** What the card asks. */
  question: string
  /** What it shows after "Show answer", under the question (like Anki's {{FrontSide}}). */
  answer: string
}

export const STYLE_LABELS: Record<CardStyle, string> = {
  basic: 'Basic',
  basic_reversed: 'Basic + reversed',
}

/** Template 0 asks with the Front; template 1 (reversed notes only) asks with the Back. */
export function cardFaces(fields: NoteFields, template: number): CardFaces {
  return template === 1
    ? { question: fields.back, answer: fields.front }
    : { question: fields.front, answer: fields.back }
}

export function cardCount(style: CardStyle): number {
  return style === 'basic_reversed' ? 2 : 1
}

/** Split typed tags: whitespace separates tags, as in Anki. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>()
  return text
    .split(/\s+/)
    .filter(Boolean)
    .filter((t) => {
      const key = t.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

/** Short interval label for the rating buttons: <1m, 10m, 3h, 4d, 2mo, 1.5y. */
export function intervalLabel(fromIso: string, toIso: string): string {
  const minutes = (Date.parse(toIso) - Date.parse(fromIso)) / 60_000
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${Math.round(minutes)}m`
  const hours = minutes / 60
  if (hours < 24) return `${Math.round(hours)}h`
  const days = hours / 24
  if (days < 30) return `${Math.round(days)}d`
  if (days < 365) return `${Math.round(days / 30)}mo`
  const years = days / 365
  return `${years < 10 ? Math.round(years * 10) / 10 : Math.round(years)}y`
}

/** Answers within this long count as Easy in multiple choice. */
export const QUICK_ANSWER_MS = 5000

/** FSRS rating for a multiple-choice answer: wrong is Again, right is Good, quick is Easy. */
export function choiceRating(correct: boolean, elapsedMs: number): 1 | 3 | 4 {
  if (!correct) return 1
  return elapsedMs <= QUICK_ANSWER_MS ? 4 : 3
}
