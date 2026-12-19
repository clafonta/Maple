// Reading an Anki package (.apkg, or a whole-collection .colpkg) in the browser, into the same
// decks-of-cards shape as a Maple deck file, so the Import page treats both alike.
//
// A package is a zip holding the collection (an SQLite database) and its media. Two layouts:
// - Older Anki: collection.anki2 or .anki21; note types and decks are JSON in the col table;
//   `media` is JSON mapping zip entry names ("0", "1"…) to file names.
// - Anki 2.1.50 and later: collection.anki21b, zstd-compressed; note types, fields, templates
//   and decks have their own tables; `media` is a zstd-compressed protobuf list, and each
//   media file is zstd-compressed too. These packages also hold a placeholder collection.anki2.
//
// Each note becomes one Maple card: its first field is the front and its second the back (a
// cloze note's Text and Back Extra), as plain text, with the first image in each side as that
// side's image. Note types with two or more card templates become Basic + reversed. Sounds,
// other fields and review history aren't imported.
import { unzipSync } from 'fflate'
import { decompress } from 'fzstd'
import type { Database, SqlJsStatic } from 'sql.js'
import type { CardStyle } from './api'
import {
  DeckFileError,
  MAX_FILE,
  MAX_NOTES,
  type ImageSource,
  type ImportDeck,
  type ImportNote,
} from './deckFile'
import {
  drawOcclusion,
  occlusionNumbers,
  overlaySvg,
  parseOcclusions,
  type Shape,
} from './occlusion'

const MAX_FIELD = 5000
/** Drop control characters except tab and newline (the API refuses them). */
const stripControl = (s: string) =>
  [...s]
    .filter((ch) => {
      const c = ch.charCodeAt(0)
      return c === 9 || c === 10 || (c > 31 && c !== 127)
    })
    .join('')
const MAX_TAGS = 30
const MAX_TAG = 60
const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  jpe: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

export interface AnkiResult {
  decks: ImportDeck[]
  /** Notes with text in fields past the first two, which isn't imported. */
  extraFields: number
}

// ------------------------------------------------------------------ zstd and protobuf

const isZstd = (b: Uint8Array) =>
  b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd
const unzstd = (b: Uint8Array) => (isZstd(b) ? decompress(b) : b)

/** The fields of one protobuf message: [field number, varint or bytes]. */
export function protoFields(buf: Uint8Array): [number, number | Uint8Array][] {
  const out: [number, number | Uint8Array][] = []
  let i = 0
  const varint = () => {
    let n = 0
    let mul = 1
    for (;;) {
      if (i >= buf.length) throw new Error('truncated')
      const b = buf[i++]!
      n += (b & 0x7f) * mul
      if (b < 0x80) return n
      mul *= 128
    }
  }
  while (i < buf.length) {
    const key = varint()
    const num = Math.floor(key / 8)
    const wire = key % 8
    if (wire === 0) out.push([num, varint()])
    else if (wire === 2) {
      const len = varint()
      out.push([num, buf.subarray(i, i + len)])
      i += len
    } else if (wire === 1) i += 8
    else if (wire === 5) i += 4
    else throw new Error('unsupported wire type')
  }
  return out
}

/** The media list: zip entry name → file name. */
export function readMediaIndex(bytes: Uint8Array): Map<string, string> {
  const raw = unzstd(bytes)
  const map = new Map<string, string>()
  if (raw[0] === 0x7b /* { */) {
    const json = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>
    for (const [zipName, name] of Object.entries(json))
      if (typeof name === 'string') map.set(zipName, name)
    return map
  }
  // MediaEntries { repeated MediaEntry entries = 1 }
  // MediaEntry { string name = 1; uint32 size = 2; bytes sha1 = 3; uint32 legacy_zip_filename = 255 }
  let index = 0
  for (const [num, value] of protoFields(raw)) {
    if (num !== 1 || typeof value === 'number') continue
    let name = ''
    let zipName = String(index)
    for (const [n, v] of protoFields(value)) {
      if (n === 1 && typeof v !== 'number') name = new TextDecoder().decode(v)
      if (n === 255 && typeof v === 'number') zipName = String(v)
    }
    if (name) map.set(zipName, name)
    index += 1
  }
  return map
}

