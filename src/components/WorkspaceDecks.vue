<script setup lang="ts">
import { ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ChevronRight, Download, FileStack, Layers, LoaderCircle, Plus } from '@lucide/vue'
import DeckForm from '@/components/DeckForm.vue'
import { createDeck, errorMessage, listDecks, type Deck } from '@/lib/api'
import { authed } from '@/lib/auth'

const props = defineProps<{ workspaceId: string }>()
const router = useRouter()

const decks = ref<Deck[]>([])
const loading = ref(true)
const loadError = ref('')

const creating = ref(false)
const saving = ref(false)
const createError = ref('')

async function load(workspaceId: string) {
  loading.value = true
  loadError.value = ''
  creating.value = false
  try {
    decks.value = (await authed((t) => listDecks(t, workspaceId))).decks
  } catch (err) {
    loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

function openForm() {
  createError.value = ''
  creating.value = true
}

async function create(fields: { name: string; description: string }) {
  saving.value = true
  createError.value = ''
  try {
    const { deck } = await authed((t) => createDeck(t, props.workspaceId, fields))
    await router.push({ name: 'deck', params: { id: props.workspaceId, deckId: deck.id } })
  } catch (err) {
    createError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

function cards(n: number) {
  return n === 1 ? '1 card' : `${n} cards`
}

watch(() => props.workspaceId, load, { immediate: true })
</script>

<template>
  <section class="mt-8" aria-labelledby="decks-title">
    <div class="flex items-center justify-between gap-4">
      <h2 id="decks-title" class="text-lg font-semibold">Decks</h2>
      <div v-if="!loading && !loadError && !creating && decks.length > 0" class="flex gap-2">
        <RouterLink
          v-if="decks.some((d) => d.cardCount > 0)"
          :to="{ name: 'workspace-export', params: { id: workspaceId } }"
          class="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-stone-600 transition hover:bg-butter-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
        >
          <Download class="size-4" aria-hidden="true" /> Export all
        </RouterLink>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-3.5 py-2 text-sm font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 dark:bg-butter-300 dark:hover:bg-butter-200"
          @click="openForm"
        >
          <Plus class="size-4" aria-hidden="true" /> New deck
        </button>
      </div>
    </div>

    <div v-if="loading" class="mt-10 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading decks" />
    </div>

    <div
      v-else-if="loadError"
      class="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
      role="alert"
    >
      {{ loadError }}
      <button
        type="button"
        class="ml-2 font-medium underline underline-offset-4"
        @click="load(props.workspaceId)"
      >
        Try again
      </button>
    </div>

    <template v-else>
      <div
        v-if="creating"
        class="mt-4 rounded-2xl border border-butter-200 bg-white/80 p-5 sm:p-6 dark:border-stone-800 dark:bg-stone-900/70"
      >
        <h3 class="mb-4 font-semibold">New deck</h3>
        <DeckForm
          submit-label="Create deck"
          :busy="saving"
          :error="createError"
          @submit="create"
          @cancel="creating = false"
        />
      </div>

      <div
        v-else-if="decks.length === 0"
        class="mt-4 flex flex-col items-center rounded-3xl border border-dashed border-butter-300 bg-white/50 px-6 py-14 text-center dark:border-stone-700 dark:bg-stone-900/40"
      >
        <span
          class="flex size-12 items-center justify-center rounded-2xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
        >
          <FileStack class="size-6" aria-hidden="true" />
        </span>
        <h3 class="mt-4 font-semibold">No decks yet</h3>
        <p class="mt-1 max-w-sm text-sm text-stone-500 dark:text-stone-400">
          A deck groups the cards you study together, like one chapter or one topic.
        </p>
        <button
          type="button"
          class="mt-5 inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 dark:bg-butter-300 dark:hover:bg-butter-200"
          @click="openForm"
        >
          <Plus class="size-5" aria-hidden="true" /> Create your first deck
        </button>
      </div>

      <ul v-if="decks.length" class="mt-4 grid gap-3 sm:grid-cols-2">
        <li v-for="deck in decks" :key="deck.id">
          <RouterLink
            :to="{ name: 'deck', params: { id: workspaceId, deckId: deck.id } }"
            class="group flex h-full items-center gap-4 rounded-2xl border border-butter-100 bg-white/70 p-4 transition hover:border-butter-300 hover:bg-white hover:shadow-[0_8px_30px_-12px_rgb(212_155_11/0.35)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-500 dark:border-stone-800 dark:bg-stone-900/60 dark:hover:border-stone-700 dark:hover:bg-stone-900"
          >
            <span
              class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
            >
              <Layers class="size-5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate font-semibold">{{ deck.name }}</span>
              <span class="mt-0.5 block truncate text-sm text-stone-500 dark:text-stone-400">
                {{ deck.description || cards(deck.cardCount) }}
              </span>
            </span>
            <span
              v-if="deck.description"
              class="shrink-0 text-xs text-stone-400 dark:text-stone-500"
              >{{ cards(deck.cardCount) }}</span
            >
            <ChevronRight
              class="size-5 shrink-0 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-butter-600 dark:text-stone-600"
              aria-hidden="true"
            />
          </RouterLink>
        </li>
      </ul>
    </template>
  </section>
</template>
