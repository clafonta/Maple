// How notes turn into cards on screen, matching api/src/mochi_api/notes.py.

import type { CardStyle, NoteFields } from './api'

/** A run of card text; cloze deletions are marked so they can be styled. */
export interface TextPart {
  text: string
  /** blank: a hidden deletion ("[...]" or its hint); reveal: the deletion, shown. */
  mark?: 'blank' | 'reveal'
}

export interface CardFaces {
  /** What the card asks. */
  question: TextPart[]
  /** What it shows after answering, under the question (like Anki's {{FrontSide}}). */
  answer: TextPart[]
  /** Cloze cards: the answer replaces the question instead of going under it. */
  cloze: boolean
  /** Cloze cards: the Back Extra field, shown under the answer. */
  extra: string
  /** The text to recall, for checking typed and chosen answers. */
  answerText: string
}

export const STYLE_LABELS: Record<CardStyle, string> = {
  basic: 'Basic',
  basic_reversed: 'Basic + reversed',
  cloze: 'Cloze',
}

// ------------------------------------------------------------------ cloze

export const MAX_CLOZE = 100
export const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g

/** Cloze numbers used in a text, sorted. */
export function clozeNumbers(text: string): number[] {
  const nums = new Set<number>()
  for (const m of text.matchAll(CLOZE)) nums.add(Number(m[1]))
  return [...nums].sort((a, b) => a - b)
}

/** What cloze card `n` hides: its deletions' text, joined when there are several. */
export function clozeAnswer(text: string, n: number): string {
  return [...text.matchAll(CLOZE)]
    .filter((m) => Number(m[1]) === n)
    .map((m) => m[2]!.trim())
    .filter(Boolean)
    .join(', ')
}

/** The text with cloze markup removed, for lists. */
export function clozePlain(text: string): string {
  return text.replace(CLOZE, (_, _n, t: string) => t)
}

/** The text of cloze card `n`: its deletions hidden (question) or revealed (answer). */
export function clozeParts(text: string, n: number, side: 'question' | 'answer'): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  for (const m of text.matchAll(CLOZE)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) })
    if (Number(m[1]) !== n) parts.push({ text: m[2]! })
    else if (side === 'answer') parts.push({ text: m[2]!, mark: 'reveal' })
    else parts.push({ text: m[3]?.trim() ? `[${m[3].trim()}]` : '[...]', mark: 'blank' })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

/** The next unused cloze number, for the editor's cloze button. */
export function nextClozeNumber(text: string): number {
  const nums = clozeNumbers(text)
  return nums.length ? nums[nums.length - 1]! + 1 : 1
}

// ------------------------------------------------------------------ cards

const plainText = (text: string): TextPart[] => (text ? [{ text }] : [])

/**
 * Front/back cards: template 0 asks with the Front, template 1 (reversed notes) with the
 * Back. Cloze cards: template N - 1 hides deletion cN.
 */
export function cardFaces(fields: NoteFields, template: number, style: CardStyle): CardFaces {
  if (style === 'cloze') {
    const n = template + 1
    return {
      question: clozeParts(fields.front, n, 'question'),
      answer: clozeParts(fields.front, n, 'answer'),
      cloze: true,
      extra: fields.back,
      answerText: clozeAnswer(fields.front, n),
    }
  }
  const [q, a] = template === 1 ? [fields.back, fields.front] : [fields.front, fields.back]
  return { question: plainText(q), answer: plainText(a), cloze: false, extra: '', answerText: a }
}

/** The templates a note makes, matching notes.templates() in the API. */
export function noteTemplates(style: CardStyle, front: string): number[] {
  if (style === 'cloze') return clozeNumbers(front).map((n) => n - 1)
  return style === 'basic_reversed' ? [0, 1] : [0]
}

/** Short label for one card of a note: "Card", "Reverse", "C2". */
export function cardLabel(style: CardStyle, template: number): string {
  if (style === 'cloze') return `C${template + 1}`
  return template === 1 ? 'Reverse' : 'Card'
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
