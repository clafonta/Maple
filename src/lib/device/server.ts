// Maple's API, run in the browser for device-only use (no account): the same routes, answers
// and rules as the Python API in api/ (workspaces.py, decks.py, notes.py, study.py), with the
// data in a DeviceStore. The app calls it through fetch, so every screen works unchanged.
// Not here: sign-in, Claude checking typed answers, and image checks (images never leave the
// device). Keep the rules in step with the Python API.

import { STARTER } from './starter'
import type { DeviceStore } from './store'

// ------------------------------------------------------------------ records

interface Repetition {
  againGap: number
  knownStreak: number
  knownRarest: number
}

interface WorkspaceRecord {
  id: string
  name: string
  repetition?: Repetition
  createdAt: string
  updatedAt: string
  /** Orders records made in the same millisecond. */
  addedAt: number
}

interface DeckRecord {
  id: string
  workspaceId: string
  name: string
  description: string
  cardCount: number
  createdAt: string
  updatedAt: string
}

type Style = 'basic' | 'basic_reversed' | 'cloze'

interface CardRecord {
  template: number
  needsWork: boolean
  misses: number
  streak: number
}

interface NoteContent {
  style: Style
  front: string
  back: string
  tags: string[]
  frontImage: string | null
  backImage: string | null
}

interface NoteRecord extends NoteContent {
  id: string
  workspaceId: string
  deckId: string
  cards: CardRecord[]
  addedAt: number
  createdAt: string
  updatedAt: string
}

export interface ImageRecord {
  id: string
  workspaceId: string
  blob: Blob
}

// ------------------------------------------------------------------ errors and helpers

class Refused extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code)
  }
}

const ID = /^[0-9a-f]{32}$/
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/
// oxlint-disable-next-line no-control-regex
const CONTROL_BUT_NEWLINE = /[\x00-\x09\x0b-\x1f\x7f]/
// oxlint-disable-next-line no-control-regex
const BAD_CHARS = /[\x00-\x08\x0b-\x1f\x7f]/ // control characters except tab and newline

const newId = () => crypto.randomUUID().replace(/-/g, '')
const now = () => new Date().toISOString()
const chars = (s: string) => [...s].length
const fold = (s: string) => s.toLowerCase()
/** Python's " ".join(s.split()): trim and collapse whitespace. */
const squeeze = (s: string) => s.split(/\s+/).filter(Boolean).join(' ')

let lastStamp = 0
/** Increasing order numbers, so things added in the same millisecond keep their order. */
function stamp(): number {
  lastStamp = Math.max(Date.now() * 1000, lastStamp + 1)
  return lastStamp
}

// ------------------------------------------------------------------ validation

const MAX_WORKSPACES = 25
const MAX_DECKS = 200
const MAX_FIELD = 5000
const MAX_TAGS = 30
const MAX_TAG = 60
const MAX_CLOZE = 100
export const MAX_IMPORT = 50
const IMAGE_TYPES = ['image/png', 'image/jpeg']

const REPETITION_DEFAULTS: Repetition = { againGap: 3, knownStreak: 3, knownRarest: 5 }
const REPETITION_RANGES: Record<keyof Repetition, [number, number]> = {
  againGap: [1, 10],
  knownStreak: [2, 10],
  knownRarest: [1, 10],
}

function cleanName(raw: unknown, code: string, max: number): string {
  if (typeof raw !== 'string') throw new Refused(code, 400)
  const name = squeeze(raw)
  if (!name || chars(name) > max || CONTROL.test(name)) throw new Refused(code, 400)
  return name
}

function cleanDescription(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  if (typeof raw !== 'string') throw new Refused('invalid_description', 400)
  const text = raw.trim()
  if (chars(text) > 280 || CONTROL_BUT_NEWLINE.test(text))
    throw new Refused('invalid_description', 400)
  return text
}

function cleanRepetition(body: Record<string, unknown>): Repetition {
  const out = {} as Repetition
  for (const [k, [low, high]] of Object.entries(REPETITION_RANGES) as [
    keyof Repetition,
    [number, number],
  ][]) {
    const v = body[k]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < low || v > high)
      throw new Refused('invalid_repetition', 400)
    out[k] = v
  }
  return out
}

