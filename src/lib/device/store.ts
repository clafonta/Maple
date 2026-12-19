// Where device-only Maple keeps its data: IndexedDB in this browser, nowhere else.
// Every record has an `id`; decks, notes and images can be looked up by the workspace or
// deck they belong to. The in-memory store is for tests.

export type StoreName = 'workspaces' | 'decks' | 'notes' | 'images' | 'meta'
export type IndexName = 'workspaceId' | 'deckId'

export interface DeviceStore {
  get<T>(store: StoreName, id: string): Promise<T | undefined>
  put<T extends { id: string }>(store: StoreName, value: T): Promise<void>
  delete(store: StoreName, id: string): Promise<void>
  /** Records whose `index` property equals `value`. */
  where<T>(store: StoreName, index: IndexName, value: string): Promise<T[]>
  all<T>(store: StoreName): Promise<T[]>
  /** Forget everything. */
  clear(): Promise<void>
}

const STORES: StoreName[] = ['workspaces', 'decks', 'notes', 'images', 'meta']
const INDEXES: Partial<Record<StoreName, IndexName[]>> = {
  decks: ['workspaceId'],
  notes: ['workspaceId', 'deckId'],
  images: ['workspaceId'],
}

export function memoryStore(): DeviceStore {
  const data = new Map<StoreName, Map<string, unknown>>(STORES.map((s) => [s, new Map()]))
  // Stored values are copies, as in IndexedDB; blobs are kept as they are.
  const copy = <T>(v: T): T =>
    v instanceof Object
      ? (Object.fromEntries(
          Object.entries(v).map(([k, x]) => [k, x instanceof Blob ? x : structuredClone(x)]),
        ) as T)
      : v
  return {
    async get<T>(store: StoreName, id: string) {
      const v = data.get(store)!.get(id)
      return v === undefined ? undefined : copy(v as T)
    },
    async put(store, value) {
      data.get(store)!.set(value.id, copy(value))
    },
    async delete(store, id) {
      data.get(store)!.delete(id)
    },
    async where<T>(store: StoreName, index: IndexName, value: string) {
      return [...data.get(store)!.values()]
        .filter((v) => (v as Record<string, unknown>)[index] === value)
        .map((v) => copy(v as T))
    },
    async all<T>(store: StoreName) {
      return [...data.get(store)!.values()].map((v) => copy(v as T))
    },
    async clear() {
      for (const m of data.values()) m.clear()
    },
  }
}

const DB_NAME = 'maple-device'

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function indexedDbStore(): DeviceStore {
  let opening: Promise<IDBDatabase> | null = null
  const db = () =>
    (opening ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        for (const name of STORES) {
          const os = req.result.createObjectStore(name, { keyPath: 'id' })
          for (const index of INDEXES[name] ?? []) os.createIndex(index, index)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    }))
  const os = async (store: StoreName, mode: IDBTransactionMode) =>
    (await db()).transaction(store, mode).objectStore(store)
  return {
    async get<T>(store: StoreName, id: string) {
      return (await done((await os(store, 'readonly')).get(id))) as T | undefined
    },
    async put(store, value) {
      await done((await os(store, 'readwrite')).put(value))
    },
    async delete(store, id) {
      await done((await os(store, 'readwrite')).delete(id))
    },
    async where<T>(store: StoreName, index: IndexName, value: string) {
      return (await done((await os(store, 'readonly')).index(index).getAll(value))) as T[]
    },
    async all<T>(store: StoreName) {
      return (await done((await os(store, 'readonly')).getAll())) as T[]
    },
    async clear() {
      const tx = (await db()).transaction(STORES, 'readwrite')
      await Promise.all(STORES.map((s) => done(tx.objectStore(s).clear())))
    },
  }
}
