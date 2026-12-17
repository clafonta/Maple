<script setup lang="ts">
// Import a Mochi deck file (.mochi.zip, made by Export) into a workspace: each deck in the file
// becomes a new deck here (renamed "Name (2)" if the name is taken), with its cards and images.
// Images are uploaded and checked like any other; a card whose image can't be used is skipped.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, FileUp, Info, Layers, LoaderCircle } from '@lucide/vue'
import {
  ApiError,
  checkImage,
  createDeck,
  createImageUpload,
  errorMessage,
  getWorkspace,
  importNotes,
  listDecks,
  uploadImage,
  type Deck,
  type NoteInput,
  type Workspace,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import {
  DeckFileError,
  EXTENSION,
  cardsFor,
  freeName,
  readDeckFile,
  usable,
  type ImportDeck,
  type ImportNote,
} from '@/lib/deckFile'
import { ImageError, prepareImage } from '@/lib/images'
import { useToast } from '@/lib/toast'

const props = defineProps<{ id: string }>()
const toast = useToast()

const workspace = ref<Workspace | null>(null)
const existing = ref<Deck[]>([])
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')

async function load() {
  loading.value = true
  notFound.value = false
  loadError.value = ''
  try {
    workspace.value = (await authed((t) => getWorkspace(t, props.id))).workspace
    existing.value = (await authed((t) => listDecks(t, props.id))).decks
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
watch(() => props.id, load, { immediate: true })

// ------------------------------------------------------------------ choosing a file

const input = ref<HTMLInputElement>()
const fileName = ref('')
const decks = ref<ImportDeck[] | null>(null)
const fileError = ref('')
const reading = ref(false)

async function onPick(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  ;(e.target as HTMLInputElement).value = ''
  if (!file) return
  fileError.value = ''
  decks.value = null
  reading.value = true
  try {
    decks.value = readDeckFile(new Uint8Array(await file.arrayBuffer()))
    fileName.value = file.name
  } catch (err) {
    fileError.value =
      err instanceof DeckFileError ? err.message : "That file couldn't be read. Try again."
  } finally {
    reading.value = false
  }
}

/** What the import will make: each deck's name here, and its cards that can be saved. */
const plan = computed(() => {
  const taken = existing.value.map((d) => d.name)
  return (decks.value ?? []).map((d) => {
    const name = freeName(d.name, taken)
    taken.push(name)
    const notes = d.notes.filter(usable)
    return {
      ...d,
      name,
      renamed: name !== d.name,
      notes,
      cards: notes.reduce((n, x) => n + cardsFor(x), 0),
      unreadable: d.notes.length - notes.length,
    }
  })
})
const totals = computed(() => {
  const notes = plan.value.flatMap((d) => d.notes)
  return {
    notes: notes.length,
    cards: plan.value.reduce((n, d) => n + d.cards, 0),
    images: notes.reduce((n, x) => n + (x.frontImage ? 1 : 0) + (x.backImage ? 1 : 0), 0),
    unreadable: plan.value.reduce((n, d) => n + d.unreadable, 0),
  }
})

// ------------------------------------------------------------------ importing

const importing = ref(false)
const progress = ref({ done: 0, total: 0, step: '' })
const result = ref<{
  decks: { id: string; name: string; cards: number }[]
  skippedImages: number
  skippedOther: number
  error: string
} | null>(null)

class Refused extends Error {}

/** Shrink, upload and check one image; its id. Refused images throw Refused. */
async function addImage(blob: Blob): Promise<string> {
  try {
    const { blob: ready, type } = await prepareImage(
      new File([blob], 'image', { type: blob.type || 'image/jpeg' }),
    )
    const { upload } = await authed((t) => createImageUpload(t, props.id, type))
    await uploadImage(upload, ready)
    await authed((t) => checkImage(t, props.id, upload.id))
    return upload.id
  } catch (err) {
    if (err instanceof ImageError) throw new Refused('unreadable')
    if (err instanceof ApiError && err.code === 'image_not_allowed') throw new Refused('refused')
    throw err
  }
}

/** One card as the API takes it, its images uploaded; null if an image can't be used. */
async function toInput(n: ImportNote, skipped: { images: number }): Promise<NoteInput | null> {
  try {
    const [frontImage, backImage] = await Promise.all([
      n.frontImage ? addImage(n.frontImage) : null,
      n.backImage ? addImage(n.backImage) : null,
    ])
    return {
      style: n.style,
      fields: { front: n.front, back: n.back, frontImage, backImage },
      tags: n.tags,
    }
  } catch (err) {
    if (!(err instanceof Refused)) throw err
    skipped.images += 1
    return null
  }
}

function warnOnLeave(e: BeforeUnloadEvent) {
  e.preventDefault()
}
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnOnLeave))

async function runImport() {
  if (!plan.value.length || importing.value) return
  importing.value = true
  window.addEventListener('beforeunload', warnOnLeave)
  const made: { id: string; name: string; cards: number }[] = []
  const skipped = { images: 0, other: totals.value.unreadable }
  let error = ''
  progress.value = { done: 0, total: totals.value.notes, step: '' }
  try {
    for (const d of plan.value) {
      progress.value.step = `Adding ${d.name}`
      const { deck } = await authed((t) =>
        createDeck(t, props.id, { name: d.name, description: d.description }),
      )
      const entry = { id: deck.id, name: deck.name, cards: 0 }
      made.push(entry)
      for (let i = 0; i < d.notes.length; i += 50) {
        const chunk = d.notes.slice(i, i + 50)
        const inputs: NoteInput[] = []
        // A few cards at a time, so images upload in parallel without a burst.
        for (let j = 0; j < chunk.length; j += 4) {
          const ready = await Promise.all(chunk.slice(j, j + 4).map((n) => toInput(n, skipped)))
          for (const r of ready) if (r) inputs.push(r)
          progress.value.done += Math.min(4, chunk.length - j)
        }
        if (!inputs.length) continue
        try {
          entry.cards += (await authed((t) => importNotes(t, props.id, deck.id, inputs))).cards
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 400)) throw err
          // One card in the batch was refused: add them one by one, skipping the bad ones.
          for (const one of inputs) {
            try {
              entry.cards += (await authed((t) => importNotes(t, props.id, deck.id, [one]))).cards
            } catch (e) {
              if (!(e instanceof ApiError && e.status === 400)) throw e
              skipped.other += 1
            }
          }
        }
      }
    }
  } catch (err) {
    error = errorMessage(err)
  } finally {
    importing.value = false
    window.removeEventListener('beforeunload', warnOnLeave)
  }
  result.value = { decks: made, skippedImages: skipped.images, skippedOther: skipped.other, error }
  const added = made.reduce((n, d) => n + d.cards, 0)
  if (!error) toast.success(`Imported ${added.toLocaleString()} ${added === 1 ? 'card' : 'cards'}`)
}

