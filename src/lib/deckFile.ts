// The Maple deck file: decks, their cards and their images in one .zip, for sharing decks and
// moving them between accounts. Inside: maple.json (the cards) and images/ (one file per
// card image, named in maple.json). Built and read in the browser.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { CardStyle, Deck, Note } from './api'
import { clozeNumbers } from './cards'

export const FORMAT = 'maple-deck-file'
export const VERSION = 1
export const EXTENSION = '.maple.zip'

/** Reading limits, so a bad or hostile file can't swamp the browser. */
export const MAX_FILE = 200_000_000
export const MAX_UNZIPPED = 400_000_000
export const MAX_ENTRIES = 10_000
export const MAX_DECKS = 100
export const MAX_NOTES = 10_000
const MAX_FIELD = 5000
const STYLES: CardStyle[] = ['basic', 'basic_reversed', 'cloze']
const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

interface FileNote {
  style: CardStyle
  front: string
  back: string
  tags: string[]
  frontImage?: string
  backImage?: string
}
interface FileDeck {
  name: string
  description: string
  notes: FileNote[]
}

/** An image to upload: a file, or a picture still to be drawn (Anki image occlusion). */
export type ImageSource = Blob | (() => Promise<Blob>)

/** A card read from a deck file, with its images ready to upload. */
export interface ImportNote {
  style: CardStyle
  front: string
  back: string
  tags: string[]
  frontImage?: ImageSource
  backImage?: ImageSource
}
export interface ImportDeck {
  name: string
  description: string
  notes: ImportNote[]
}

export class DeckFileError extends Error {}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/** Build a deck file. `fetchImage` gets an image's bytes from its link. */
export async function buildDeckFile(
  decks: { deck: Deck; notes: Note[] }[],
  fetchImage: (url: string) => Promise<Blob>,
  onImage: (done: number, total: number) => void = () => {},
): Promise<Blob> {
  const files: Zippable = {}
  const jobs: { url: string; path: (type: string) => string; set: (p: string) => void }[] = []
  const out: FileDeck[] = decks.map(({ deck, notes }) => ({
    name: deck.name,
    description: deck.description ?? '',
    notes: [...notes].reverse().map((note) => {
      // Oldest first, the order they were added.
      const n: FileNote = {
        style: note.style,
        front: note.fields.front,
        back: note.fields.back,
        tags: note.tags,
      }
      for (const side of ['front', 'back'] as const) {
        const id = note.fields[`${side}Image`]
        const url = note.images?.[side]
        if (id && url)
          jobs.push({
            url,
            path: (type) => `images/${id}.${EXT[type] ?? 'jpg'}`,
            set: (p) => (n[`${side}Image`] = p),
          })
      }
      return n
    }),
  }))
  let done = 0
  onImage(0, jobs.length)
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(
      jobs.slice(i, i + 4).map(async (job) => {
        const blob = await fetchImage(job.url)
        const path = job.path(blob.type)
        files[path] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }] // already compressed
        job.set(path)
        onImage(++done, jobs.length)
      }),
    )
  }
  const doc = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), decks: out }
  files['maple.json'] = strToU8(JSON.stringify(doc, null, 1))
  return new Blob([zipSync(files)], { type: 'application/zip' })
}

/** The file name for a deck file. */
export function deckFileName(name: string): string {
  return name.replace(/\.csv$/, '') + EXTENSION
}

const text = (v: unknown, max = MAX_FIELD) => (typeof v === 'string' && v.length <= max ? v : null)

