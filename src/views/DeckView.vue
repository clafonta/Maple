<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight, Download, LoaderCircle, Pencil, RotateCcw, Upload } from '@lucide/vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import DeckForm from '@/components/DeckForm.vue'
import DeckNotes from '@/components/DeckNotes.vue'
import OverflowMenu, { type MenuItem } from '@/components/OverflowMenu.vue'
import {
  ApiError,
  errorMessage,
  getDeck,
  getWorkspace,
  resetDeck,
  updateDeck,
  type Deck,
  type Note,
  type Workspace,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { needsWorkCount } from '@/lib/study'

const props = defineProps<{ id: string; deckId: string }>()

/**
 * Less frequent deck actions, behind the ⋮ button. Export and Reset only when the deck has
 * cards.
 */
const moreActions = computed<MenuItem[]>(() => {
  const params = { id: props.id, deckId: props.deckId }
  const hasCards = (deck.value?.cardCount ?? 0) > 0
  return [
    { label: 'Import cards', to: { name: 'deck-import', params }, icon: Upload },
    ...(hasCards
      ? [
          { label: 'Export cards', to: { name: 'deck-export', params }, icon: Download },
          { label: 'Reset progress', onSelect: askReset, icon: RotateCcw, danger: true },
        ]
      : []),
  ]
})

// ------------------------------------------------------------------ reset
// Forget which cards were missed, so Study stops putting them first. Asked in a dialog that
// says exactly what will be cleared, since it can't be undone.

const notes = ref<Note[]>([])
const weakCount = computed(() => needsWorkCount(notes.value))
const missTotal = computed(() =>
  notes.value.reduce((sum, n) => sum + n.cards.reduce((s, c) => s + c.misses, 0), 0),
)
const confirmingReset = ref(false)
const resetting = ref(false)
const resetError = ref('')
const resetDone = ref(false)
/** Bumped after a reset, so the card list reloads without its needs-work marks. */
const resetCount = ref(0)

function askReset() {
  resetError.value = ''
  resetDone.value = false
  confirmingReset.value = true
}

async function confirmReset() {
  resetting.value = true
  resetError.value = ''
  try {
    await authed((t) => resetDeck(t, props.id, props.deckId))
    confirmingReset.value = false
    resetDone.value = true
    resetCount.value += 1
  } catch (err) {
    resetError.value = errorMessage(err)
  } finally {
    resetting.value = false
  }
}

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
          <OverflowMenu class="ml-auto shrink-0" :items="moreActions" label="More deck actions" />
        </div>
        <p
          v-if="deck.description"
          class="mt-2 max-w-prose whitespace-pre-line text-stone-600 dark:text-stone-400"
        >
          {{ deck.description }}
        </p>
      </div>

      <p
        v-if="resetDone"
        class="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200"
        role="status"
      >
        Progress reset. Every card in this deck starts fresh.
      </p>

      <DeckNotes :key="resetCount" :workspace-id="id" :deck-id="deckId" @loaded="notes = $event" />

      <ConfirmDialog
        :open="confirmingReset"
        :title="`Reset progress for ${deck.name}?`"
        confirm-label="Reset progress"
        busy-label="Resetting"
        :icon="RotateCcw"
        :busy="resetting"
        :error="resetError"
        @confirm="confirmReset"
        @cancel="confirmingReset = false"
      >
        <p>
          Mochi forgets which cards you've missed and which you keep getting right in this deck.
          Study stops putting missed cards first, and no card sits a round out: every card starts
          even.
        </p>
        <ul
          v-if="weakCount || missTotal"
          class="mt-3 space-y-1 rounded-xl bg-stone-50 px-4 py-3 dark:bg-stone-800/60"
        >
          <li v-if="weakCount">
            <strong class="font-semibold text-stone-900 dark:text-stone-100">{{
              weakCount
            }}</strong>
            {{ weakCount === 1 ? 'card needs' : 'cards need' }} work now
          </li>
          <li v-if="missTotal">
            <strong class="font-semibold text-stone-900 dark:text-stone-100">{{
              missTotal
            }}</strong>
            {{ missTotal === 1 ? 'miss' : 'misses' }} recorded
          </li>
        </ul>
        <p v-else class="mt-3">You haven't missed any cards in this deck yet.</p>
        <p class="mt-3">Your cards themselves stay. This can't be undone.</p>
      </ConfirmDialog>
    </template>
  </div>
</template>
