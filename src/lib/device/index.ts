// Device-only Maple: using the app without an account. Everything stays in this browser.
// API calls made with DEVICE_TOKEN go to the in-browser server (server.ts) instead of AWS.

import { DEVICE_BASE, deviceServer, type DeviceServerOptions } from './server'
import { indexedDbStore, type DeviceStore } from './store'

/** The access token device-only calls carry; the request helper sends them to this device. */
export const DEVICE_TOKEN = 'device'
export { DEVICE_BASE }

let store: DeviceStore | null = null
let server: ReturnType<typeof deviceServer> | null = null

export function deviceStore(): DeviceStore {
  return (store ??= indexedDbStore())
}

/** fetch() for this device's data. */
export function deviceFetch(input: string | URL | Request, init?: RequestInit) {
  server ??= deviceServer(deviceStore())
  return server(input, init)
}

/** Tests: use this store (and options) in place of IndexedDB. */
export function setDeviceStore(s: DeviceStore, options?: DeviceServerOptions) {
  store = s
  server = deviceServer(s, options)
}

/** Forget one deck saved on this device: its notes, their images, and the deck. */
export async function removeDeviceDeck(deckId: string, s: DeviceStore = deviceStore()) {
  const notes = await s.where<{ id: string; frontImage?: string; backImage?: string }>(
    'notes',
    'deckId',
    deckId,
  )
  for (const n of notes) {
    for (const img of [n.frontImage, n.backImage]) if (img) await s.delete('images', img)
    await s.delete('notes', n.id)
  }
  await s.delete('decks', deckId)
}

/** How much is saved on this device: decks and cards. */
export async function deviceSummary(s: DeviceStore = deviceStore()) {
  const decks = await s.all<{ cardCount: number }>('decks')
  return { decks: decks.length, cards: decks.reduce((a, d) => a + Math.max(d.cardCount, 0), 0) }
}

/** Erase everything saved on this device. */
export async function clearDevice(s: DeviceStore = deviceStore()) {
  await s.clear()
}
