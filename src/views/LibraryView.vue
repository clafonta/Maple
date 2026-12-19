<script setup lang="ts">
// The Library: ready-made decks (lib/library) to search, preview and copy into a workspace:
// the ones built into the app plus the ones admins published (GET /library). Open to
// everyone; adding one without an account starts Maple on this device. The copy is an
// ordinary deck: change it, study it, delete it.
//
// With deckId (/library/<id>, the link Share gives) it shows just that deck with all its
// cards, to look through before adding it.
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Check, ChevronRight, LoaderCircle, Plus, Search, Share2, X } from '@lucide/vue'
import RubyText from '@/components/RubyText.vue'
import SelectField from '@/components/SelectField.vue'
import {
  ApiError,
  createDeck,
  createWorkspace,
  errorMessage,
  getLibrary,
  importNotes,
  listWorkspaces,
  unpublishDeck,
  type PublishedDeck,
  type Workspace,
} from '@/lib/api'
import { CLOZE, clozePlain } from '@/lib/cards'
import { authed, useAuth } from '@/lib/auth'
import {
  deckNameIn,
  searchLibrary,
  suggestedWorkspace,
  TOPICS,
  withPublished,
  type LibraryDeck,
  type Topic,
} from '@/lib/library'
import { useToast } from '@/lib/toast'

const props = defineProps<{ deckId?: string }>()

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const toast = useToast()

const query = ref(typeof route.query.q === 'string' ? route.query.q : '')
const topic = ref<Topic | null>(null)
// Keep the search in the address, so it can be shared and survives Back.
watch(query, (q) => {
  if (!props.deckId) void router.replace({ query: q.trim() ? { q } : {} })
})

// Published decks join the built-in ones when they arrive; if the API can't be reached, the
// built-in decks are still all there.
const published = ref<PublishedDeck[]>([])
/** Whether the published decks have arrived (or failed to). */
const loaded = ref(false)
onMounted(async () => {
  try {
    published.value = (await getLibrary()).decks
  } catch {
    // Offline or not configured: the built-in decks only.
  } finally {
    loaded.value = true
  }
})
const allDecks = computed(() => withPublished(published.value))
const matches = computed(() => searchLibrary(query.value, topic.value ?? undefined, allDecks.value))
/** A card as listed: question → answer. Cloze cards show their blanks, then the full text. */
function sides([front, back, style]: LibraryDeck['cards'][number]): [string, string] {
  return style === 'cloze' ? [front.replace(CLOZE, '[…]'), clozePlain(front)] : [front, back]
}

// Admins can take a published deck out of the Library here too.
const isAdmin = computed(() => auth.state.status === 'signed-in' && !!auth.state.account?.admin)
const removingId = ref<string | null>(null)
async function removePublished(deck: LibraryDeck) {
  if (removingId.value) return
  if (!window.confirm(`Remove “${deck.name}” from the Library? Copies people added stay theirs.`))
    return
  removingId.value = deck.id
  addError.value = null
  try {
    await authed((t) => unpublishDeck(t, deck.id))
    published.value = published.value.filter((d) => d.id !== deck.id)
    toast.success(`Removed “${deck.name}” from the Library.`)
  } catch (err) {
    addError.value = { id: deck.id, message: errorMessage(err) }
  } finally {
    removingId.value = null
  }
}
const searching = computed(() => !!query.value.trim() || !!topic.value)
// A link pasted with text after it (as the Mac's share sheet copied it; the address bar joins
// the lines, so the text runs into the id) still finds the deck: the longest deck id the link
// starts with, once the published decks are in. The address is then cleaned up.
const deckIdInLink = computed(() => {
  const id = props.deckId
  if (!id || allDecks.value.some((d) => d.id === id)) return id
  return allDecks.value
    .map((d) => d.id)
    .filter((known) => id.startsWith(known))
    .sort((x, y) => y.length - x.length)[0]
})
watch(
  [deckIdInLink, loaded],
  ([id]) => {
    if (id && id !== props.deckId)
      void router.replace({ name: 'library-deck', params: { deckId: id } })
  },
  { immediate: true },
)
/** The shared deck (/library/<id>), once it's known. */
const single = computed(() =>
  deckIdInLink.value ? allDecks.value.find((d) => d.id === deckIdInLink.value) : undefined,
)
/** Browsing (no search): the decks under their topics. One deck: just it. */
const groups = computed(() => {
  if (props.deckId)
    return single.value ? [{ topic: single.value.topic, decks: [{ deck: single.value }] }] : []
  return TOPICS.map((t) => ({
    topic: t,
    decks: matches.value.filter((m) => m.deck.topic === t),
  })).filter((g) => g.decks.length)
})

