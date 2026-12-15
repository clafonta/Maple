<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  Download,
  GraduationCap,
  LoaderCircle,
  NotebookPen,
  Plus,
  Search,
  Shuffle,
  Target,
  Upload,
} from '@lucide/vue'
import {
  errorMessage,
  getStudy,
  listNotes,
  type CardStatus,
  type Note,
  type StudyState,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { cardLabel, clozePlain, STYLE_LABELS } from '@/lib/cards'
import { needsWorkCount } from '@/lib/practice'

const props = defineProps<{ workspaceId: string; deckId: string }>()

const notes = ref<Note[]>([])
const study = ref<StudyState | null>(null)
const loading = ref(true)
const loadError = ref('')
const filter = ref('')

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const [n, s] = await Promise.all([
      authed((t) => listNotes(t, props.workspaceId, props.deckId)),
      authed((t) => getStudy(t, props.workspaceId, props.deckId, tz)),
    ])
    notes.value = n.notes
    study.value = s
  } catch (err) {
    loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

const cardTotal = computed(() => notes.value.reduce((sum, n) => sum + n.cards.length, 0))
/** Cards whose last answer, in Study or Practice, was Again. */
const weakCount = computed(() => needsWorkCount(notes.value))
const dueNow = computed(() => {
  const c = study.value?.counts
  return c ? c.new + c.learning + c.review : 0
})

const shown = computed(() => {
  const q = filter.value.trim().toLowerCase()
  if (!q) return notes.value
  return notes.value.filter(
    (n) =>
      n.fields.front.toLowerCase().includes(q) ||
      n.fields.back.toLowerCase().includes(q) ||
      n.tags.some((t) => t.toLowerCase().includes(q)),
  )
})

const STATUS: Record<CardStatus, { label: string; cls: string }> = {
  new: {
    label: 'New',
    cls: 'bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300',
  },
  learning: {
    label: 'Learning',
    cls: 'bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300',
  },
  relearning: {
    label: 'Relearning',
    cls: 'bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300',
  },
  review: {
    label: 'Review',
    cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300',
  },
}

watch(() => [props.workspaceId, props.deckId], load, { immediate: true })
</script>

<template>
  <section class="mt-8" aria-labelledby="cards-title">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="cards-title" class="text-lg font-semibold">
        Cards
        <span v-if="!loading && !loadError" class="font-normal text-stone-400 dark:text-stone-500">
          {{ cardTotal }}
        </span>
      </h2>
      <div v-if="!loading && !loadError" class="flex flex-wrap gap-2 [&>a]:whitespace-nowrap">
        <RouterLink
          v-if="cardTotal > 0"
          :to="{ name: 'study', params: { id: workspaceId, deckId } }"
          class="inline-flex items-center gap-2 rounded-xl border border-butter-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-800 transition hover:bg-butter-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800"
        >
          <GraduationCap class="size-4" aria-hidden="true" />
          Study
          <span
            v-if="dueNow"
            class="rounded-full bg-butter-400 px-1.5 text-xs text-butter-950 dark:bg-butter-300"
            >{{ dueNow }}</span
          >
        </RouterLink>
        <RouterLink
          v-if="cardTotal > 0"
          :to="{ name: 'practice', params: { id: workspaceId, deckId } }"
          class="inline-flex items-center gap-2 rounded-xl border border-butter-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-800 transition hover:bg-butter-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800"
          title="Run through every card, shuffled, without changing when they're due"
        >
          <Shuffle class="size-4" aria-hidden="true" />
          Practice
        </RouterLink>
        <RouterLink
          v-if="weakCount > 0"
          :to="{ name: 'practice', params: { id: workspaceId, deckId }, query: { weak: '1' } }"
          class="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 dark:border-rose-400/30 dark:bg-stone-900 dark:text-rose-300 dark:hover:bg-rose-400/10"
          title="Practice the cards whose last answer was Again"
        >
          <Target class="size-4" aria-hidden="true" />
          Needs work
          <span
            class="rounded-full bg-rose-100 px-1.5 text-xs text-rose-800 dark:bg-rose-400/20 dark:text-rose-200"
            >{{ weakCount }}</span
          >
        </RouterLink>
        <RouterLink
          :to="{ name: 'deck-import', params: { id: workspaceId, deckId } }"
          class="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-stone-600 transition hover:bg-butter-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        >
          <Upload class="size-4" aria-hidden="true" /> Import
        </RouterLink>
        <RouterLink
          v-if="cardTotal > 0"
          :to="{ name: 'deck-export', params: { id: workspaceId, deckId } }"
          class="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-stone-600 transition hover:bg-butter-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        >
          <Download class="size-4" aria-hidden="true" /> Export
        </RouterLink>
        <RouterLink
          :to="{ name: 'note-new', params: { id: workspaceId, deckId } }"
          class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-3.5 py-2 text-sm font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
        >
          <Plus class="size-4" aria-hidden="true" /> Add card
        </RouterLink>
      </div>
    </div>

    <div v-if="loading" class="mt-10 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading cards" />
    </div>

    <div
      v-else-if="loadError"
      class="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
      role="alert"
    >
      {{ loadError }}
      <button type="button" class="ml-2 font-medium underline underline-offset-4" @click="load">
        Try again
      </button>
    </div>

    <div
      v-else-if="notes.length === 0"
      class="mt-4 flex flex-col items-center rounded-3xl border border-dashed border-butter-300 bg-white/50 px-6 py-14 text-center dark:border-stone-700 dark:bg-stone-900/40"
    >
      <span
        class="flex size-12 items-center justify-center rounded-2xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
      >
        <NotebookPen class="size-6" aria-hidden="true" />
      </span>
      <h3 class="mt-4 font-semibold">No cards yet</h3>
      <p class="mt-1 max-w-sm text-sm text-stone-500 dark:text-stone-400">
        Write a question on the front and the answer on the back. Mochi schedules the reviews.
      </p>
      <RouterLink
        :to="{ name: 'note-new', params: { id: workspaceId, deckId } }"
        class="mt-5 inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
      >
        <Plus class="size-5" aria-hidden="true" /> Add your first card
      </RouterLink>
      <RouterLink
        :to="{ name: 'deck-import', params: { id: workspaceId, deckId } }"
        class="mt-3 text-sm font-medium text-stone-600 underline-offset-4 hover:underline dark:text-stone-400"
      >
        or import a CSV file
      </RouterLink>
    </div>

    <template v-else>
      <div v-if="notes.length > 5" class="relative mt-4 max-w-sm">
        <Search
          class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400"
          aria-hidden="true"
        />
        <label for="card-filter" class="sr-only">Filter cards</label>
        <input
          id="card-filter"
          v-model="filter"
          type="search"
          placeholder="Filter by text or tag"
          class="w-full rounded-xl border border-stone-200 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:focus:ring-butter-400/20"
        />
      </div>

      <ul
        class="mt-4 divide-y divide-butter-100 overflow-hidden rounded-2xl border border-butter-100 bg-white/70 dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900/60"
      >
        <li v-for="note in shown" :key="note.id">
          <RouterLink
            :to="{ name: 'note-edit', params: { id: workspaceId, deckId, noteId: note.id } }"
            class="grid gap-x-6 gap-y-1 px-4 py-3.5 transition hover:bg-butter-50 focus-visible:bg-butter-50 focus-visible:outline-none sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,2fr)] dark:hover:bg-stone-800/60 dark:focus-visible:bg-stone-800/60"
          >
            <span class="truncate font-medium">{{
              note.style === 'cloze' ? clozePlain(note.fields.front) : note.fields.front
            }}</span>
            <span class="truncate text-stone-600 dark:text-stone-400">
              {{ note.fields.back || '—' }}
            </span>
            <span class="flex flex-wrap items-center gap-1.5 sm:justify-end">
              <span
                v-for="tag in note.tags.slice(0, 3)"
                :key="tag"
                class="rounded-md bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300"
                >{{ tag }}</span
              >
              <template v-for="card in note.cards" :key="card.id"
                ><span
                  class="rounded-md px-1.5 py-0.5 text-xs font-medium"
                  :class="STATUS[card.status].cls"
                  :title="cardLabel(note.style, card.template)"
                  >{{
                    note.style === 'cloze'
                      ? `${cardLabel(note.style, card.template)} `
                      : card.template === 1
                        ? '↺ '
                        : ''
                  }}{{ STATUS[card.status].label }}</span
                ><span
                  v-if="card.needsWork"
                  class="rounded-md bg-rose-50 px-1.5 py-0.5 text-xs font-medium text-rose-700 dark:bg-rose-400/10 dark:text-rose-300"
                  >Needs work</span
                ></template
              >
              <span class="sr-only">{{ STYLE_LABELS[note.style] }}</span>
            </span>
          </RouterLink>
        </li>
        <li v-if="shown.length === 0" class="px-4 py-6 text-center text-sm text-stone-500">
          No cards match “{{ filter }}”.
        </li>
      </ul>
    </template>
  </section>
</template>