// ------------------------------------------------------------------ fields

/** A field's HTML as plain text, plus the images it shows (file names, in order). */
export function htmlToText(html: string): { text: string; images: string[] } {
  const marked = html
    .replace(/\[sound:[^\]]*\]/g, '')
    // Japanese readings, <ruby>漢字<rt>かんじ</rt></ruby>, as Anki writes them in text: 漢字[かんじ]
    .replace(/<rp>[\s\S]*?<\/rp>/gi, '')
    .replace(/<rt(\s[^>]*)?>([\s\S]*?)<\/rt>/gi, '[$2]')
    .replace(/<\/?(ruby|rb)(\s[^>]*)?>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    // A block (div, p…) starts and ends a line; adjacent blocks share one line break.
    .replace(/<\/?(div|p|li|tr|h[1-6])(\s[^>]*)?>/gi, '\ue000')
    .replace(/\ue000+/g, '\n')
  // An inert document: nothing in it runs or loads.
  const doc = new DOMParser().parseFromString(marked, 'text/html')
  const images = [...doc.querySelectorAll('img')]
    .map((img) => img.getAttribute('src') ?? '')
    .filter((src) => src && !/^[a-z]+:/i.test(src)) // files in the package, not links
  const text = stripControl(doc.body.textContent ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text: text.slice(0, MAX_FIELD), images }
}

/** Cloze text without empty deletions like {{c4::}}, which Anki ignores and Maple refuses. */
export function dropEmptyClozes(text: string): string {
  return text.replace(/\{\{c\d+::\s*(::[^}]*)?\}\}/g, '').trim()
}

function cleanTags(raw: string): string[] {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const t of raw.trim().split(/\s+/)) {
    if (!t || t.length > MAX_TAG || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    tags.push(t)
  }
  return tags.slice(0, MAX_TAGS)
}

// ------------------------------------------------------------------ the collection

interface NoteType {
  name: string
  cloze: boolean
  templates: number
  /** Field names, in order. */
  fields: string[]
}

function rows(db: Database, sql: string): unknown[][] {
  return db.exec(sql)[0]?.values ?? []
}

function readNoteTypes(db: Database, modern: boolean): Map<string, NoteType> {
  const types = new Map<string, NoteType>()
  if (modern) {
    const templates = new Map<string, number>()
    for (const [ntid, n] of rows(db, 'SELECT ntid, count(*) FROM templates GROUP BY ntid'))
      templates.set(String(ntid), Number(n))
    const fields = new Map<string, string[]>()
    const byOrd = rows(db, 'SELECT ntid, ord, name FROM fields').sort(
      (a, b) => Number(a[1]) - Number(b[1]),
    )
    for (const [ntid, , name] of byOrd) {
      const list = fields.get(String(ntid)) ?? []
      list.push(String(name))
      fields.set(String(ntid), list)
    }
    for (const [id, name, config] of rows(db, 'SELECT id, name, config FROM notetypes')) {
      // NotetypeConfig { Kind kind = 1 }, CLOZE = 1
      const kind = config instanceof Uint8Array ? protoFields(config).find(([n]) => n === 1) : null
      types.set(String(id), {
        name: String(name),
        cloze: kind?.[1] === 1,
        templates: templates.get(String(id)) ?? 1,
        fields: fields.get(String(id)) ?? [],
      })
    }
  } else {
    const json = rows(db, 'SELECT models FROM col')[0]?.[0]
    const models = JSON.parse(String(json || '{}')) as Record<
      string,
      { name?: string; type?: number; tmpls?: unknown[]; flds?: { name?: string; ord?: number }[] }
    >
    for (const [id, m] of Object.entries(models))
      types.set(id, {
        name: m.name ?? '',
        cloze: m.type === 1,
        templates: m.tmpls?.length ?? 1,
        fields: [...(m.flds ?? [])]
          .sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0))
          .map((f) => f.name ?? ''),
      })
  }
  return types
}

// ------------------------------------------------------------------ which field is which

