import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  answerCard,
  createDeck,
  createImageUpload,
  createNote,
  createWorkspace,
  deleteNote,
  deleteWorkspace,
  gradeAnswer,
  importNotes,
  moveDeck,
  listDecks,
  listNotes,
  listWorkspaces,
  resetDeck,
  setRepetition,
  updateDeck,
  updateNote,
  uploadImage,
} from '../api'
import { DEVICE_TOKEN as T, deviceSummary, setDeviceStore } from '../device'
import { moveDeviceDecks } from '../device/move'
import { deviceServer } from '../device/server'
import { memoryStore, type DeviceStore } from '../device/store'

const imageUrl = (img: { id: string }) => `blob:test/${img.id}`
let store: DeviceStore

beforeEach(() => {
  store = memoryStore()
  setDeviceStore(store, { imageUrl })
})
afterEach(() => vi.unstubAllEnvs())

async function refused(p: Promise<unknown>): Promise<string> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ApiError)
  return (err as ApiError).code
}

async function workspaceAndDeck(token = T, fetchImpl?: typeof fetch) {
  const { workspace } = await createWorkspace(token, 'Biology', fetchImpl)
  const { deck } = await createDeck(token, workspace.id, { name: 'Cells' }, fetchImpl)
  return { ws: workspace.id, deck: deck.id }
}

async function addImage(ws: string, token = T, fetchImpl?: typeof fetch) {
  const { upload } = await createImageUpload(token, ws, 'image/png', fetchImpl)
  await uploadImage(upload, new Blob(['png'], { type: 'image/png' }), fetchImpl)
  return upload.id
}

describe('Maple on this device', () => {
  it('moves a deck to another workspace, cards, progress and images too', async () => {
    const { ws, deck } = await workspaceAndDeck()
    const img = await addImage(ws)
    const { note } = await createNote(T, ws, deck, {
      fields: { front: 'Nucleus', back: 'x', backImage: img },
    })
    await answerCard(T, ws, deck, note.cards[0]!.id, { again: true })
    const { workspace: to } = await createWorkspace(T, 'Archive')
    await createDeck(T, to.id, { name: 'cells' })

    const { deck: moved } = await moveDeck(T, ws, deck, to.id)
    expect(moved).toMatchObject({ id: deck, workspaceId: to.id, name: 'Cells (2)', cardCount: 1 })
    expect((await listDecks(T, ws)).decks).toEqual([])
    const [n] = (await listNotes(T, to.id, deck)).notes
    expect(n!.cards[0]!.needsWork).toBe(true)
    expect(n!.images.back).toBeTruthy()
    await expect(moveDeck(T, to.id, deck, 'f'.repeat(32))).rejects.toMatchObject({
      code: 'workspace_not_found',
    })
  })

  it('starts with the starter workspaces, once', async () => {
    const first = (await listWorkspaces(T)).workspaces
    expect(first.map((w) => w.name)).toEqual([
      'English to Spanish',
      'English to Japanese',
      'Organic Chemistry',
    ])
    const decks = (await listDecks(T, first[0]!.id)).decks
    expect(decks.map((d) => [d.name, d.cardCount])).toEqual([
      ['Advanced', 10],
      ['Simple', 10],
    ])
    await deleteWorkspace(T, first[0]!.id)
    expect((await listWorkspaces(T)).workspaces.map((w) => w.name)).toEqual([
      'English to Japanese',
      'Organic Chemistry',
    ])
    expect(await deviceSummary(store)).toEqual({ decks: 4, cards: 38 })
  })

  it('makes the cards each style asks for, and keeps deck counts', async () => {
    const { ws, deck } = await workspaceAndDeck()
    expect(await refused(createDeck(T, ws, { name: 'cells' }))).toBe('deck_name_taken')
    const reversed = (
      await createNote(T, ws, deck, { style: 'basic_reversed', fields: { front: 'a', back: 'b' } })
    ).note
    expect(reversed.cards.map((c) => c.id)).toEqual([`${reversed.id}-0`, `${reversed.id}-1`])
    const cloze = (
      await createNote(T, ws, deck, {
        style: 'cloze',
        fields: { front: '{{c1::Mitochondria}} make {{c3::ATP::what}}', back: '' },
        tags: ['bio  cells', 'Bio'],
      })
    ).note
    expect(cloze.cards.map((c) => c.template)).toEqual([0, 2])
    expect(cloze.tags).toEqual(['bio_cells', 'Bio'])
    expect((await listDecks(T, ws)).decks[0]!.cardCount).toBe(4)

    // Cloze to basic: different cards.
    const basic = (
      await updateNote(T, ws, deck, cloze.id, { style: 'basic', fields: { back: 'energy' } })
    ).note
    expect(basic.cards.map((c) => c.template)).toEqual([0])
    expect((await listNotes(T, ws, deck)).notes.map((n) => n.id)).toEqual([cloze.id, reversed.id])
    await deleteNote(T, ws, deck, reversed.id)
    expect((await listDecks(T, ws)).decks[0]!.cardCount).toBe(1)

    expect(
      await refused(createNote(T, ws, deck, { style: 'cloze', fields: { front: '{{c1::}} x' } })),
    ).toBe('empty_cloze')
    expect(await refused(createNote(T, ws, deck, { fields: { front: ' ' } }))).toBe(
      'front_required',
    )
    expect(await refused(updateDeck(T, ws, 'f'.repeat(32), { name: 'x' }))).toBe('deck_not_found')
  })

  it('records answers, takes them back, and resets a deck', async () => {
    const { ws, deck } = await workspaceAndDeck()
    const note = (await createNote(T, ws, deck, { fields: { front: 'q', back: 'a' } })).note
    const id = note.cards[0]!.id
    expect((await answerCard(T, ws, deck, id, { again: false })).card.streak).toBe(1)
    const missed = await answerCard(T, ws, deck, id, { again: true })
    expect(missed.card).toMatchObject({ needsWork: true, misses: 1, streak: 0 })
    const undone = await answerCard(T, ws, deck, id, {
      again: true,
      undo: true,
      needsWorkBefore: missed.needsWorkBefore,
      streakBefore: missed.streakBefore,
    })
    expect(undone.card).toMatchObject({ needsWork: false, misses: 0, streak: 1 })
    expect(await resetDeck(T, ws, deck)).toEqual({ cleared: 1 })
    expect((await listNotes(T, ws, deck)).notes[0]!.cards[0]).toMatchObject({ streak: 0 })
  })

  it('keeps images on the device, with their notes', async () => {
    const { ws, deck } = await workspaceAndDeck()
    const img = await addImage(ws)
    const note = (await createNote(T, ws, deck, { fields: { front: '', frontImage: img } })).note
    expect(note.images.front).toBe(`blob:test/${img}`)
    expect(
      await refused(createNote(T, ws, deck, { fields: { front: 'x', backImage: 'a'.repeat(32) } })),
    ).toBe('invalid_image')
    await deleteNote(T, ws, deck, note.id)
    expect(await store.all('images')).toEqual([])
  })

  it('imports up to 50 notes, all or nothing', async () => {
    const { ws, deck } = await workspaceAndDeck()
    const row = (front: string) => ({ style: 'basic' as const, fields: { front, back: 'b' } })
    expect(await refused(importNotes(T, ws, deck, [row('ok'), row('')]))).toBe('front_required')
    expect((await listNotes(T, ws, deck)).notes).toEqual([])
    expect(await importNotes(T, ws, deck, [row('1'), row('2')])).toEqual({ notes: 2, cards: 2 })
    expect(await refused(importNotes(T, ws, deck, Array(51).fill(row('x'))))).toBe('invalid_import')
  })

  it('saves repetition settings, and has no Claude check', async () => {
    const { ws, deck } = await workspaceAndDeck()
    const rep = { againGap: 2, knownStreak: 4, knownRarest: 1 }
    expect((await setRepetition(T, ws, rep, true)).updated).toBe(1)
    expect(await refused(setRepetition(T, ws, { ...rep, againGap: 0 }))).toBe('invalid_repetition')
    expect(await refused(gradeAnswer(T, ws, deck, 'x-0', 'a'))).toBe('grading_unavailable')
  })
})

