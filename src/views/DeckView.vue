<script setup lang="ts">
import { ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight, LoaderCircle, NotebookPen, Pencil } from '@lucide/vue'
import DeckForm from '@/components/DeckForm.vue'
import {
  ApiError,
  errorMessage,
  getDeck,
  getWorkspace,
  updateDeck,
  type Deck,
  type Workspace,
} from '@/lib/api'
import { authed } from '@/lib/auth'

const props = defineProps<{ id: string; deckId: string }>()

const workspace = ref<Workspace | null>(null)
const deck = ref<Deck | null>(null)
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')

const editing = ref(false)
const saving = ref(false)
const editError = ref('')

async function load() {
  loading.value = true
  notFound.value = false
  loadError.value = ''
  editing.value = false
  try {
    const [w, d] = await Promise.all([
      authed((t) => getWorkspace(t, props.id)),
      authed((t) => getDeck(t, props.id, props.deckId)),
    ])
    workspace.value = w.workspace
    deck.value = d.deck
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

async function save(fields: { name: string; description: string }) {
  saving.value = true
  editError.value = ''
  try {
    deck.value = (await authed((t) => updateDeck(t, props.id, props.deckId, fields))).deck
    editing.value = false
  } catch (err) {
    editError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

function startEdit() {
  editError.value = ''
  editing.value = true
}

watch(() => [props.id, props.deckId], load, { immediate: true })
</script>

<template>
  <div class="pt-6">
    <nav
      class="flex min-w-0 items-center gap-1 text-sm text-stone-500 dark:text-stone-400"
      aria-label="Breadcrumb"
    >
      <RouterLink to="/workspaces" class="shrink-0 hover:text-stone-800 dark:hover:text-stone-100">
        Workspaces
      </RouterLink>
      <template v-if="workspace">
        <ChevronRight class="size-4 shrink-0" aria-hidden="true" />
        <RouterLink
          :to="{ name: 'workspace', params: { id } }"
          class="truncate hover:text-stone-800 dark:hover:text-stone-100"
        >
          {{ workspace.name }}
        </RouterLink>
      </template>
    </nav>

    <div v-if="loading" class="mt-16 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
    </div>

    <div v-else-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Deck not found</h1>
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

    <template v-else-if="deck">
      <div
        v-if="editing"
        class="mt-4 max-w-xl rounded-2xl border border-butter-200 bg-white/80 p-5 sm:p-6 dark:border-stone-800 dark:bg-stone-900/70"
      >
        <h1 class="mb-4 font-semibold">Edit deck</h1>
        <DeckForm
          submit-label="Save"
          :initial-name="deck.name"
          :initial-description="deck.description"
          :busy="saving"
          :error="editError"
          @submit="save"
          @cancel="editing = false"
        />
      </div>
      <div v-else class="mt-4">
        <div class="flex items-center gap-2">
          <h1 class="truncate text-2xl font-semibold tracking-tight sm:text-3xl">
            {{ deck.name }}
          </h1>
          <button
            type="button"
            class="rounded-lg p-1.5 text-stone-400 hover:bg-butter-100 hover:text-stone-700 dark:hover:bg-stone-800 dark:hover:text-stone-200"
            aria-label="Edit deck"
            title="Edit"
            @click="startEdit"
          >
            <Pencil class="size-4" aria-hidden="true" />
          </button>
        </div>
        <p
          v-if="deck.description"
          class="mt-2 max-w-prose whitespace-pre-line text-stone-600 dark:text-stone-400"
        >
          {{ deck.description }}
        </p>
      </div>

      <section
        class="mt-8 flex flex-col items-center rounded-3xl border border-dashed border-butter-300 bg-white/50 px-6 py-16 text-center dark:border-stone-700 dark:bg-stone-900/40"
      >
        <span
          class="flex size-12 items-center justify-center rounded-2xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
        >
          <NotebookPen class="size-6" aria-hidden="true" />
        </span>
        <h2 class="mt-4 font-semibold">No cards yet</h2>
        <p class="mt-1 max-w-sm text-sm text-stone-500 dark:text-stone-400">
          This deck's cards will live here. Adding cards and importing from Anki come next.
        </p>
      </section>
    </template>
  </div>
</template>