/** Fields that are bookkeeping, never shown: "ID (hidden)", "Deck ID"… */
const HIDDEN = /\(hidden\)|^(id|deck id|guid|note id|uuid)$/i
const FRONT_NAMES = [
  'front',
  'text',
  'question',
  'term',
  'word',
  'expression',
  'vocabulary',
  'vocab',
  'prompt',
]
const BACK_NAMES = ['back', 'answer', 'definition', 'meaning', 'translation', 'response']
const EXTRA_NAMES = ['back extra', 'extra']

/** Which fields are the front and the back (-1: none), going by their names first. */
export function pickFields(names: string[], cloze: boolean): { front: number; back: number } {
  const lower = names.map((n) => n.trim().toLowerCase())
  const find = (wanted: string[]) => {
    for (const w of wanted) {
      const i = lower.indexOf(w)
      if (i >= 0) return i
    }
    return -1
  }
  const shown = names.map((_, i) => i).filter((i) => !HIDDEN.test(names[i]!.trim()))
  let front = find(FRONT_NAMES)
  if (front < 0) front = shown[0] ?? 0
  let back = find(cloze ? EXTRA_NAMES : BACK_NAMES)
  if (back < 0 && !cloze) back = shown.find((i) => i !== front) ?? -1
  return { front, back }
}

function readDeckNames(db: Database, modern: boolean): Map<string, string> {
  const names = new Map<string, string>()
  if (modern) {
    // Subdecks are separated by \x1f here, "::" in Anki's own interface.
    for (const [id, name] of rows(db, 'SELECT id, name FROM decks'))
      names.set(String(id), String(name).split('\x1f').join('::'))
  } else {
    const json = rows(db, 'SELECT decks FROM col')[0]?.[0]
    const decks = JSON.parse(String(json || '{}')) as Record<string, { name?: string }>
    for (const [id, d] of Object.entries(decks)) names.set(id, d.name ?? 'Imported')
  }
  return names
}

/** Maple's name for an Anki deck: subdecks as "Parent / Child", at most 100 characters. */
export function deckName(anki: string): string {
  const name =
    anki
      .split('::')
      .map((p) => p.trim())
      .filter(Boolean)
      .join(' / ') || 'Imported'
  return name.length > 100 ? name.slice(0, 99) + '…' : name
}

let sqlPromise: Promise<SqlJsStatic> | null = null
/** SQLite in WebAssembly, loaded the first time it's needed. */
function loadSql(): Promise<SqlJsStatic> {
  sqlPromise ??= Promise.all([import('sql.js'), import('sql.js/dist/sql-wasm.wasm?url')]).then(
    ([{ default: init }, { default: wasmUrl }]) => init({ locateFile: () => wasmUrl }),
  )
  return sqlPromise
}

const COLLECTIONS = ['collection.anki21b', 'collection.anki21', 'collection.anki2']

/** Whether a zip's entries look like an Anki package. */
export function isAnkiPackage(names: string[]): boolean {
  return COLLECTIONS.some((c) => names.includes(c))
}

