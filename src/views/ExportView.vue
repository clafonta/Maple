<script setup lang="ts">
// Export a deck, or every deck in a workspace: as a Maple deck file (cards and images, to
// import into Maple again or share), or as a plain CSV file (text only, for spreadsheets).
// Built in the browser from the notes the API already returns.
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, Download, Info, LoaderCircle } from '@lucide/vue'
import {
  ApiError,
  errorMessage,
  getDeck,
  getWorkspace,
  listDecks,
  listNotes,
  type Deck,
  type Note,
  type Workspace,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { buildCsv, download, fileName, saveBlob } from '@/lib/csvExport'
import { buildDeckFile, deckFileName } from '@/lib/deckFile'

const props = defineProps<{ id: string; deckId?: string }>()

const workspace = ref<Workspace | null>(null)
const decks = ref<{ deck: Deck; notes: Note[] }[]>([])
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')
const format = ref<'maple' | 'csv'>('maple')
const spreadsheetSafe = ref(false)
const saved = ref(false)
const building = ref(false)
const buildError = ref('')
const imageProgress = ref({ done: 0, total: 0 })

const backLink = computed(() =>
  props.deckId
    ? { name: 'deck', params: { id: props.id, deckId: props.deckId } }
    : { name: 'workspace', params: { id: props.id } },
)
const title = computed(() =>
  props.deckId ? (decks.value[0]?.deck.name ?? 'Deck') : (workspace.value?.name ?? 'Workspace'),
)

async function load() {
  loading.value = true
  notFound.value = false
  loadError.value = ''
  saved.value = false
  try {
    workspace.value = (await authed((t) => getWorkspace(t, props.id))).workspace
    const list = props.deckId
      ? [(await authed((t) => getDeck(t, props.id, props.deckId!))).deck]
      : (await authed((t) => listDecks(t, props.id))).decks
    // A few decks at a time, so a large workspace doesn't send a burst of requests.
    const out: { deck: Deck; notes: Note[] }[] = []
    for (let i = 0; i < list.length; i += 4) {
      const chunk = list.slice(i, i + 4)
      const notes = await Promise.all(
        chunk.map((d) => authed((t) => listNotes(t, props.id, d.id)).then((r) => r.notes)),
      )
      chunk.forEach((deck, j) => out.push({ deck, notes: notes[j]! }))
    }
    decks.value = out
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

const noteCount = computed(() => decks.value.reduce((n, d) => n + d.notes.length, 0))
const cardCount = computed(() =>
  decks.value.reduce((n, d) => n + d.notes.reduce((m, note) => m + note.cards.length, 0), 0),
)

const imageCount = computed(() =>
  decks.value.reduce(
    (n, d) => n + d.notes.reduce((m, x) => m + Object.keys(x.images ?? {}).length, 0),
    0,
  ),
)
const downloadName = computed(() =>
  format.value === 'maple' ? deckFileName(fileName(title.value)) : fileName(title.value),
)

async function fetchImage(url: string): Promise<Blob> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`image ${res.status}`)
  return res.blob()
}

async function save() {
  if (!workspace.value || !noteCount.value || building.value) return
  saved.value = false
  buildError.value = ''
  if (format.value === 'maple') {
    building.value = true
    try {
      const blob = await buildDeckFile(decks.value, fetchImage, (done, total) => {
        imageProgress.value = { done, total }
      })
      saveBlob(blob, downloadName.value)
      saved.value = true
    } catch {
      buildError.value =
        "The images couldn't all be downloaded. Check your connection and try again."
      // Links to images last a few hours: get fresh ones for the next try.
      load()
    } finally {
      building.value = false
    }
    return
  }
  const csv = buildCsv(
    decks.value.map(({ deck, notes }) => ({
      name: deck.name,
      notes: [...notes].reverse(), // oldest first, the order they were added
    })),
    { spreadsheetSafe: spreadsheetSafe.value },
  )
  download(csv, fileName(title.value), spreadsheetSafe.value)
  saved.value = true
}

watch(() => [props.id, props.deckId], load, { immediate: true })
</script>

<template>
  <div class="pt-6">
    <RouterLink
      :to="backLink"
      class="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      {{ loading ? 'Back' : title }}
    </RouterLink>

    <div v-if="loading" class="mt-16 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading cards" />
    </div>

    <div v-else-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Not found</h1>
      <p class="mt-2 text-stone-600 dark:text-stone-400">
        It doesn't exist, or it belongs to another account.
      </p>
    </div>

    <div
      v-else-if="loadError"
      class="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
      role="alert"
    >
      {{ loadError }}
      <button type="button" class="ml-2 font-medium underline underline-offset-4" @click="load">
        Try again
      </button>
    </div>

    <div v-else class="mt-4 max-w-xl">
      <h1 class="text-2xl font-semibold tracking-tight">Export cards</h1>
      <p class="mt-1 text-stone-600 dark:text-stone-400">
        {{ noteCount.toLocaleString() }} {{ noteCount === 1 ? 'note' : 'notes' }} ({{
          cardCount.toLocaleString()
        }}
        {{ cardCount === 1 ? 'card' : 'cards' }})<template v-if="!deckId">
          from {{ decks.length }} {{ decks.length === 1 ? 'deck' : 'decks' }}</template
        ><template v-if="imageCount">
          with {{ imageCount }} {{ imageCount === 1 ? 'image' : 'images' }}</template
        >.
      </p>

      <fieldset
        class="mt-6 space-y-4 rounded-2xl border border-butter-200 bg-white/80 p-5 dark:border-stone-800 dark:bg-stone-900/70"
      >
        <legend class="sr-only">File type</legend>
        <label class="flex gap-3">
          <input
            v-model="format"
            type="radio"
            value="maple"
            class="mt-1 size-4 accent-butter-500"
          />
          <span>
            <span class="font-medium">Maple deck file</span>
            <span class="block text-sm text-stone-500 dark:text-stone-400">
              Cards and images in one file. Import it into any Maple workspace, or share it with
              someone who uses Maple.
            </span>
          </span>
        </label>
        <label class="flex gap-3">
          <input v-model="format" type="radio" value="csv" class="mt-1 size-4 accent-butter-500" />
          <span>
            <span class="font-medium">CSV</span>
            <span class="block text-sm text-stone-500 dark:text-stone-400">
              Text only, one row per note, for spreadsheets. Images aren't included.
            </span>
          </span>
        </label>
      </fieldset>

      <div
        v-if="format === 'csv'"
        class="mt-4 rounded-2xl border border-butter-200 bg-white/80 p-5 dark:border-stone-800 dark:bg-stone-900/70"
      >
        <label class="flex gap-3">
          <input v-model="spreadsheetSafe" type="checkbox" class="mt-1 size-4 accent-butter-500" />
          <span>
            <span class="font-medium">Safe for spreadsheets</span>
            <span class="block text-sm text-stone-500 dark:text-stone-400">
              Adds an apostrophe before text starting with =, +, - or @, so Excel and Sheets don't
              run it as a formula.
            </span>
          </span>
        </label>
      </div>

      <p class="mt-4 flex gap-2 text-sm text-stone-600 dark:text-stone-400">
        <Info class="mt-0.5 size-4 shrink-0 text-butter-600" aria-hidden="true" />
        <span v-if="format === 'csv'">
          Columns: deck, front, back and tags. Which cards need work isn't included.
        </span>
        <span v-else>Which cards need work isn't included.</span>
      </p>

      <div class="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          :disabled="!noteCount || building"
          class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200"
          @click="save"
        >
          <LoaderCircle v-if="building" class="size-4 animate-spin" aria-hidden="true" />
          <Download v-else class="size-4" aria-hidden="true" />
          <template v-if="building && imageProgress.total">
            Adding images {{ imageProgress.done }} of {{ imageProgress.total }}
          </template>
          <template v-else>Download {{ downloadName }}</template>
        </button>
        <span v-if="!noteCount" class="text-sm text-stone-500">There are no cards to export.</span>
        <span
          v-else-if="saved"
          class="text-sm text-emerald-700 dark:text-emerald-400"
          role="status"
        >
          Saved to your downloads.
        </span>
        <span v-else-if="buildError" class="text-sm text-rose-600 dark:text-rose-400" role="alert">
          {{ buildError }}
        </span>
      </div>
    </div>
  </div>
</template>