/** Read a deck file. Throws DeckFileError with a message for people when it can't. */
export function readDeckFile(bytes: Uint8Array): ImportDeck[] {
  if (bytes.length > MAX_FILE) throw new DeckFileError('That file is too big (over 200 MB).')
  let entries: Record<string, Uint8Array>
  try {
    let count = 0
    let total = 0
    entries = unzipSync(bytes, {
      filter: (f) => {
        count += 1
        total += f.originalSize
        if (count > MAX_ENTRIES || total > MAX_UNZIPPED) throw new DeckFileError('too big')
        return f.name === 'maple.json' || /^images\/[\w.-]+$/.test(f.name)
      },
    })
  } catch (err) {
    if (err instanceof DeckFileError) throw new DeckFileError('That file is too big to import.')
    throw new DeckFileError("That isn't a Maple deck file. Choose a .maple.zip file.")
  }
  const json = entries['maple.json']
  if (!json) throw new DeckFileError("That isn't a Maple deck file. Choose a .maple.zip file.")
  let doc: { format?: unknown; version?: unknown; decks?: unknown }
  try {
    doc = JSON.parse(strFromU8(json))
  } catch {
    throw new DeckFileError("That Maple deck file is damaged and can't be read.")
  }
  if (doc?.format !== FORMAT || !Array.isArray(doc.decks))
    throw new DeckFileError("That isn't a Maple deck file. Choose a .maple.zip file.")
  if (typeof doc.version !== 'number' || doc.version > VERSION)
    throw new DeckFileError('That deck file is from a newer Maple. Reload the page and try again.')
  if (doc.decks.length > MAX_DECKS)
    throw new DeckFileError(`That file has more than ${MAX_DECKS} decks.`)

  const image = (path: unknown): Blob | undefined => {
    if (typeof path !== 'string') return undefined
    const data = entries[path]
    const type = IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? '']
    return data && type ? new Blob([data as BlobPart], { type }) : undefined
  }
  let noteTotal = 0
  const decks: ImportDeck[] = []
  for (const raw of doc.decks as Record<string, unknown>[]) {
    const name = text(raw?.name, 100)?.trim()
    if (!name || !Array.isArray(raw.notes)) continue
    noteTotal += raw.notes.length
    if (noteTotal > MAX_NOTES)
      throw new DeckFileError(`That file has more than ${MAX_NOTES.toLocaleString()} cards.`)
    const notes: ImportNote[] = []
    for (const n of raw.notes as Record<string, unknown>[]) {
      const style = STYLES.includes(n?.style as CardStyle) ? (n.style as CardStyle) : null
      const front = text(n?.front)
      const back = text(n?.back)
      if (!style || front === null || back === null) continue
      const tags = Array.isArray(n.tags)
        ? (n.tags as unknown[]).filter((t): t is string => typeof t === 'string').slice(0, 30)
        : []
      notes.push({
        style,
        front,
        back,
        tags,
        frontImage: image(n.frontImage),
        backImage: image(n.backImage),
      })
    }
    decks.push({ name, description: text(raw.description, 280) ?? '', notes })
  }
  if (!decks.length) throw new DeckFileError('That deck file has no decks in it.')
  return decks
}

/** Whether a card can be saved: each side has text or an image, cloze text has a deletion. */
export function usable(n: {
  style: CardStyle
  front: string
  back: string
  frontImage?: unknown
  backImage?: unknown
}): boolean {
  if (n.style === 'cloze') {
    const nums = clozeNumbers(n.front)
    return nums.length > 0 && nums[0]! >= 1 && nums[nums.length - 1]! <= 100
  }
  if (!n.front.trim() && !n.frontImage) return false
  if (n.style === 'basic_reversed' && !n.back.trim() && !n.backImage) return false
  return true
}

/** How many cards a note makes: one, two when reversed, one per cloze number. */
export function cardsFor(n: { style: CardStyle; front: string }): number {
  if (n.style === 'cloze') return clozeNumbers(n.front).length
  return n.style === 'basic_reversed' ? 2 : 1
}

/** A deck name not already taken: "Verbs", then "Verbs (2)", "Verbs (3)"… */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  for (let i = 2; ; i++) {
    const suffix = ` (${i})`
    const candidate = name.slice(0, 100 - suffix.length) + suffix
    if (!used.has(candidate.toLowerCase())) return candidate
  }
}