/** Read an Anki package. `sql` is for tests; the app loads its own. */
export async function readAnkiPackage(bytes: Uint8Array, sql?: SqlJsStatic): Promise<AnkiResult> {
  if (bytes.length > MAX_FILE)
    throw new DeckFileError(
      'That file is too big (over 200 MB). In Anki, export without sounds or with fewer decks.',
    )
  const names: string[] = []
  let files: Record<string, Uint8Array>
  try {
    unzipSync(bytes, { filter: (f) => (names.push(f.name), false) })
    const collection = COLLECTIONS.find((c) => names.includes(c))
    if (!collection) throw new DeckFileError('no collection')
    files = unzipSync(bytes, { filter: (f) => f.name === collection || f.name === 'media' })
    files.collection = files[collection]!
  } catch {
    throw new DeckFileError("That isn't an Anki deck package. In Anki, use File › Export.")
  }

  const SQL = sql ?? (await loadSql())
  let db: Database
  try {
    db = new SQL.Database(unzstd(files.collection!))
    // Anki declares names COLLATE unicase, a collation of its own that SQLite here doesn't
    // have, so reading those columns fails. Drop it from this in-memory copy's schema.
    const unicase = rows(db, "SELECT count(*) FROM sqlite_master WHERE sql LIKE '%unicase%'")
    if (Number(unicase[0]?.[0])) {
      db.exec(
        "PRAGMA writable_schema = ON; UPDATE sqlite_master SET sql = replace(sql, 'COLLATE unicase', '') WHERE sql LIKE '%COLLATE unicase%'; PRAGMA writable_schema = OFF;",
      )
      const copy = db.export()
      db.close()
      db = new SQL.Database(copy)
    }
  } catch {
    throw new DeckFileError("That Anki package is damaged and can't be read.")
  }
  const notes: { type: NoteType | undefined; flds: string[]; tags: string; deck: string }[] = []
  let deckNames: Map<string, string>
  try {
    const tables = rows(db, "SELECT name FROM sqlite_master WHERE type = 'table'").map((r) =>
      String(r[0]),
    )
    const modern = tables.includes('notetypes')
    const types = readNoteTypes(db, modern)
    deckNames = readDeckNames(db, modern)
    // Each note's deck is its first card's (the original deck, if it's in a filtered deck).
    const noteDeck = new Map<string, string>()
    for (const [nid, did] of rows(
      db,
      'SELECT nid, CASE WHEN odid != 0 THEN odid ELSE did END FROM cards ORDER BY nid, ord',
    ))
      if (!noteDeck.has(String(nid))) noteDeck.set(String(nid), String(did))
    const all = rows(db, 'SELECT id, mid, flds, tags FROM notes ORDER BY id')
    if (all.length > MAX_NOTES)
      throw new DeckFileError(`That package has more than ${MAX_NOTES.toLocaleString()} notes.`)
    for (const [id, mid, flds, tags] of all)
      notes.push({
        type: types.get(String(mid)),
        flds: String(flds).split('\x1f'),
        tags: String(tags ?? ''),
        deck: noteDeck.get(String(id)) ?? '',
      })
  } catch (err) {
    if (err instanceof DeckFileError) throw err
    throw new DeckFileError("That Anki package couldn't be read. Try exporting it again.")
  } finally {
    db.close()
  }

  // Each note as Maple cards, its images named by file for now.
  type Ref =
    | { file: string }
    | { file: string; mask: string }
    | { file: string; shapes: Shape[]; active: number; side: 'question' | 'answer' }
  interface Draft {
    style: CardStyle
    front: string
    back: string
    frontImage?: Ref
    backImage?: Ref
  }
  const field = (n: (typeof notes)[number], name: string) => {
    const i = n.type?.fields.findIndex((f) => f.trim().toLowerCase() === name) ?? -1
    return i >= 0 ? (n.flds[i] ?? '') : ''
  }
  const firstImage = (html: string) => htmlToText(html).images[0]
  let extraFields = 0
  const drafts = notes.map((n) => {
    const t = n.type ?? { name: '', cloze: false, templates: 1, fields: [] }
    const names = t.fields.map((f) => f.trim().toLowerCase())
    const out: Draft[] = []
    let used: number[]

    if (
      names.includes('question mask') &&
      names.includes('answer mask') &&
      names.includes('image')
    ) {
      // Image Occlusion Enhanced: one card, the picture with each mask drawn on.
      const file = firstImage(field(n, 'image'))
      const q = firstImage(field(n, 'question mask'))
      const a = firstImage(field(n, 'answer mask'))
      if (file && q && a)
        out.push({
          style: 'basic',
          front: htmlToText(field(n, 'header')).text,
          back: '',
          frontImage: { file, mask: q },
          backImage: { file, mask: a },
        })
      used = ['header', 'image', 'question mask', 'answer mask', 'original mask'].map((f) =>
        names.indexOf(f),
      )
    } else if (t.cloze && names.includes('occlusion') && names.includes('image')) {
      // Anki's built-in Image Occlusion: a card per occlusion number.
      const file = firstImage(field(n, 'image'))
      const shapes = parseOcclusions(field(n, 'occlusion'))
      const header = htmlToText(field(n, 'header')).text
      if (file)
        for (const active of occlusionNumbers(shapes))
          out.push({
            style: 'basic',
            front: header,
            back: '',
            frontImage: { file, shapes, active, side: 'question' },
            backImage: { file, shapes, active, side: 'answer' },
          })
      used = ['header', 'image', 'occlusion'].map((f) => names.indexOf(f))
    } else {
      const pick = pickFields(t.fields.length ? t.fields : n.flds.map(() => ''), t.cloze)
      const optional = /optional revers/i.test(t.name) ? names.indexOf('add reverse') : -1
      const front = htmlToText(n.flds[pick.front] ?? '')
      const back = htmlToText(pick.back >= 0 ? (n.flds[pick.back] ?? '') : '')
      const reversed =
        !t.cloze && t.templates >= 2 && (optional < 0 || !!htmlToText(n.flds[optional] ?? '').text)
      used = [pick.front, pick.back, optional]
      // A back image can come from any other shown field ("Back Extra" on a Basic note).
      const otherImage = n.flds
        .map((f, i) =>
          used.includes(i) || HIDDEN.test(t.fields[i] ?? '') ? undefined : firstImage(f),
        )
        .find(Boolean)
      const frontFile = front.images[0]
      const backFile = back.images[0] ?? otherImage
      out.push({
        style: t.cloze ? 'cloze' : reversed ? 'basic_reversed' : 'basic',
        front: t.cloze ? dropEmptyClozes(front.text) : front.text,
        back: back.text,
        frontImage: frontFile ? { file: frontFile } : undefined,
        backImage: backFile ? { file: backFile } : undefined,
      })
    }
    // Text in fields that don't come in (Remarks, Back Extra 2…), for the preview's note.
    const lost = n.flds.some(
      (f, i) => !used.includes(i) && !HIDDEN.test(t.fields[i] ?? '') && htmlToText(f).text,
    )
    if (lost) extraFields += 1
    return { note: n, cards: out }
  })

  // The image files the cards use, read from the zip.
  const wanted = new Set<string>()
  for (const d of drafts)
    for (const c of d.cards)
      for (const ref of [c.frontImage, c.backImage]) {
        if (!ref) continue
        wanted.add(ref.file)
        if ('mask' in ref && typeof ref.mask === 'string') wanted.add(ref.mask)
      }
  const images = new Map<string, Blob>()
  if (wanted.size && files.media) {
    try {
      const byFile = new Map<string, string>()
      for (const [zipName, name] of readMediaIndex(files.media))
        if (wanted.has(name)) byFile.set(zipName, name)
      const media = unzipSync(bytes, { filter: (f) => byFile.has(f.name) })
      for (const [zipName, data] of Object.entries(media)) {
        const name = byFile.get(zipName)!
        const type = IMAGE_TYPES[name.split('.').pop()?.toLowerCase() ?? '']
        if (type) images.set(name, new Blob([unzstd(data) as BlobPart], { type }))
      }
    } catch {
      // Media that can't be read: the cards come without their images.
    }
  }
  const resolve = (ref: Ref | undefined): ImageSource | undefined => {
    const base = ref && images.get(ref.file)
    if (!ref || !base) return undefined
    if ('mask' in ref) {
      const mask = images.get(ref.mask)
      return mask ? () => overlaySvg(base, mask) : undefined
    }
    if ('shapes' in ref) return () => drawOcclusion(base, ref.shapes, ref.active, ref.side)
    return base
  }

  const decks = new Map<string, ImportNote[]>()
  for (const { note, cards } of drafts) {
    const name = deckName(deckNames.get(note.deck) ?? 'Imported')
    const list = decks.get(name) ?? []
    decks.set(name, list)
    for (const c of cards)
      list.push({
        style: c.style,
        front: c.front,
        back: c.back,
        tags: cleanTags(note.tags),
        frontImage: resolve(c.frontImage),
        backImage: resolve(c.backImage),
      })
  }
  for (const [name, list] of decks) if (!list.length) decks.delete(name)
  if (!decks.size) throw new DeckFileError('That Anki package has no cards in it.')
  return {
    decks: [...decks].map(([name, notes]) => ({ name, description: '', notes })),
    extraFields,
  }
}
