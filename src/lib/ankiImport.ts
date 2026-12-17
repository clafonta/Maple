// Reading an Anki package (.apkg, or a whole-collection .colpkg) in the browser, into the same
// decks-of-cards shape as a Mochi deck file, so the Import page treats both alike.
//
// A package is a zip holding the collection (an SQLite database) and its media. Two layouts:
// - Older Anki: collection.anki2 or .anki21; note types and decks are JSON in the col table;
//   `media` is JSON mapping zip entry names ("0", "1"…) to file names.
// - Anki 2.1.50 and later: collection.anki21b, zstd-compressed; note types, fields, templates
//   and decks have their own tables; `media` is a zstd-compressed protobuf list, and each
//   media file is zstd-compressed too. These packages also hold a placeholder collection.anki2.
//
// Each note becomes one Mochi card: its first field is the front and its second the back (a
// cloze note's Text and Back Extra), as plain text, with the first image in each side as that
// side's image. Note types with two or more card templates become Basic + reversed. Sounds,
// other fields and review history aren't imported.
import { unzipSync } from 'fflate'
import { decompress } from 'fzstd'
import type { Database, SqlJsStatic } from 'sql.js'
import { DeckFileError, MAX_FILE, MAX_NOTES, type ImportDeck, type ImportNote } from './deckFile'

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
  gif: 'image/gif',
  webp: 'image/webp',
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
  cloze: boolean
  templates: number
  /** "Basic (optional reversed card)": reversed only when its third field has text. */
  optionalReverse: boolean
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
    for (const [id, name, config] of rows(db, 'SELECT id, name, config FROM notetypes')) {
      // NotetypeConfig { Kind kind = 1 }, CLOZE = 1
      const kind = config instanceof Uint8Array ? protoFields(config).find(([n]) => n === 1) : null
      types.set(String(id), {
        cloze: kind?.[1] === 1,
        templates: templates.get(String(id)) ?? 1,
        optionalReverse: /optional revers/i.test(String(name)),
      })
    }
  } else {
    const json = rows(db, 'SELECT models FROM col')[0]?.[0]
    const models = JSON.parse(String(json || '{}')) as Record<
      string,
      { name?: string; type?: number; tmpls?: unknown[] }
    >
    for (const [id, m] of Object.entries(models))
      types.set(id, {
        cloze: m.type === 1,
        templates: m.tmpls?.length ?? 1,
        optionalReverse: /optional revers/i.test(m.name ?? ''),
      })
  }
  return types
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

/** Mochi's name for an Anki deck: subdecks as "Parent / Child", at most 100 characters. */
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

  // The image files the cards use, read from the zip.
  const parsed = notes.map((n) => ({
    ...n,
    front: htmlToText(n.flds[0] ?? ''),
    back: htmlToText(n.flds[1] ?? ''),
    rest: n.flds.slice(2).map((f) => htmlToText(f)),
  }))
  const wanted = new Set<string>()
  for (const p of parsed) {
    const f = p.front.images[0]
    const b = p.back.images[0] ?? p.rest.find((r) => r.images.length)?.images[0]
    if (f) wanted.add(f)
    if (b) wanted.add(b)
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

  const decks = new Map<string, ImportNote[]>()
  let extraFields = 0
  for (const p of parsed) {
    const t = p.type ?? { cloze: false, templates: 1, optionalReverse: false }
    const reversed =
      !t.cloze && t.templates >= 2 && (!t.optionalReverse || !!p.rest[0]?.text.trim())
    const others = t.optionalReverse ? p.rest.slice(1) : p.rest
    if (others.some((r) => r.text)) extraFields += 1
    const backImage = p.back.images[0] ?? p.rest.find((r) => r.images.length)?.images[0]
    const note: ImportNote = {
      style: t.cloze ? 'cloze' : reversed ? 'basic_reversed' : 'basic',
      front: p.front.text,
      back: p.back.text,
      tags: cleanTags(p.tags),
      frontImage: p.front.images[0] ? images.get(p.front.images[0]) : undefined,
      backImage: backImage ? images.get(backImage) : undefined,
    }
    const name = deckName(deckNames.get(p.deck) ?? 'Imported')
    const list = decks.get(name)
    if (list) list.push(note)
    else decks.set(name, [note])
  }
  if (!decks.size) throw new DeckFileError('That Anki package has no cards in it.')
  return {
    decks: [...decks].map(([name, notes]) => ({ name, description: '', notes })),
    extraFields,
  }
}
