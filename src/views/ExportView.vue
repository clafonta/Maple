<script setup lang="ts">
// Export a deck, or every deck in a workspace, as a CSV file (docs/anki-interop.md §9).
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
import { ankiDeckName, buildCsv, download, fileName } from '@/lib/csvExport'

const props = defineProps<{ id: string; deckId?: string }>()

const workspace = ref<Workspace | null>(null)
const decks = ref<{ deck: Deck; notes: Note[] }[]>([])
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')
const ankiHeaders = ref(true)
const spreadsheetSafe = ref(false)
const saved = ref(false)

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

function save() {
  if (!workspace.value || !noteCount.value) return
  const csv = buildCsv(
    decks.value.map(({ deck, notes }) => ({
      ankiName: ankiDeckName(workspace.value!.name, deck.name),
      notes: [...notes].reverse(), // oldest first, the order they were added
    })),
    { ankiHeaders: ankiHeaders.value, spreadsheetSafe: spreadsheetSafe.value },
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
        {{ cardCount === 1 ? 'card' : 'cards' }})
        <template v-if="!deckId">
          from {{ decks.length }} {{ decks.length === 1 ? 'deck' : 'decks' }}
        </template>
        as a CSV file, one row per note.
      </p>

      <div
        class="mt-6 space-y-4 rounded-2xl border border-butter-200 bg-white/80 p-5 dark:border-stone-800 dark:bg-stone-900/70"
      >
        <label class="flex gap-3">
          <input v-model="ankiHeaders" type="checkbox" class="mt-1 size-4 accent-butter-500" />
          <span>
            <span class="font-medium">Include Anki header lines</span>
            <span class="block text-sm text-stone-500 dark:text-stone-400">
              Tell Anki and Mochi which column is which. Turn off for a plain first row of column
              names.
            </span>
          </span>
        </label>
        <label class="flex gap-3">
          <input v-model="spreadsheetSafe" type="checkbox" class="mt-1 size-4 accent-butter-500" />
          <span>
            <span class="font-medium">Safe for spreadsheets</span>
            <span class="block text-sm text-stone-500 dark:text-stone-400">
              Adds an apostrophe before text starting with =, +, - or @, so Excel and Sheets don't
              run it as a formula. Leave off to import the file back unchanged.
            </span>
          </span>
        </label>
      </div>

      <p class="mt-4 flex gap-2 text-sm text-stone-600 dark:text-stone-400">
        <Info class="mt-0.5 size-4 shrink-0 text-butter-600" aria-hidden="true" />
        <span>
          Columns: GUID, note type, deck (as <em>{{ workspace?.name }}::deck</em>), tags, front and
          back. Review history and schedules aren't included. Importing a deck's file back into that
          deck updates its cards instead of adding copies.
        </span>
      </p>

      <div class="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          :disabled="!noteCount"
          class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200"
          @click="save"
        >
          <Download class="size-4" aria-hidden="true" />
          Download {{ fileName(title) }}
        </button>
        <span v-if="!noteCount" class="text-sm text-stone-500">There are no cards to export.</span>
        <span
          v-else-if="saved"
          class="text-sm text-emerald-700 dark:text-emerald-400"
          role="status"
        >
          Saved to your downloads.
        </span>
      </div>
    </div>
  </div>
</template>