function startOver() {
  decks.value = null
  result.value = null
  fileError.value = ''
  load()
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`
const added = computed(() => result.value?.decks.reduce((n, d) => n + d.cards, 0) ?? 0)
const button =
  'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${button} bg-butter-400 text-butter-950 hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200`
const secondary = `${button} border border-butter-300 bg-white text-stone-700 hover:bg-butter-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800`
</script>

<template>
  <div class="pt-6">
    <RouterLink
      :to="{ name: 'workspace', params: { id } }"
      class="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      {{ workspace?.name ?? 'Back' }}
    </RouterLink>

    <div v-if="loading" class="mt-16 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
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
      <h1 class="text-2xl font-semibold tracking-tight">Import cards</h1>

      <!-- Done -->
      <template v-if="result">
        <p class="mt-1 text-stone-600 dark:text-stone-400" role="status">
          Added {{ plural(added, 'card', 'cards') }} in
          {{ plural(result.decks.length, 'deck', 'decks') }}.
        </p>
        <div
          v-if="result.error"
          class="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
          role="alert"
        >
          The import stopped before the end: {{ result.error }} The cards counted above were added
          and kept.
        </div>
        <ul
          v-if="result.skippedImages || result.skippedOther"
          class="mt-4 space-y-1 text-sm text-stone-600 dark:text-stone-400"
        >
          <li v-if="result.skippedImages">
            {{ plural(result.skippedImages, 'card was', 'cards were') }} skipped: an image couldn't
            be used in Mochi.
          </li>
          <li v-if="result.skippedOther">
            {{ plural(result.skippedOther, 'card was', 'cards were') }} skipped: it couldn't be
            read.
          </li>
        </ul>
        <ul
          class="mt-6 divide-y divide-butter-100 overflow-hidden rounded-2xl border border-butter-200 bg-white/80 dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900/70"
        >
          <li v-for="d in result.decks" :key="d.id">
            <RouterLink
              :to="{ name: 'deck', params: { id, deckId: d.id } }"
              class="flex items-center justify-between gap-3 px-5 py-3 hover:bg-butter-50 dark:hover:bg-stone-800"
            >
              <span class="flex min-w-0 items-center gap-2.5 font-medium">
                <Layers class="size-4 shrink-0 text-butter-600" aria-hidden="true" />
                <span class="truncate">{{ d.name }}</span>
              </span>
              <span class="shrink-0 text-sm text-stone-500">{{
                plural(d.cards, 'card', 'cards')
              }}</span>
            </RouterLink>
          </li>
        </ul>
        <div class="mt-6">
          <button type="button" :class="secondary" @click="startOver">Import another file</button>
        </div>
      </template>

      <!-- Importing -->
      <template v-else-if="importing">
        <p class="mt-1 text-stone-600 dark:text-stone-400">Keep this page open until it's done.</p>
        <div class="mt-6" role="status" aria-live="polite">
          <div class="flex justify-between text-sm text-stone-600 dark:text-stone-400">
            <span class="truncate">{{ progress.step }}…</span>
            <span
              >{{ progress.done.toLocaleString() }} of {{ progress.total.toLocaleString() }}</span
            >
          </div>
          <div class="mt-2 h-2 overflow-hidden rounded-full bg-butter-100 dark:bg-stone-800">
            <div
              class="h-full rounded-full bg-butter-400 transition-[width]"
              :style="{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }"
            />
          </div>
        </div>
      </template>

      <!-- Choose and preview -->
      <template v-else>
        <p class="mt-1 text-stone-600 dark:text-stone-400">
          Add the decks from a Mochi deck file ({{ EXTENSION }}) to this workspace, with their
          images. Make one with Export on any deck or workspace.
        </p>
        <input
          ref="input"
          type="file"
          :accept="`${EXTENSION},.zip,application/zip`"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          @change="onPick"
        />

        <div v-if="decks" class="mt-6">
          <div
            class="rounded-2xl border border-butter-200 bg-white/80 p-5 dark:border-stone-800 dark:bg-stone-900/70"
          >
            <p class="truncate text-sm text-stone-500 dark:text-stone-400">{{ fileName }}</p>
            <p class="mt-1 font-medium">
              {{ plural(totals.cards, 'card', 'cards') }} in
              {{ plural(plan.length, 'deck', 'decks')
              }}<template v-if="totals.images"
                >, with {{ plural(totals.images, 'image', 'images') }}</template
              >
            </p>
            <ul class="mt-3 space-y-1.5 text-sm">
              <li v-for="(d, i) in plan" :key="i" class="flex justify-between gap-3">
                <span class="min-w-0 truncate">
                  {{ d.name }}
                  <span v-if="d.renamed" class="text-stone-500"> (renamed)</span>
                </span>
                <span class="shrink-0 text-stone-500">{{ plural(d.cards, 'card', 'cards') }}</span>
              </li>
            </ul>
          </div>
          <p
            v-if="totals.unreadable"
            class="mt-3 flex gap-2 text-sm text-stone-600 dark:text-stone-400"
          >
            <Info class="mt-0.5 size-4 shrink-0 text-butter-600" aria-hidden="true" />
            {{ plural(totals.unreadable, 'card', 'cards') }} in the file can't be read and will be
            skipped.
          </p>
          <p class="mt-3 flex gap-2 text-sm text-stone-600 dark:text-stone-400">
            <Info class="mt-0.5 size-4 shrink-0 text-butter-600" aria-hidden="true" />
            Each deck is added as a new deck. Images are checked like any other upload.
          </p>
          <div class="mt-6 flex flex-wrap gap-3">
            <button type="button" :class="primary" :disabled="!totals.notes" @click="runImport">
              Import {{ plural(totals.cards, 'card', 'cards') }}
            </button>
            <button type="button" :class="secondary" @click="input?.click()">
              Choose another file
            </button>
          </div>
        </div>

        <div v-else class="mt-6">
          <button type="button" :class="primary" :disabled="reading" @click="input?.click()">
            <LoaderCircle v-if="reading" class="size-4 animate-spin" aria-hidden="true" />
            <FileUp v-else class="size-4" aria-hidden="true" />
            Choose a deck file
          </button>
        </div>

        <p v-if="fileError" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
          {{ fileError }}
        </p>
      </template>
    </div>
  </div>
</template>
