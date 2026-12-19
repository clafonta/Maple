<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  ChevronRight,
  Download,
  FolderInput,
  Library,
  LoaderCircle,
  Pencil,
  RotateCcw,
} from '@lucide/vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import DeckForm from '@/components/DeckForm.vue'
import DeckNotes from '@/components/DeckNotes.vue'
import OverflowMenu, { type MenuItem } from '@/components/OverflowMenu.vue'
import SelectField from '@/components/SelectField.vue'
import {
  ApiError,
  createWorkspace,
  errorMessage,
  getDeck,
  getLibrary,
  getWorkspace,
  listWorkspaces,
  moveDeck,
  publishDeck,
  resetDeck,
  unpublishDeck,
  updateDeck,
  type Deck,
  type Note,
  type Workspace,
} from '@/lib/api'
import { authed, useAuth } from '@/lib/auth'
import { TOPICS, type Topic } from '@/lib/library'
import { useToast } from '@/lib/toast'
import { needsWorkCount } from '@/lib/study'

const props = defineProps<{ id: string; deckId: string }>()

const auth = useAuth()
/** In the admins group (Cognito): may publish decks to the Library. */
const isAdmin = computed(() => auth.state.status === 'signed-in' && !!auth.state.account?.admin)

/**
 * Less frequent deck actions, behind the ⋮ button. Export, Reset and (for admins) Publish
 * only when the deck has cards.
 */
const moreActions = computed<MenuItem[]>(() => {
  const move: MenuItem = {
    label: 'Move to another workspace',
    onSelect: askMove,
    icon: FolderInput,
  }
  if ((deck.value?.cardCount ?? 0) === 0) return [move]
  const params = { id: props.id, deckId: props.deckId }
  return [
    move,
    { label: 'Export cards', to: { name: 'deck-export', params }, icon: Download },
    ...(isAdmin.value
      ? [{ label: 'Publish to Library', onSelect: askPublish, icon: Library }]
      : []),
    { label: 'Reset progress', onSelect: askReset, icon: RotateCcw, danger: true },
  ]
})

// ------------------------------------------------------------------ publish (admins)
// Copy this deck into the Library for everyone, or update the copy published before. The
// server checks the admins group too; the menu item only hides it from everyone else.

const publishing = ref(false)
const publishBusy = ref(false)
const publishError = ref('')
/** Whether it's in the Library already: null while checking. */
const inLibrary = ref<boolean | null>(null)
const pubTopic = ref<Topic>('Languages')
const pubName = ref('')
const pubDescription = ref('')

async function askPublish() {
  if (!deck.value) return
  publishError.value = ''
  inLibrary.value = null
  publishing.value = true
  const ws = workspace.value?.name
  pubName.value = ws && ws !== 'General' ? `${ws}: ${deck.value.name}` : deck.value.name
  pubDescription.value = deck.value.description ?? ''
  try {
    const found = (await getLibrary()).decks.find((d) => d.id === props.deckId)
    inLibrary.value = !!found
    if (found) {
      pubTopic.value = found.topic as Topic
      pubName.value = found.name
      pubDescription.value = found.description
    }
  } catch (err) {
    publishError.value = errorMessage(err)
  }
}

async function confirmPublish() {
  if (publishBusy.value || inLibrary.value === null) return
  publishBusy.value = true
  publishError.value = ''
  try {
    const body = {
      topic: pubTopic.value,
      name: pubName.value.trim(),
      description: pubDescription.value.trim(),
    }
    const res = await authed((t) => publishDeck(t, props.id, props.deckId, body))
    publishing.value = false
    const left = res.skipped
      ? ` ${res.skipped} ${res.skipped === 1 ? 'card' : 'cards'} with only an image ${res.skipped === 1 ? 'was' : 'were'} left out.`
      : ''
    toast.success(
      `${res.updated ? 'Updated' : 'Published'} “${res.deck.name}” in the Library.${left}`,
    )
  } catch (err) {
    publishError.value = errorMessage(err)
  } finally {
    publishBusy.value = false
  }
}

async function removeFromLibrary() {
  if (publishBusy.value) return
  publishBusy.value = true
  publishError.value = ''
  try {
    await authed((t) => unpublishDeck(t, props.deckId))
    publishing.value = false
    toast.success('Removed from the Library. Copies people already added stay theirs.')
  } catch (err) {
    publishError.value = errorMessage(err)
  } finally {
    publishBusy.value = false
  }
}

// ------------------------------------------------------------------ move
// To another workspace, or a new one named here. Cards, progress and images go with it.

const router = useRouter()
const NEW = '__new__'
const moving = ref(false)
const moveBusy = ref(false)
const moveError = ref('')
const otherWorkspaces = ref<Workspace[] | null>(null)
const moveTarget = ref('')
const newWorkspaceName = ref('')

async function askMove() {
  moveError.value = ''
  newWorkspaceName.value = ''
  otherWorkspaces.value = null
  moving.value = true
  try {
    const all = (await authed((t) => listWorkspaces(t))).workspaces
    otherWorkspaces.value = all.filter((w) => w.id !== props.id)
    moveTarget.value = otherWorkspaces.value[0]?.id ?? NEW
  } catch (err) {
    moveError.value = errorMessage(err)
  }
}

