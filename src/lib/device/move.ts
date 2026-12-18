// Moving the decks saved on this device into the account just signed in to. Each deck becomes
// a deck in the account's workspace of the same name (made if missing), its images uploaded and
// checked like any other. A deck already in the account with the same cards (the starter decks)
// is left out. Each deck leaves the device once it's in the account, so if moving stops partway,
// starting again picks up where it left off. Study progress (needs work, streaks) stays behind.

import {
  ApiError,
  checkImage,
  createDeck,
  createImageUpload,
  createWorkspace,
  importNotes,
  listDecks,
  listNotes,
  listWorkspaces,
  uploadImage,
  type ImageType,
  type Note,
  type NoteInput,
} from '../api'
import { freeName } from '../deckFile'
import { clearDevice, deviceStore, DEVICE_TOKEN, removeDeviceDeck } from '.'
import type { ImageRecord } from './server'
import type { DeviceStore } from './store'

export interface MoveProgress {
  /** Decks done (moved or left out) and the total. */
  done: number
  total: number
}

export interface MoveResult {
  moved: number
  /** Decks the account already had, card for card. */
  skipped: number
  cards: number
  /** Images the account's image check refused; their cards came without them. */
  imagesRefused: number
}

const CHUNK = 50

/** The same cards, ignoring order and images. */
function sameCards(a: Note[], b: Note[]): boolean {
  const key = (n: Note) => `${n.style}\u0000${n.fields.front}\u0000${n.fields.back}`
  const ka = a.map(key).sort()
  const kb = b.map(key).sort()
  return ka.length === kb.length && ka.every((k, i) => k === kb[i])
}

export async function moveDeviceDecks(
  token: string,
  onProgress: (p: MoveProgress) => void = () => {},
  fetchImpl: typeof fetch = fetch,
  store: DeviceStore = deviceStore(),
): Promise<MoveResult> {
  const result: MoveResult = { moved: 0, skipped: 0, cards: 0, imagesRefused: 0 }
  const device = (await listWorkspaces(DEVICE_TOKEN)).workspaces
  const plan = await Promise.all(
    device.map(async (ws) => ({ ws, decks: (await listDecks(DEVICE_TOKEN, ws.id)).decks })),
  )
  const total = plan.reduce((a, p) => a + p.decks.length, 0)
  onProgress({ done: 0, total })
  const account = (await listWorkspaces(token, fetchImpl)).workspaces
  let done = 0

  for (const { ws, decks } of plan) {
    if (!decks.length) continue
    let target = account.find((w) => w.name.toLowerCase() === ws.name.toLowerCase())
    if (!target) {
      target = (await createWorkspace(token, ws.name, fetchImpl)).workspace
      account.push(target)
    }
    const targetDecks = (await listDecks(token, target.id, fetchImpl)).decks
    for (const deck of decks) {
      const notes = (await listNotes(DEVICE_TOKEN, ws.id, deck.id)).notes.reverse() // oldest first
      const twin = targetDecks.find((d) => d.name.toLowerCase() === deck.name.toLowerCase())
      if (twin && sameCards(notes, (await listNotes(token, target.id, twin.id, fetchImpl)).notes)) {
        result.skipped += 1
      } else {
        const name = freeName(
          deck.name,
          targetDecks.map((d) => d.name),
        )
        const made = (
          await createDeck(token, target.id, { name, description: deck.description }, fetchImpl)
        ).deck
        targetDecks.push(made)
        for (let i = 0; i < notes.length; i += CHUNK) {
          const inputs: NoteInput[] = []
          for (const n of notes.slice(i, i + CHUNK)) {
            inputs.push({
              style: n.style,
              fields: {
                front: n.fields.front,
                back: n.fields.back,
                frontImage: await moveImage(n.fields.frontImage, target.id),
                backImage: await moveImage(n.fields.backImage, target.id),
              },
              tags: n.tags,
            })
          }
          if (inputs.length)
            result.cards += (await importNotes(token, target.id, made.id, inputs, fetchImpl)).cards
        }
        result.moved += 1
      }
      await removeDeviceDeck(deck.id, store)
      onProgress({ done: ++done, total })
    }
  }
  await clearDevice(store)
  return result

  /** Upload one image to the account; null if it's missing or the check refuses it. */
  async function moveImage(id: string | undefined, workspaceId: string): Promise<string | null> {
    if (!id) return null
    const img = await store.get<ImageRecord>('images', id)
    if (!img) return null
    const type: ImageType = img.blob.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const { upload } = await createImageUpload(token, workspaceId, type, fetchImpl)
    await uploadImage(upload, img.blob, fetchImpl)
    try {
      await checkImage(token, workspaceId, upload.id, fetchImpl)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'image_not_allowed') {
        result.imagesRefused += 1
        return null
      }
      throw err
    }
    return upload.id
  }
}