// {{c<n>::text}} or {{c<n>::text::hint}}
const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g

export function clozeNumbers(text: string): number[] {
  return [...new Set([...text.matchAll(CLOZE)].map((m) => Number(m[1])))].sort((a, b) => a - b)
}

function clozeAnswer(text: string, n: number): string {
  return [...text.matchAll(CLOZE)]
    .filter((m) => Number(m[1]) === n)
    .map((m) => m[2]!.trim())
    .filter(Boolean)
    .join(', ')
}

function cleanField(raw: unknown, field: string, required: boolean): string {
  if (raw === null || raw === undefined) raw = ''
  if (typeof raw !== 'string') throw new Refused(`invalid_${field}`, 400)
  const text = raw.replace(/\r\n/g, '\n').trim()
  if (chars(text) > MAX_FIELD || BAD_CHARS.test(text)) throw new Refused(`invalid_${field}`, 400)
  if (required && !text) throw new Refused(`${field}_required`, 400)
  return text
}

function cleanTags(raw: unknown): string[] {
  if (raw === null || raw === undefined) return []
  if (typeof raw === 'string') raw = raw.split(/\s+/)
  if (!Array.isArray(raw) || !raw.every((t) => typeof t === 'string'))
    throw new Refused('invalid_tags', 400)
  const tags: string[] = []
  const seen = new Set<string>()
  for (const t of raw as string[]) {
    const tag = t.split(/\s+/).filter(Boolean).join('_')
    if (!tag) continue
    if (chars(tag) > MAX_TAG || BAD_CHARS.test(tag)) throw new Refused('invalid_tags', 400)
    if (!seen.has(fold(tag))) {
      seen.add(fold(tag))
      tags.push(tag)
    }
  }
  if (tags.length > MAX_TAGS) throw new Refused('invalid_tags', 400)
  return tags
}

function cleanImage(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string' || !ID.test(raw)) throw new Refused('invalid_image', 400)
  return raw
}

const IMAGE_FIELDS = ['frontImage', 'backImage'] as const

/** Validated note content (on update, missing keys keep their value). As notes.clean_note. */
function cleanNote(body: Record<string, unknown>, cur?: NoteContent): NoteContent {
  const style = body.style ?? cur?.style ?? 'basic'
  if (style !== 'basic' && style !== 'basic_reversed' && style !== 'cloze')
    throw new Refused('invalid_style', 400)
  const fields = (body.fields ?? {}) as Record<string, unknown>
  if (typeof fields !== 'object' || Array.isArray(fields)) throw new Refused('invalid_request', 400)
  const pick = (k: string) => (k in fields ? fields[k] : cur?.[k as keyof NoteContent])
  const frontImage = cleanImage(pick('frontImage'))
  const backImage = cleanImage(pick('backImage'))
  const front = cleanField(pick('front'), 'front', style === 'cloze' || !frontImage)
  const back = cleanField(pick('back'), 'back', style === 'basic_reversed' && !backImage)
  if (style === 'cloze') {
    const nums = clozeNumbers(front)
    if (!nums.length) throw new Refused('cloze_required', 400)
    if (nums[0]! < 1 || nums[nums.length - 1]! > MAX_CLOZE) throw new Refused('invalid_cloze', 400)
    if (!nums.every((n) => clozeAnswer(front, n))) throw new Refused('empty_cloze', 400)
  }
  const tags = 'tags' in body ? cleanTags(body.tags) : (cur?.tags ?? [])
  return { style, front, back, tags, frontImage, backImage }
}

function templates(c: NoteContent): number[] {
  if (c.style === 'cloze') return clozeNumbers(c.front).map((n) => n - 1)
  return c.style === 'basic_reversed' ? [0, 1] : [0]
}

const imageIds = (c: NoteContent) => IMAGE_FIELDS.map((f) => c[f]).filter((v): v is string => !!v)
const newCard = (template: number): CardRecord => ({
  template,
  needsWork: false,
  misses: 0,
  streak: 0,
})

// ------------------------------------------------------------------ the server

export interface DeviceServerOptions {
  /** A link the page can show an image with (default: an object URL, made once per image). */
  imageUrl?: (image: ImageRecord) => string
  /** Where this server's routes start, image uploads included. */
  base?: string
}