describe('moving device decks into an account', () => {
  // The account: another in-memory Maple, reached over "HTTP" like the real API.
  const accountStore = () => memoryStore()
  function account(s: DeviceStore) {
    vi.stubEnv('VITE_API_URL', 'http://account')
    return deviceServer(s, { base: 'http://account', imageUrl }) as typeof fetch
  }

  it('moves new decks with their images, leaves out ones the account has, and clears the device', async () => {
    await listWorkspaces(T) // the device's starter decks
    const { ws, deck } = await workspaceAndDeck()
    const img = await addImage(ws)
    await createNote(T, ws, deck, { fields: { front: 'Nucleus', back: 'x', backImage: img } })

    const acc = account(accountStore())
    const progress: number[] = []
    const result = await moveDeviceDecks('acc', (p) => progress.push(p.done), acc, store)
    expect(result).toEqual({ moved: 1, skipped: 6, cards: 1, imagesRefused: 0 })
    expect(progress).toEqual([0, 1, 2, 3, 4, 5, 6, 7])

    const accWs = (await listWorkspaces('acc', acc)).workspaces
    expect(accWs.map((w) => w.name)).toEqual([
      'English to Spanish',
      'English to Japanese',
      'Organic Chemistry',
      'Biology',
    ])
    const bio = accWs[3]!.id
    const cells = (await listDecks('acc', bio, acc)).decks[0]!
    const [moved] = (await listNotes('acc', bio, cells.id, acc)).notes
    expect(moved!.fields.front).toBe('Nucleus')
    expect(moved!.images.back).toMatch(/^blob:test\//)
    expect(await deviceSummary(store)).toEqual({ decks: 0, cards: 0 })
  })

  it('moves a changed deck under a new name', async () => {
    const spanish = (await listWorkspaces(T)).workspaces[0]!.id
    const simple = (await listDecks(T, spanish)).decks.find((d) => d.name === 'Simple')!
    await createNote(T, spanish, simple.id, { fields: { front: 'Cat', back: 'El gato' } })

    const acc = account(accountStore())
    const result = await moveDeviceDecks('acc', () => {}, acc, store)
    expect(result).toMatchObject({ moved: 1, skipped: 5, cards: 11 })
    const accSpanish = (await listWorkspaces('acc', acc)).workspaces[0]!.id
    expect((await listDecks('acc', accSpanish, acc)).decks.map((d) => d.name)).toEqual([
      'Advanced',
      'Simple',
      'Simple (2)',
    ])
  })
})
