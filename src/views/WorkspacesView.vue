<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ChevronRight, FolderOpen, LoaderCircle, Plus, X } from '@lucide/vue'
import { createWorkspace, errorMessage, listWorkspaces, type Workspace } from '@/lib/api'
import { authed } from '@/lib/auth'

const router = useRouter()
/** Set when arriving from deleting a workspace: its name, shown once. */
const deletedName = ref<string>(
  typeof history.state?.deleted === 'string' ? history.state.deleted : '',
)
// Shown once: a reload shouldn't bring it back.
if (deletedName.value) history.replaceState({ ...history.state, deleted: undefined }, '')

const workspaces = ref<Workspace[]>([])
const loading = ref(true)
const loadError = ref('')

const creating = ref(false)
const newName = ref('')
const saving = ref(false)
const createError = ref('')
const nameField = ref<HTMLInputElement>()

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    workspaces.value = (await authed((t) => listWorkspaces(t))).workspaces
    // No workspaces yet: open the form so the first one is one step away.
    if (workspaces.value.length === 0) await openForm()
  } catch (err) {
    loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

async function openForm() {
  creating.value = true
  createError.value = ''
  await nextTick()
  nameField.value?.focus()
}

function closeForm() {
  creating.value = false
  newName.value = ''
  createError.value = ''
}

async function create() {
  const name = newName.value.trim()
  if (!name) {
    createError.value = 'Give the workspace a name.'
    return
  }
  saving.value = true
  createError.value = ''
  try {
    const { workspace } = await authed((t) => createWorkspace(t, name))
    await router.push({ name: 'workspace', params: { id: workspace.id } })
  } catch (err) {
    createError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

function created(ws: Workspace) {
  return new Date(ws.createdAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

onMounted(load)

const field =
  'w-full rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-butter-500 focus:ring-4 focus:ring-butter-200 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-butter-400 dark:focus:ring-butter-400/20'
const primary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-butter-400 px-4 py-2.5 font-semibold text-butter-950 shadow-sm transition hover:bg-butter-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-600 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-butter-300 dark:hover:bg-butter-200'
</script>

<template>
  <div class="pt-6">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">Your workspaces</h1>
        <p class="mt-1 text-stone-600 dark:text-stone-400">
          Keep each subject in its own workspace, with its own decks.
        </p>
      </div>
      <button
        v-if="!loading && !loadError && !creating && workspaces.length > 0"
        type="button"
        :class="primary"
        @click="openForm"
      >
        <Plus class="size-5" aria-hidden="true" /> New workspace
      </button>
    </div>

    <p
      v-if="deletedName"
      class="mt-6 flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200"
      role="status"
    >
      Deleted “{{ deletedName }}”.
      <button
        type="button"
        class="rounded-lg p-1 hover:bg-emerald-100 dark:hover:bg-emerald-400/10"
        aria-label="Dismiss"
        @click="deletedName = ''"
      >
        <X class="size-4" aria-hidden="true" />
      </button>
    </p>

    <div v-if="loading" class="mt-16 flex justify-center">
      <LoaderCircle class="size-6 animate-spin text-butter-600" aria-label="Loading" />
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

    <template v-else>
      <form
        v-if="creating"
        class="mt-8 rounded-2xl border border-butter-200 bg-white/80 p-5 sm:p-6 dark:border-stone-800 dark:bg-stone-900/70"
        novalidate
        @submit.prevent="create"
      >
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 class="font-semibold">
              {{ workspaces.length ? 'New workspace' : 'Create your first workspace' }}
            </h2>
            <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">
              Name it after what you're learning. You can rename it later.
            </p>
          </div>
          <button
            v-if="workspaces.length"
            type="button"
            class="rounded-lg p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
            aria-label="Cancel"
            @click="closeForm"
          >
            <X class="size-5" aria-hidden="true" />
          </button>
        </div>
        <label for="workspace-name" class="sr-only">Workspace name</label>
        <div class="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            id="workspace-name"
            ref="nameField"
            v-model="newName"
            type="text"
            maxlength="60"
            autocomplete="off"
            placeholder="Spanish vocabulary"
            :class="field"
            :aria-invalid="!!createError"
            @keydown.esc="workspaces.length && closeForm()"
          />
          <button
            type="submit"
            :class="[primary, 'shrink-0']"
            :disabled="saving || !newName.trim()"
          >
            <LoaderCircle v-if="saving" class="size-5 animate-spin" aria-hidden="true" />
            <template v-else>Create workspace</template>
          </button>
        </div>
        <p
          v-if="createError"
          class="mt-3 text-sm font-medium text-rose-600 dark:text-rose-400"
          role="alert"
        >
          {{ createError }}
        </p>
      </form>

      <ul
        v-if="workspaces.length"
        class="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <li v-for="ws in workspaces" :key="ws.id" class="min-w-0">
          <RouterLink
            :to="{ name: 'workspace', params: { id: ws.id } }"
            class="group flex h-full items-center gap-4 rounded-2xl border border-butter-100 bg-white/70 p-5 transition hover:border-butter-300 hover:bg-white hover:shadow-[0_8px_30px_-12px_rgb(212_155_11/0.35)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-butter-500 dark:border-stone-800 dark:bg-stone-900/60 dark:hover:border-stone-700 dark:hover:bg-stone-900"
          >
            <span
              class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-butter-100 text-butter-700 dark:bg-butter-400/10 dark:text-butter-300"
            >
              <FolderOpen class="size-5" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate font-semibold">{{ ws.name }}</span>
              <span class="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">
                Created {{ created(ws) }}
              </span>
            </span>
            <ChevronRight
              class="size-5 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-butter-600 dark:text-stone-600"
              aria-hidden="true"
            />
          </RouterLink>
        </li>
      </ul>
    </template>
  </div>
</template>