async function confirmMove() {
  if (moveBusy.value || !otherWorkspaces.value) return
  const name = newWorkspaceName.value.trim()
  if (moveTarget.value === NEW && !name) {
    moveError.value = 'Name the new workspace.'
    return
  }
  moveBusy.value = true
  moveError.value = ''
  try {
    const target =
      moveTarget.value === NEW
        ? (await authed((t) => createWorkspace(t, name))).workspace
        : otherWorkspaces.value.find((w) => w.id === moveTarget.value)!
    const moved = (await authed((t) => moveDeck(t, props.id, props.deckId, target.id))).deck
    moving.value = false
    toast.success(`Moved “${moved.name}” to ${target.name}.`)
    await router.replace({ name: 'deck', params: { id: target.id, deckId: moved.id } })
  } catch (err) {
    moveError.value = errorMessage(err)
  } finally {
    moveBusy.value = false
  }
}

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
const toast = useToast()
/** Bumped after a reset, so the card list reloads without its needs-work marks. */
const resetCount = ref(0)

function askReset() {
  resetError.value = ''
  confirmingReset.value = true
}

async function confirmReset() {
  resetting.value = true
  resetError.value = ''
  try {
    await authed((t) => resetDeck(t, props.id, props.deckId))
    confirmingReset.value = false
    toast.success('Progress reset. Every card in this deck starts fresh.')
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
          <OverflowMenu
            v-if="moreActions.length"
            class="ml-auto shrink-0"
            :items="moreActions"
            label="More deck actions"
          />
        </div>
        <p
          v-if="deck.description"
          class="mt-2 max-w-prose whitespace-pre-line text-stone-600 dark:text-stone-400"
        >
          {{ deck.description }}
        </p>
      </div>

      <DeckNotes :key="resetCount" :workspace-id="id" :deck-id="deckId" @loaded="notes = $event" />

      <ConfirmDialog
        :open="moving"
        :title="`Move ${deck.name}`"
        confirm-label="Move deck"
        busy-label="Moving"
        tone="primary"
        :icon="FolderInput"
        :busy="moveBusy"
        :error="moveError"
        @confirm="confirmMove"
        @cancel="moving = false"
      >
        <p>Its cards, progress and images go with it.</p>
        <template v-if="otherWorkspaces">
          <label for="move-target" class="mt-4 block text-sm font-medium">Move to</label>
          <SelectField id="move-target" v-model="moveTarget" class="mt-1">
            <option v-for="w in otherWorkspaces" :key="w.id" :value="w.id">{{ w.name }}</option>
            <option :value="NEW">New workspace…</option>
          </SelectField>
          <template v-if="moveTarget === NEW">
            <label for="move-new-name" class="mt-3 block text-sm font-medium">
              New workspace name
            </label>
            <input
              id="move-new-name"
              v-model="newWorkspaceName"
              type="text"
              maxlength="60"
              autocomplete="off"
              placeholder="General"
              class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20"
              @keydown.enter.prevent="confirmMove"
            />
          </template>
        </template>
        <LoaderCircle
          v-else-if="!moveError"
          class="mt-4 size-5 animate-spin text-butter-600"
          aria-label="Loading"
        />
      </ConfirmDialog>

      <ConfirmDialog
        :open="publishing"
        :title="inLibrary ? `Update ${deck.name} in the Library` : `Publish ${deck.name}`"
        :confirm-label="inLibrary ? 'Update' : 'Publish'"
        busy-label="Saving"
        tone="primary"
        :icon="Library"
        :busy="publishBusy"
        :error="publishError"
        @confirm="confirmPublish"
        @cancel="publishing = false"
      >
        <p>
          Everyone can find it in the Library and add a copy. Cards keep their text; images stay
          here.
        </p>
        <template v-if="inLibrary !== null">
          <label for="pub-topic" class="mt-4 block text-sm font-medium">Topic</label>
          <SelectField id="pub-topic" v-model="pubTopic" class="mt-1">
            <option v-for="t in TOPICS" :key="t" :value="t">{{ t }}</option>
          </SelectField>
          <label for="pub-name" class="mt-3 block text-sm font-medium">Name in the Library</label>
          <input
            id="pub-name"
            v-model="pubName"
            type="text"
            maxlength="100"
            autocomplete="off"
            class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20"
          />
          <label for="pub-description" class="mt-3 block text-sm font-medium">Description</label>
          <textarea
            id="pub-description"
            v-model="pubDescription"
            rows="2"
            maxlength="280"
            class="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20"
          />
          <button
            v-if="inLibrary"
            type="button"
            class="mt-3 text-sm font-medium text-rose-600 underline underline-offset-4 hover:text-rose-700 disabled:opacity-50 dark:text-rose-400"
            :disabled="publishBusy"
            @click="removeFromLibrary"
          >
            Remove from the Library
          </button>
        </template>
        <LoaderCircle
          v-else-if="!publishError"
          class="mt-4 size-5 animate-spin text-butter-600"
          aria-label="Loading"
        />
      </ConfirmDialog>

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
          Maple forgets which cards you've missed and which you keep getting right in this deck.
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