export const DEVICE_BASE = 'maple-device:'

/** A fetch-compatible function answering Maple's API routes from `store`. */
export function deviceServer(store: DeviceStore, options: DeviceServerOptions = {}) {
  const base = options.base ?? DEVICE_BASE
  const urls = new Map<string, string>()
  const imageUrl =
    options.imageUrl ??
    ((img: ImageRecord) => {
      let url = urls.get(img.id)
      if (!url) urls.set(img.id, (url = URL.createObjectURL(img.blob)))
      return url
    })

  // ---------------------------------------------------------------- reads

  async function workspace(id: string): Promise<WorkspaceRecord> {
    const ws = ID.test(id) ? await store.get<WorkspaceRecord>('workspaces', id) : undefined
    if (!ws) throw new Refused('workspace_not_found', 404)
    return ws
  }

  async function deck(wsId: string, id: string): Promise<DeckRecord> {
    if (!ID.test(wsId)) throw new Refused('workspace_not_found', 404)
    const d = ID.test(id) ? await store.get<DeckRecord>('decks', id) : undefined
    if (!d || d.workspaceId !== wsId) throw new Refused('deck_not_found', 404)
    return d
  }

  async function note(d: DeckRecord, id: string): Promise<NoteRecord> {
    const n = ID.test(id) ? await store.get<NoteRecord>('notes', id) : undefined
    if (!n || n.deckId !== d.id) throw new Refused('note_not_found', 404)
    return n
  }

  const publicWorkspace = (w: WorkspaceRecord) => ({
    id: w.id,
    name: w.name,
    repetition: { ...REPETITION_DEFAULTS, ...w.repetition },
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  })

  const publicDeck = (d: DeckRecord) => ({
    id: d.id,
    workspaceId: d.workspaceId,
    name: d.name,
    description: d.description,
    cardCount: Math.max(d.cardCount, 0),
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  })

  const publicCard = (n: NoteRecord, c: CardRecord) => ({
    id: `${n.id}-${c.template}`,
    template: c.template,
    needsWork: c.needsWork,
    misses: c.misses,
    streak: c.streak,
  })

  async function publicNote(n: NoteRecord) {
    const fields: Record<string, string> = { front: n.front, back: n.back }
    const images: Record<string, string> = {}
    for (const [f, side] of [
      ['frontImage', 'front'],
      ['backImage', 'back'],
    ] as const) {
      const id = n[f]
      if (!id) continue
      fields[f] = id
      const img = await store.get<ImageRecord>('images', id)
      if (img) images[side] = imageUrl(img)
    }
    return {
      id: n.id,
      deckId: n.deckId,
      style: n.style,
      fields,
      images,
      tags: [...n.tags],
      cards: [...n.cards].sort((a, b) => a.template - b.template).map((c) => publicCard(n, c)),
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    }
  }

  async function adjustCount(d: DeckRecord, delta: number) {
    if (!delta) return
    const fresh = await store.get<DeckRecord>('decks', d.id)
    if (fresh) await store.put('decks', { ...fresh, cardCount: fresh.cardCount + delta })
  }

  /** Images must have been uploaded to this workspace first (as media.keep). */
  async function keepImages(wsId: string, ids: string[]) {
    for (const id of ids) {
      const img = await store.get<ImageRecord>('images', id)
      if (!img || img.workspaceId !== wsId) throw new Refused('invalid_image', 400)
    }
  }

  async function dropImages(ids: string[]) {
    for (const id of ids) {
      await store.delete('images', id)
      const url = urls.get(id)
      if (url) URL.revokeObjectURL(url)
      urls.delete(id)
    }
  }

  // ---------------------------------------------------------------- workspaces

  async function allWorkspaces() {
    const items = await store.all<WorkspaceRecord>('workspaces')
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.addedAt - b.addedAt)
  }

  async function createWorkspace(rawName: unknown) {
    const name = cleanName(rawName, 'invalid_name', 60)
    if ((await store.all('workspaces')).length >= MAX_WORKSPACES)
      throw new Refused('workspace_limit', 409)
    const t = now()
    const ws: WorkspaceRecord = { id: newId(), name, createdAt: t, updatedAt: t, addedAt: stamp() }
    await store.put('workspaces', ws)
    return ws
  }

  /** The starter workspaces, once per device (as starter.seed). */
  async function seed() {
    if (await store.get('meta', 'starter')) return
    await store.put('meta', { id: 'starter', value: now() })
    const taken = new Set((await store.all<WorkspaceRecord>('workspaces')).map((w) => fold(w.name)))
    for (const sw of STARTER) {
      if (taken.has(fold(sw.name))) continue
      const ws = await createWorkspace(sw.name)
      for (const sd of sw.decks) {
        const d = await createDeck(ws.id, { name: sd.name, description: sd.description })
        await addNotes(
          ws.id,
          d,
          sd.cards.map(([front, back]) => ({ style: 'basic', fields: { front, back } })),
          false,
        )
      }
    }
  }

  async function deleteWorkspace(wsId: string) {
    await workspace(wsId)
    const notes = await store.where<NoteRecord>('notes', 'workspaceId', wsId)
    const decks = await store.where<DeckRecord>('decks', 'workspaceId', wsId)
    const images = await store.where<ImageRecord>('images', 'workspaceId', wsId)
    for (const n of notes) await store.delete('notes', n.id)
    await dropImages(images.map((i) => i.id))
    for (const d of decks) await store.delete('decks', d.id)
    await store.delete('workspaces', wsId)
    return { decks: decks.length, cards: notes.reduce((a, n) => a + n.cards.length, 0) }
  }

  async function setRepetition(wsId: string, body: Record<string, unknown>) {
    const repetition = cleanRepetition(body)
    await workspace(wsId)
    const targets = body.everyWorkspace === true ? await allWorkspaces() : [await workspace(wsId)]
    const t = now()
    for (const w of targets) await store.put('workspaces', { ...w, repetition, updatedAt: t })
    return {
      workspace: publicWorkspace({ ...(await workspace(wsId)) }),
      updated: targets.length,
    }
  }

  // ---------------------------------------------------------------- decks

  async function createDeck(wsId: string, body: Record<string, unknown>) {
    await workspace(wsId)
    const name = cleanName(body.name, 'invalid_deck_name', 100)
    const description = cleanDescription(body.description)
    const existing = await store.where<DeckRecord>('decks', 'workspaceId', wsId)
    if (existing.length >= MAX_DECKS) throw new Refused('deck_limit', 409)
    if (existing.some((d) => fold(d.name) === fold(name))) throw new Refused('deck_name_taken', 409)
    const t = now()
    const d: DeckRecord = {
      id: newId(),
      workspaceId: wsId,
      name,
      description,
      cardCount: 0,
      createdAt: t,
      updatedAt: t,
    }
    await store.put('decks', d)
    return d
  }

  async function updateDeck(wsId: string, deckId: string, body: Record<string, unknown>) {
    const d = await deck(wsId, deckId)
    const next = { ...d }
    let changed = false
    if ('name' in body) {
      const name = cleanName(body.name, 'invalid_deck_name', 100)
      if (fold(name) !== fold(d.name)) {
        const others = await store.where<DeckRecord>('decks', 'workspaceId', wsId)
        if (others.some((o) => o.id !== d.id && fold(o.name) === fold(name)))
          throw new Refused('deck_name_taken', 409)
      }
      next.name = name
      changed = true
    }
    if ('description' in body) {
      next.description = cleanDescription(body.description)
      changed = true
    }
    if (!changed) throw new Refused('invalid_request', 400)
    next.updatedAt = now()
    await store.put('decks', next)
    return next
  }

  // ---------------------------------------------------------------- notes

  function noteRecord(wsId: string, deckId: string, content: NoteContent): NoteRecord {
    const t = now()
    return {
      id: newId(),
      workspaceId: wsId,
      deckId,
      ...content,
      cards: templates(content).map(newCard),
      addedAt: stamp(),
      createdAt: t,
      updatedAt: t,
    }
  }

  /** Add several notes, all or nothing (import, and the starter decks). */
  async function addNotes(wsId: string, d: DeckRecord, rows: unknown[], checkImages = true) {
    const contents = rows.map((r) =>
      cleanNote(r && typeof r === 'object' ? (r as Record<string, unknown>) : {}),
    )
    const ids = contents.flatMap(imageIds)
    if (new Set(ids).size !== ids.length) throw new Refused('invalid_image', 400)
    if (checkImages) await keepImages(wsId, ids)
    const records = contents.map((c) => noteRecord(wsId, d.id, c))
    for (const r of records) await store.put('notes', r)
    const cards = records.reduce((a, r) => a + r.cards.length, 0)
    await adjustCount(d, cards)
    return { notes: records.length, cards }
  }

  async function listNotes(wsId: string, deckId: string) {
    await deck(wsId, deckId)
    const notes = await store.where<NoteRecord>('notes', 'deckId', deckId)
    notes.sort((a, b) => b.addedAt - a.addedAt)
    return Promise.all(notes.map(publicNote))
  }

  async function createNote(wsId: string, deckId: string, body: Record<string, unknown>) {
    const d = await deck(wsId, deckId)
    const content = cleanNote(body)
    await keepImages(wsId, imageIds(content))
    const n = noteRecord(wsId, deckId, content)
    await store.put('notes', n)
    await adjustCount(d, n.cards.length)
    return publicNote(n)
  }

  async function updateNote(
    wsId: string,
    deckId: string,
    noteId: string,
    body: Record<string, unknown>,
  ) {
    const d = await deck(wsId, deckId)
    const cur = await note(d, noteId)
    const content = cleanNote(body, cur)
    const oldImages = imageIds(cur)
    await keepImages(
      wsId,
      imageIds(content).filter((i) => !oldImages.includes(i)),
    )
    const wanted = templates(content)
    // Cloze cards and front/back cards ask different things: switching replaces the cards.
    const kept =
      (cur.style === 'cloze') !== (content.style === 'cloze')
        ? []
        : cur.cards.filter((c) => wanted.includes(c.template))
    const have = new Set(kept.map((c) => c.template))
    const added = wanted.filter((t) => !have.has(t)).map(newCard)
    const next: NoteRecord = { ...cur, ...content, cards: [...kept, ...added], updatedAt: now() }
    await store.put('notes', next)
    await dropImages(oldImages.filter((i) => !imageIds(content).includes(i)))
    await adjustCount(d, next.cards.length - cur.cards.length)
    return publicNote(next)
  }

  async function deleteNote(wsId: string, deckId: string, noteId: string) {
    const d = await deck(wsId, deckId)
    const n = await note(d, noteId)
    await store.delete('notes', n.id)
    await dropImages(imageIds(n))
    await adjustCount(d, -n.cards.length)
  }

  // ---------------------------------------------------------------- study

  async function answer(
    wsId: string,
    deckId: string,
    cardId: string,
    body: Record<string, unknown>,
  ) {
    const again = body.again
    if (typeof again !== 'boolean') throw new Refused('invalid_rating', 400)
    const d = await deck(wsId, deckId)
    const m = /^([0-9a-f]{32})-(\d{1,2})$/.exec(cardId)
    if (!m) throw new Refused('card_not_found', 404)
    const n = await store.get<NoteRecord>('notes', m[1]!)
    const card = n?.deckId === d.id ? n.cards.find((c) => c.template === Number(m[2])) : undefined
    if (!n || !card) throw new Refused('card_not_found', 404)
    const needsWorkBefore = card.needsWork
    const streakBefore = card.streak
    if (body.undo === true) {
      const restore = body.streakBefore ?? 0
      if (typeof restore !== 'number' || !Number.isInteger(restore) || restore < 0)
        throw new Refused('invalid_request', 400)
      card.needsWork = body.needsWorkBefore === true
      card.streak = restore
      if (again && card.misses > 0) card.misses -= 1
    } else {
      card.needsWork = again
      card.streak = again ? 0 : streakBefore + 1
      if (again) card.misses += 1
    }
    await store.put('notes', n)
    return { card: publicCard(n, card), needsWorkBefore, streakBefore }
  }

  /** As notes.move_deck: the deck, its notes, progress and images go to another workspace. */
  async function moveDeck(wsId: string, deckId: string, body: Record<string, unknown>) {
    const to = typeof body.workspaceId === 'string' ? body.workspaceId : ''
    if (!to) throw new Refused('invalid_workspace', 400)
    await workspace(to)
    const d = await deck(wsId, deckId)
    if (to === wsId) return d
    const existing = await store.where<DeckRecord>('decks', 'workspaceId', to)
    if (existing.length >= MAX_DECKS) throw new Refused('deck_limit', 409)
    const taken = (name: string) => existing.some((e) => fold(e.name) === fold(name))
    let name = d.name
    for (let n = 2; taken(name); n++) name = `${d.name.slice(0, 100 - ` (${n})`.length)} (${n})`
    for (const n of await store.where<NoteRecord>('notes', 'deckId', deckId)) {
      for (const id of [n.frontImage, n.backImage]) {
        const img = id ? await store.get<ImageRecord>('images', id) : undefined
        if (img) await store.put('images', { ...img, workspaceId: to })
      }
      await store.put('notes', { ...n, workspaceId: to })
    }
    const moved: DeckRecord = { ...d, workspaceId: to, name, updatedAt: now() }
    await store.put('decks', moved)
    return moved
  }

  async function reset(wsId: string, deckId: string) {
    await deck(wsId, deckId)
    let cleared = 0
    for (const n of await store.where<NoteRecord>('notes', 'deckId', deckId)) {
      const changed = n.cards.filter((c) => c.needsWork || c.misses || c.streak)
      if (!changed.length) continue
      cleared += changed.length
      for (const c of n.cards) Object.assign(c, { needsWork: false, misses: 0, streak: 0 })
      await store.put('notes', n)
    }
    return { cleared }
  }

  // ---------------------------------------------------------------- images

  async function newUpload(wsId: string, type: unknown) {
    await workspace(wsId)
    if (typeof type !== 'string' || !IMAGE_TYPES.includes(type))
      throw new Refused('invalid_image', 400)
    const id = newId()
    return { id, url: `${base}/upload/${wsId}/${id}`, fields: {} }
  }

  async function receiveUpload(wsId: string, imageId: string, body: unknown) {
    const file = body instanceof FormData ? body.get('file') : null
    if (!(file instanceof Blob) || !ID.test(imageId)) throw new Refused('upload_failed', 400)
    await workspace(wsId)
    await store.put('images', { id: imageId, workspaceId: wsId, blob: file } satisfies ImageRecord)
    return {}
  }

  // ---------------------------------------------------------------- routes

  type Handler = (p: string[], body: Record<string, unknown>, raw: unknown) => Promise<unknown>
  const S = '([^/]+)'
  const D = `/workspaces/${S}/decks/${S}`
  const routes: [string, RegExp, number, Handler][] = [
    [
      'GET',
      /^\/workspaces$/,
      200,
      async () => {
        await seed()
        return { workspaces: (await allWorkspaces()).map(publicWorkspace) }
      },
    ],
    [
      'POST',
      /^\/workspaces$/,
      201,
      async (_, b) => ({ workspace: publicWorkspace(await createWorkspace(b.name)) }),
    ],
    [
      'GET',
      new RegExp(`^/workspaces/${S}$`),
      200,
      async ([w]) => ({ workspace: publicWorkspace(await workspace(w!)) }),
    ],
    [
      'PATCH',
      new RegExp(`^/workspaces/${S}$`),
      200,
      async ([w], b) => {
        const name = cleanName(b.name, 'invalid_name', 60)
        const ws = { ...(await workspace(w!)), name, updatedAt: now() }
        await store.put('workspaces', ws)
        return { workspace: publicWorkspace(ws) }
      },
    ],
    [
      'DELETE',
      new RegExp(`^/workspaces/${S}$`),
      200,
      async ([w]) => ({ status: 'deleted', ...(await deleteWorkspace(w!)) }),
    ],
    ['PUT', new RegExp(`^/workspaces/${S}/repetition$`), 200, ([w], b) => setRepetition(w!, b)],
    [
      'POST',
      new RegExp(`^/workspaces/${S}/images$`),
      201,
      async ([w], b) => ({ upload: await newUpload(w!, b.type) }),
    ],
    [
      'POST',
      new RegExp(`^/upload/${S}/${S}$`),
      204,
      ([w, i], _, raw) => receiveUpload(w!, i!, raw),
    ],
    [
      'POST',
      new RegExp(`^/workspaces/${S}/images/${S}/check$`),
      200,
      async ([w, i]) => {
        await keepImages(w!, [cleanImage(i) ?? ''])
        return { status: 'ok' }
      },
    ],
    [
      'GET',
      new RegExp(`^/workspaces/${S}/decks$`),
      200,
      async ([w]) => {
        await workspace(w!)
        const decks = await store.where<DeckRecord>('decks', 'workspaceId', w!)
        decks.sort((a, b) => fold(a.name).localeCompare(fold(b.name)))
        return { decks: decks.map(publicDeck) }
      },
    ],
    [
      'POST',
      new RegExp(`^/workspaces/${S}/decks$`),
      201,
      async ([w], b) => ({ deck: publicDeck(await createDeck(w!, b)) }),
    ],
    [
      'GET',
      new RegExp(`^${D}$`),
      200,
      async ([w, d]) => ({ deck: publicDeck(await deck(w!, d!)) }),
    ],
    [
      'PATCH',
      new RegExp(`^${D}$`),
      200,
      async ([w, d], b) => ({ deck: publicDeck(await updateDeck(w!, d!, b)) }),
    ],
    [
      'GET',
      new RegExp(`^${D}/notes$`),
      200,
      async ([w, d]) => ({ notes: await listNotes(w!, d!) }),
    ],
    [
      'POST',
      new RegExp(`^${D}/notes$`),
      201,
      async ([w, d], b) => ({ note: await createNote(w!, d!, b) }),
    ],
    [
      'POST',
      new RegExp(`^${D}/notes/import$`),
      201,
      async ([w, d], b) => {
        const dk = await deck(w!, d!)
        const rows = b.notes
        if (!Array.isArray(rows) || !rows.length || rows.length > MAX_IMPORT)
          throw new Refused('invalid_import', 400)
        return addNotes(w!, dk, rows)
      },
    ],
    [
      'GET',
      new RegExp(`^${D}/notes/${S}$`),
      200,
      async ([w, d, n]) => ({ note: await publicNote(await note(await deck(w!, d!), n!)) }),
    ],
    [
      'PATCH',
      new RegExp(`^${D}/notes/${S}$`),
      200,
      async ([w, d, n], b) => ({ note: await updateNote(w!, d!, n!, b) }),
    ],
    [
      'DELETE',
      new RegExp(`^${D}/notes/${S}$`),
      200,
      async ([w, d, n]) => {
        await deleteNote(w!, d!, n!)
        return { status: 'deleted' }
      },
    ],
    ['POST', new RegExp(`^${D}/reset$`), 200, ([w, d]) => reset(w!, d!)],
    [
      'POST',
      new RegExp(`^${D}/move$`),
      200,
      async ([w, d], b) => ({ deck: publicDeck(await moveDeck(w!, d!, b)) }),
    ],
    ['POST', new RegExp(`^${D}/cards/${S}/answer$`), 200, ([w, d, c], b) => answer(w!, d!, c!, b)],
    [
      'POST',
      new RegExp(`^${D}/cards/${S}/grade$`),
      503,
      async () => {
        // Claude checks typed answers for accounts only.
        throw new Refused('grading_unavailable', 503)
      },
    ],
  ]

  async function handle(method: string, path: string, raw: unknown) {
    for (const [m, pattern, status, fn] of routes) {
      const match = pattern.exec(path)
      if (!match || m !== method) continue
      let body: Record<string, unknown> = {}
      if (typeof raw === 'string') {
        try {
          body = JSON.parse(raw) as Record<string, unknown>
        } catch {
          return { status: 400, body: { error: 'invalid_request' } }
        }
      }
      try {
        const params = match.slice(1).map(decodeURIComponent)
        return { status, body: await fn(params, body ?? {}, raw) }
      } catch (err) {
        if (err instanceof Refused) return { status: err.status, body: { error: err.code } }
        throw err
      }
    }
    return { status: 404, body: { error: 'not_found', path } }
  }

  /** fetch(), for URLs starting with `base`. */
  return async function deviceFetch(input: string | URL | Request, init: RequestInit = {}) {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith(base)) throw new TypeError(`Not a device URL: ${url}`)
    const res = await handle(init.method ?? 'GET', url.slice(base.length), init.body)
    return new Response(res.status === 204 ? null : JSON.stringify(res.body), {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