// The tab (and a shared link's preview, where the browser uses it) names the deck.
const pageTitle = document.title
watch(single, (deck) => (document.title = deck ? `${deck.name} · Maple Library` : pageTitle), {
  immediate: true,
})
onUnmounted(() => (document.title = pageTitle))

// ------------------------------------------------------------------ sharing
// A link to the deck's own page: the phone's share sheet where there is one, else copied.

async function share(deck: LibraryDeck) {
  const url = new URL(
    router.resolve({ name: 'library-deck', params: { deckId: deck.id } }).href,
    location.origin,
  ).href
  // Phones get the share sheet; computers copy the link. Only the link and the deck's name go
  // to the sheet: with any text, the Mac's Copy puts the text after the link too, and that
  // pasted in the address bar is no deck (the link's preview describes the deck instead).
  const data = { title: deck.name, url }
  const phone = matchMedia('(pointer: coarse)').matches
  if (phone && navigator.share && (!navigator.canShare || navigator.canShare(data))) {
    try {
      await navigator.share(data)
      return
    } catch (err) {
      if ((err as Error).name === 'AbortError') return // closed the share sheet
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    toast.success('Link copied. Anyone with it can look through the deck and add it.')
  } catch {
    window.prompt('Copy this link:', url)
  }
}

const PREVIEW = 6
/** How many cards a deck shows: all of them on its own page. */
const previewCount = computed(() => (props.deckId ? Infinity : PREVIEW))
const previewing = ref(new Set<string>())
const isPreviewing = (id: string) => !!props.deckId || previewing.value.has(id)
function togglePreview(id: string) {
  const s = new Set(previewing.value)
  if (!s.delete(id)) s.add(id)
  previewing.value = s
}

// ------------------------------------------------------------------ adding
// Add: one tap, into the General workspace (made the first time). "Add to…" picks the
// workspace instead. Without an account, adding starts Maple on this device, as the home
// page's "Start studying" does. Decks can be moved between workspaces later (the deck's ⋮).

const GENERAL = 'General'
const NEW = '__new__'
/** The deck whose "Add to…" picker is open. */
const choosing = ref<LibraryDeck | null>(null)
const workspaces = ref<Workspace[] | null>(null)
const target = ref('')
/** The deck being added right now. */
const busyId = ref<string | null>(null)
const addError = ref<{ id: string; message: string } | null>(null)
/** Decks added this visit: where they went, for an Open link. */
const added = ref(new Map<string, { wsId: string; deckId: string; wsName: string }>())

async function ensureWorkspaces(): Promise<Workspace[]> {
  if (auth.state.status !== 'signed-in' && auth.state.status !== 'device') auth.startDevice()
  workspaces.value ??= (await authed((t) => listWorkspaces(t))).workspaces
  return workspaces.value
}

const byName = (list: Workspace[], name: string) =>
  list.find((w) => w.name.toLowerCase() === name.toLowerCase())

async function workspaceNamed(name: string): Promise<Workspace> {
  const list = await ensureWorkspaces()
  const found = byName(list, name)
  if (found) return found
  const { workspace } = await authed((t) => createWorkspace(t, name))
  workspaces.value = [...list, workspace]
  return workspace
}

/** Copy the deck into the workspace; a name already there gets " (2)", " (3)"… */
async function copyInto(deck: LibraryDeck, ws: Workspace) {
  const base = deckNameIn(deck, ws.name)
  let made
  for (let n = 1; !made; n++) {
    const name = n === 1 ? base : `${base} (${n})`
    try {
      made = (await authed((t) => createDeck(t, ws.id, { name, description: deck.description })))
        .deck
    } catch (err) {
      if (!(err instanceof ApiError && err.code === 'deck_name_taken') || n >= 20) throw err
    }
  }
  const notes = deck.cards.map(([front, back, style]) => ({
    style: style ?? ('basic' as const),
    fields: { front, back },
  }))
  for (let i = 0; i < notes.length; i += 50)
    await authed((t) => importNotes(t, ws.id, made.id, notes.slice(i, i + 50)))
  added.value = new Map(added.value).set(deck.id, { wsId: ws.id, deckId: made.id, wsName: ws.name })
  const where = auth.state.status === 'device' ? ' (saved in this browser)' : ''
  toast.success(`Added “${deck.name}” to ${ws.name}${where}.`)
}

async function run(deck: LibraryDeck, pick: () => Promise<Workspace>) {
  if (busyId.value) return
  busyId.value = deck.id
  addError.value = null
  try {
    await copyInto(deck, await pick())
    choosing.value = null
  } catch (err) {
    addError.value = { id: deck.id, message: errorMessage(err) }
  } finally {
    busyId.value = null
  }
}

/** Add: straight into General. */
function quickAdd(deck: LibraryDeck) {
  void run(deck, () => workspaceNamed(GENERAL))
}

/** Add to…: open the picker, set to the workspace the deck belongs in (made if needed). */
async function openPicker(deck: LibraryDeck) {
  choosing.value = deck
  addError.value = null
  try {
    const list = await ensureWorkspaces()
    target.value = byName(list, suggestedWorkspace(deck))?.id ?? NEW
  } catch (err) {
    addError.value = { id: deck.id, message: errorMessage(err) }
  }
}

function addChosen(deck: LibraryDeck) {
  void run(deck, async () =>
    target.value === NEW
      ? workspaceNamed(suggestedWorkspace(deck))
      : workspaces.value!.find((w) => w.id === target.value)!,
  )
}

const chip =
  'rounded-full border px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-500'
const chipOn =
  'border-butter-300 bg-butter-200 text-butter-950 dark:border-butter-300 dark:bg-butter-300'
const chipOff =
  'border-stone-200 bg-white text-stone-600 hover:border-butter-300 hover:text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:text-stone-100'
const primary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-butter-400 px-4 py-2 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200'
const secondary =
  'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-stone-600 transition hover:bg-butter-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'
</script>

<template>
  <div class="pt-6">
    <!-- One shared deck -->
    <template v-if="deckId">
      <nav
        class="flex items-center gap-1 text-sm text-stone-500 dark:text-stone-400"
        aria-label="Breadcrumb"
      >
        <RouterLink to="/library" class="hover:text-stone-800 dark:hover:text-stone-100">
          Library
        </RouterLink>
        <template v-if="single">
          <ChevronRight class="size-4 shrink-0" aria-hidden="true" />
          <span>{{ single.topic }}</span>
        </template>
      </nav>
      <LoaderCircle
        v-if="!single && !loaded"
        class="mt-10 size-6 animate-spin text-butter-600"
        aria-label="Loading"
      />
      <div v-else-if="!single" class="mt-10 text-center text-stone-600 dark:text-stone-400">
        <h1 class="text-xl font-semibold text-stone-800 dark:text-stone-100">
          That deck isn’t in the Library
        </h1>
        <p class="mt-2">It may have been taken out.</p>
        <RouterLink to="/library" :class="[primary, 'mt-6']">See every deck</RouterLink>
      </div>
    </template>

    <template v-else>
      <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">Library</h1>
      <p class="mt-1 text-stone-600 dark:text-stone-400">
        Ready-made decks. Add one and it’s yours to study and change: it goes to General, or choose
        a workspace with Add to….
      </p>

      <div class="relative mt-6">
        <Search
          class="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-stone-400"
          aria-hidden="true"
        />
        <label for="library-search" class="sr-only">Search the Library</label>
        <input
          id="library-search"
          v-model="query"
          type="search"
          autocomplete="off"
          placeholder="Search decks and cards"
          class="w-full rounded-2xl border border-stone-200 bg-white py-3 pr-4 pl-12 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20"
        />
      </div>

      <div class="mt-4 flex flex-wrap gap-2" role="group" aria-label="Topics">
        <button
          type="button"
          :class="[chip, topic === null ? chipOn : chipOff]"
          :aria-pressed="topic === null"
          @click="topic = null"
        >
          All topics
        </button>
        <button
          v-for="t in TOPICS"
          :key="t"
          type="button"
          :class="[chip, topic === t ? chipOn : chipOff]"
          :aria-pressed="topic === t"
          @click="topic = topic === t ? null : t"
        >
          {{ t }}
        </button>
      </div>

      <p
        v-if="searching"
        class="mt-6 text-sm text-stone-500 dark:text-stone-400"
        role="status"
        aria-live="polite"
      >
        {{ matches.length }} {{ matches.length === 1 ? 'deck' : 'decks' }}
      </p>
      <p v-if="!matches.length" class="mt-10 text-center text-stone-500 dark:text-stone-400">
        Nothing matches “{{ query.trim() }}”.
        <button
          type="button"
          class="font-medium underline underline-offset-4"
          @click="((query = ''), (topic = null))"
        >
          Show every deck
        </button>
      </p>
    </template>

    <section
      v-for="g in groups"
      :key="g.topic"
      :class="deckId ? 'mt-4' : 'mt-8'"
      :aria-labelledby="deckId ? undefined : `topic-${g.topic}`"
    >
      <h2
        v-if="!deckId"
        :id="`topic-${g.topic}`"
        class="text-sm font-semibold tracking-wide text-butter-700 uppercase dark:text-butter-300"
      >
        {{ g.topic }}
      </h2>
      <ul :class="['mt-3 grid grid-cols-1 gap-3', deckId ? '' : 'md:grid-cols-2']">
        <li
          v-for="{ deck, card } in g.decks"
          :key="deck.id"
          class="flex min-w-0 flex-col rounded-2xl border border-butter-100 bg-white/70 p-5 dark:border-stone-800 dark:bg-stone-900/60"
        >
          <h1 v-if="deckId" class="text-2xl font-semibold tracking-tight">{{ deck.name }}</h1>
          <h3 v-else class="font-semibold">
            <RouterLink
              :to="{ name: 'library-deck', params: { deckId: deck.id } }"
              class="hover:underline hover:underline-offset-4"
            >
              {{ deck.name }}
            </RouterLink>
          </h3>
          <p class="mt-1 text-sm text-stone-600 dark:text-stone-400">{{ deck.description }}</p>
          <p class="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {{ deck.cards.length }} cards
          </p>
          <p
            v-if="card"
            class="mt-2 truncate rounded-lg bg-butter-50 px-2.5 py-1.5 text-sm dark:bg-stone-800/60"
          >
            <span class="text-stone-500 dark:text-stone-400">Card:</span>
            <RubyText :text="sides(card)[0]" /> → <RubyText :text="sides(card)[1]" />
          </p>

          <ul
            v-if="isPreviewing(deck.id)"
            class="mt-3 divide-y divide-stone-100 rounded-xl border border-stone-100 text-sm dark:divide-stone-800 dark:border-stone-800"
            :class="deckId ? 'order-last mt-5' : ''"
            :aria-label="`Cards in ${deck.name}`"
          >
            <li
              v-for="(c, i) in deck.cards.slice(0, previewCount)"
              :key="i"
              class="grid grid-cols-2 gap-3 px-3 py-2"
            >
              <span class="min-w-0 break-words"><RubyText :text="sides(c)[0]" /></span>
              <span class="min-w-0 font-medium break-words"><RubyText :text="sides(c)[1]" /></span>
            </li>
            <li
              v-if="deck.cards.length > previewCount"
              class="px-3 py-2 text-xs text-stone-500 dark:text-stone-400"
            >
              and {{ deck.cards.length - previewCount }} more ·
              <RouterLink
                :to="{ name: 'library-deck', params: { deckId: deck.id } }"
                class="font-medium underline underline-offset-4"
                >See all</RouterLink
              >
            </li>
          </ul>

          <!-- Add to… : pick the workspace -->
          <div
            v-if="choosing?.id === deck.id"
            class="mt-4 rounded-xl border border-butter-200 bg-butter-50/60 p-4 dark:border-stone-700 dark:bg-stone-800/40"
          >
            <template v-if="workspaces">
              <label
                :for="`target-${deck.id}`"
                class="block text-sm font-medium text-stone-700 dark:text-stone-300"
                >Add to</label
              >
              <SelectField :id="`target-${deck.id}`" v-model="target" class="mt-1">
                <option v-for="w in workspaces" :key="w.id" :value="w.id">{{ w.name }}</option>
                <option v-if="!byName(workspaces, suggestedWorkspace(deck))" :value="NEW">
                  New workspace: {{ suggestedWorkspace(deck) }}
                </option>
              </SelectField>
              <div class="mt-3 flex gap-2">
                <button
                  type="button"
                  :class="primary"
                  :disabled="busyId === deck.id"
                  @click="addChosen(deck)"
                >
                  <LoaderCircle
                    v-if="busyId === deck.id"
                    class="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  <Check v-else class="size-4" aria-hidden="true" />
                  Add deck
                </button>
                <button
                  type="button"
                  :class="secondary"
                  :disabled="busyId === deck.id"
                  @click="choosing = null"
                >
                  Cancel
                </button>
              </div>
            </template>
            <LoaderCircle
              v-else-if="addError?.id !== deck.id"
              class="size-5 animate-spin text-butter-600"
              aria-label="Loading"
            />
          </div>

          <div v-else class="mt-auto flex flex-wrap items-center gap-2 pt-4">
            <template v-if="added.get(deck.id)">
              <RouterLink
                :to="{
                  name: 'deck',
                  params: { id: added.get(deck.id)!.wsId, deckId: added.get(deck.id)!.deckId },
                }"
                :class="primary"
              >
                Open <ChevronRight class="size-4" aria-hidden="true" />
              </RouterLink>
              <span class="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-300">
                <Check class="size-4" aria-hidden="true" /> In {{ added.get(deck.id)!.wsName }}
              </span>
            </template>
            <template v-else>
              <button
                type="button"
                :class="primary"
                :disabled="busyId === deck.id"
                :title="`Add to ${GENERAL}`"
                @click="quickAdd(deck)"
              >
                <LoaderCircle
                  v-if="busyId === deck.id"
                  class="size-4 animate-spin"
                  aria-hidden="true"
                />
                <Plus v-else class="size-4" aria-hidden="true" />
                Add
              </button>
              <button type="button" :class="secondary" @click="openPicker(deck)">Add to…</button>
            </template>
            <button
              v-if="!deckId"
              type="button"
              :class="secondary"
              :aria-expanded="previewing.has(deck.id)"
              @click="togglePreview(deck.id)"
            >
              <X v-if="previewing.has(deck.id)" class="size-4" aria-hidden="true" />
              {{ previewing.has(deck.id) ? 'Hide cards' : 'Preview' }}
            </button>
            <button
              type="button"
              :class="secondary"
              :aria-label="`Share ${deck.name}`"
              title="Share a link to this deck"
              @click="share(deck)"
            >
              <Share2 class="size-4" aria-hidden="true" />
              <span :class="deckId ? '' : 'sr-only sm:not-sr-only'">Share</span>
            </button>
            <button
              v-if="isAdmin && deck.published"
              type="button"
              :class="secondary"
              class="text-rose-600 dark:text-rose-400"
              :disabled="removingId === deck.id"
              @click="removePublished(deck)"
            >
              Remove
            </button>
          </div>
          <p
            v-if="addError?.id === deck.id"
            class="mt-3 text-sm font-medium text-rose-600 dark:text-rose-400"
            role="alert"
          >
            {{ addError.message }}
          </p>
        </li>
      </ul>
    </section>
  </div>
</template>
