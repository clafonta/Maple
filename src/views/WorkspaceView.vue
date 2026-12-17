<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ChevronLeft, Download, LoaderCircle, Pencil, Repeat, Trash2, Upload } from '@lucide/vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import OverflowMenu, { type MenuItem } from '@/components/OverflowMenu.vue'
import WorkspaceDecks from '@/components/WorkspaceDecks.vue'
import {
  ApiError,
  deleteWorkspace,
  errorMessage,
  getWorkspace,
  renameWorkspace,
  type Deck,
  type Workspace,
} from '@/lib/api'
import { authed } from '@/lib/auth'
import { useToast } from '@/lib/toast'

const props = defineProps<{ id: string }>()

const workspace = ref<Workspace | null>(null)
const loading = ref(true)
const notFound = ref(false)
const loadError = ref('')

const editing = ref(false)
const draft = ref('')
const saving = ref(false)
const renameError = ref('')
const nameField = ref<HTMLInputElement>()

/** Less frequent workspace actions, behind the ⋮ button. Export all once a deck has cards. */
const decks = ref<Deck[]>([])
const cardTotal = computed(() => decks.value.reduce((sum, d) => sum + d.cardCount, 0))
const moreActions = computed<MenuItem[]>(() => [
  {
    label: 'Repetition',
    to: { name: 'workspace-repetition', params: { id: props.id } },
    icon: Repeat,
  },
  {
    label: 'Import cards',
    to: { name: 'workspace-import', params: { id: props.id } },
    icon: Upload,
  },
  ...(cardTotal.value > 0
    ? [
        {
          label: 'Export all',
          to: { name: 'workspace-export', params: { id: props.id } },
          icon: Download,
        },
      ]
    : []),
  { label: 'Delete workspace', onSelect: askDelete, icon: Trash2, danger: true },
])

// ------------------------------------------------------------------ delete
// Asked in a dialog that says what goes with it, since it can't be undone.

const router = useRouter()
const toast = useToast()
const confirmingDelete = ref(false)
const deleting = ref(false)
const deleteError = ref('')

function askDelete() {
  deleteError.value = ''
  confirmingDelete.value = true
}

async function confirmDelete() {
  if (!workspace.value) return
  const name = workspace.value.name
  deleting.value = true
  deleteError.value = ''
  try {
    await authed((t) => deleteWorkspace(t, props.id))
    confirmingDelete.value = false
    toast.success(`Deleted “${name}”.`)
    await router.push({ name: 'workspaces' })
  } catch (err) {
    deleteError.value = errorMessage(err)
  } finally {
    deleting.value = false
  }
}

async function load(id: string) {
  loading.value = true
  notFound.value = false
  loadError.value = ''
  editing.value = false
  try {
    workspace.value = (await authed((t) => getWorkspace(t, id))).workspace
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound.value = true
    else loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

async function startRename() {
  if (!workspace.value) return
  draft.value = workspace.value.name
  renameError.value = ''
  editing.value = true
  await nextTick()
  nameField.value?.select()
}

async function saveRename() {
  if (!workspace.value) return
  const name = draft.value.trim()
  if (name === workspace.value.name) {
    editing.value = false
    return
  }
  saving.value = true
  renameError.value = ''
  try {
    workspace.value = (await authed((t) => renameWorkspace(t, props.id, name))).workspace
    editing.value = false
  } catch (err) {
    renameError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

watch(() => props.id, load, { immediate: true })
</script>

<template>
  <div class="pt-6">
    <RouterLink
      to="/workspaces"
      class="-ml-1 inline-flex items-center gap-1 rounded-lg px-1 text-sm text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
    >
      <ChevronLeft class="size-4" aria-hidden="true" /> All workspaces
    </RouterLink>

    <div v-if="loading" class="mt-16 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
    </div>

    <div v-else-if="notFound" class="py-16 text-center">
      <h1 class="text-xl font-semibold">Workspace not found</h1>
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
      <button
        type="button"
        class="ml-2 font-medium underline underline-offset-4"
        @click="load(props.id)"
      >
        Try again
      </button>
    </div>

    <template v-else-if="workspace">
      <div class="mt-4">
        <form v-if="editing" class="max-w-xl" novalidate @submit.prevent="saveRename">
          <label for="rename" class="sr-only">Workspace name</label>
          <div class="flex flex-col gap-2 sm:flex-row">
            <input
              id="rename"
              ref="nameField"
              v-model="draft"
              type="text"
              maxlength="60"
              autocomplete="off"
              class="w-full rounded-xl border border-butter-400 bg-white px-3 py-2 text-2xl font-semibold tracking-tight text-stone-900 outline-none focus:ring-4 focus:ring-butter-200 dark:bg-stone-900 dark:text-stone-100 dark:focus:ring-butter-400/20"
              @keydown.esc="editing = false"
            />
            <div class="flex shrink-0 gap-2">
              <button
                type="submit"
                class="inline-flex items-center gap-2 rounded-xl bg-butter-400 px-4 py-2 font-semibold text-butter-950 hover:bg-butter-300 disabled:opacity-50 dark:bg-butter-300"
                :disabled="saving || !draft.trim()"
              >
                <LoaderCircle v-if="saving" class="size-4 animate-spin" aria-hidden="true" />
                Save
              </button>
              <button
                type="button"
                class="rounded-xl px-3 py-2 text-sm text-stone-600 hover:bg-butter-100 dark:text-stone-300 dark:hover:bg-stone-800"
                @click="editing = false"
              >
                Cancel
              </button>
            </div>
          </div>
          <p
            v-if="renameError"
            class="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            role="alert"
          >
            {{ renameError }}
          </p>
        </form>
        <div v-else class="flex items-center gap-2">
          <h1 class="truncate text-2xl font-semibold tracking-tight sm:text-3xl">
            {{ workspace.name }}
          </h1>
          <button
            type="button"
            class="rounded-lg p-1.5 text-stone-400 hover:bg-butter-100 hover:text-stone-700 dark:hover:bg-stone-800 dark:hover:text-stone-200"
            aria-label="Rename workspace"
            title="Rename"
            @click="startRename"
          >
            <Pencil class="size-4" aria-hidden="true" />
          </button>
          <OverflowMenu
            class="ml-auto shrink-0"
            :items="moreActions"
            label="More workspace actions"
          />
        </div>
      </div>

      <WorkspaceDecks :workspace-id="workspace.id" @loaded="decks = $event" />

      <ConfirmDialog
        :open="confirmingDelete"
        :title="`Delete ${workspace.name}?`"
        confirm-label="Delete workspace"
        busy-label="Deleting"
        :icon="Trash2"
        :busy="deleting"
        :error="deleteError"
        @confirm="confirmDelete"
        @cancel="confirmingDelete = false"
      >
        <p>The workspace goes, and everything in it:</p>
        <ul class="mt-3 space-y-1 rounded-xl bg-stone-50 px-4 py-3 dark:bg-stone-800/60">
          <li>
            <strong class="font-semibold text-stone-900 dark:text-stone-100">{{
              decks.length
            }}</strong>
            {{ decks.length === 1 ? 'deck' : 'decks' }}
          </li>
          <li>
            <strong class="font-semibold text-stone-900 dark:text-stone-100">{{
              cardTotal
            }}</strong>
            {{ cardTotal === 1 ? 'card' : 'cards' }} and their progress
          </li>
        </ul>
        <p class="mt-3">
          This can't be undone.<template v-if="cardTotal">
            To keep a copy, use Export all first.</template
          >
        </p>
      </ConfirmDialog>
    </template>
  </div>
</template>
